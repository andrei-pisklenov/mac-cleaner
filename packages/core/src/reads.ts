// Every read of the disk a scan makes, with a limit. macOS can hold up a read for ever (a folder
// whose provider or disk does not answer). The read then keeps one of the process's file threads,
// which nothing can free, so a scan runs in a process of its own (scan-process/) that can be ended,
// and there every read goes through here: after a while it is given up, its folder is skipped for
// the rest of the scan, and whoever asked gets a ScanTimeoutError.
//
// Outside a session (the app's main process, most tests) these are the plain functions of node:fs.
import { lstat as lstatCallback, readdir as readdirCallback, realpath } from 'node:fs';
import type { Stats } from 'node:fs';
import {
  access as fsAccess,
  lstat as fsLstat,
  readdir as fsReaddir,
  readFile as fsReadFile,
  readlink as fsReadlink,
  stat as fsStat,
} from 'node:fs/promises';
import { promisify } from 'node:util';

export interface ReadLimits {
  /** A read slower than this is named as waited for. */
  noticeMs: number;
  /** A read slower than this is given up. */
  limitMs: number;
  /** Once this much was waited for reads that were given up, `lateLimitMs` is the limit. */
  budgetMs: number;
  lateLimitMs: number;
}

export const READ_LIMITS: ReadLimits = { noticeMs: 5_000, limitMs: 20_000, budgetMs: 60_000, lateLimitMs: 1_000 };

/** The code of a ScanTimeoutError, also as it crosses from a measuring process. */
export const TIMEOUT_CODE = 'ETIMEDOUT';

/** macOS did not answer for `path` in time, or `path` lies in a folder it did not answer for. */
export class ScanTimeoutError extends Error {
  readonly code = TIMEOUT_CODE;
  readonly path: string;

  constructor(blocked: string, message = `macOS did not answer for '${blocked}'`) {
    super(message);
    this.name = 'ScanTimeoutError';
    this.path = blocked;
  }
}

/** A folder or file the scan gave up on. */
export interface SkippedFolder {
  path: string;
  /** How long it was waited for, in milliseconds. */
  waitedMs: number;
}

interface OpenRead {
  path: string;
  waitedMs: number;
  giveUp: (error: ScanTimeoutError) => void;
}

export interface ReadSessionOptions {
  /** The process's file threads (UV_THREADPOOL_SIZE): only that many reads run at once. */
  threads: number;
  limits?: ReadLimits;
  /** The folder waited for longer than the notice time, or null once nothing is. */
  onWaiting?: (path: string | null) => void;
}

/** File threads that must stay free of given-up reads; with fewer, the rest is not read at all. */
const SPARE_THREADS = 4;
const TOO_MANY = 'macOS did not answer for too many folders, so the rest was not read';

function isAtOrBelow(inner: string, outer: string): boolean {
  return inner === outer || (inner.startsWith(outer) && (outer.endsWith('/') || inner[outer.length] === '/'));
}

export class ReadSession {
  private readonly threads: number;
  private readonly limits: ReadLimits;
  private readonly onWaiting: ((path: string | null) => void) | undefined;
  /** Reads not answered yet, oldest first: threads take them in this order. */
  private readonly open = new Set<OpenRead>();
  private readonly skippedFolders: SkippedFolder[] = [];
  /** Given-up reads not answered since: each holds a thread, or waits for one that never comes free. */
  private stuck = 0;
  private spentMs = 0;
  private hitCount = 0;
  private waitingFor: string | null = null;
  /** Folders a measuring process waits for, by its key. */
  private readonly elsewhere = new Map<unknown, string>();
  private timer: NodeJS.Timeout | null = null;
  private readonly tickMs: number;
  private lastTick = 0;

  constructor(options: ReadSessionOptions) {
    this.threads = options.threads;
    this.limits = options.limits ?? READ_LIMITS;
    this.onWaiting = options.onWaiting;
    this.tickMs = Math.max(5, Math.min(250, this.limits.lateLimitMs / 4, this.limits.noticeMs / 4));
  }

  get skipped(): readonly SkippedFolder[] {
    return this.skippedFolders;
  }

  /** The limit for a read that starts now; measuring processes get it with each request. */
  get limitMs(): number {
    return this.spentMs >= this.limits.budgetMs ? this.limits.lateLimitMs : this.limits.limitMs;
  }

  /** How often something met a skipped folder: whoever compares two counts knows whether it did. */
  get hits(): number {
    return this.hitCount;
  }

  addHits(count: number): void {
    this.hitCount += count;
  }

  /**
   * Skips `path` from now on. `spentMs` is what it adds to the scan's waiting time: folders waited for
   * together count once.
   */
  skip(path: string, waitedMs: number, spentMs = waitedMs): void {
    this.spentMs += spentMs;
    if (!this.skippedFolders.some((s) => isAtOrBelow(path, s.path))) {
      this.skippedFolders.push({ path, waitedMs: Math.round(waitedMs) });
    }
  }

  /** Why `path` is not read any more, or null when it may be. */
  refusal(path: string): ScanTimeoutError | null {
    if (this.stuck > 0 && this.threads - this.stuck < Math.min(SPARE_THREADS, this.threads)) {
      return new ScanTimeoutError(path, TOO_MANY);
    }
    const folder = this.skippedFolders.find((s) => isAtOrBelow(path, s.path));
    return folder === undefined ? null : new ScanTimeoutError(folder.path);
  }

  /** The skipped folder that is, holds or lies in `path`, or null. */
  overlap(path: string): string | null {
    return this.skippedFolders.find((s) => isAtOrBelow(path, s.path) || isAtOrBelow(s.path, path))?.path ?? null;
  }

  /** What a measuring process waits for (`key` names the process), or null when it goes on. */
  waitingElsewhere(key: unknown, path: string | null): void {
    if (path === null) {
      this.elsewhere.delete(key);
    } else {
      this.elsewhere.set(key, path);
    }
    this.announce(null);
  }

  begin(path: string, giveUp: (error: ScanTimeoutError) => void): OpenRead {
    const read = { path, waitedMs: 0, giveUp };
    this.open.add(read);
    if (this.timer === null) {
      this.lastTick = performance.now();
      this.timer = setInterval(() => {
        this.tick();
      }, this.tickMs);
      // Never keeps a process alive by itself.
      this.timer.unref();
    }
    return read;
  }

  /** The read answered. False when it had been given up: its answer is ignored. */
  end(read: OpenRead): boolean {
    if (this.open.delete(read)) {
      return true;
    }
    this.stuck -= 1;
    return false;
  }

  /** Runs one read; a skipped folder is refused at once. */
  async run<T>(path: string, read: () => Promise<T>): Promise<T> {
    const refused = this.refusal(path);
    if (refused !== null) {
      this.hitCount += 1;
      throw refused;
    }
    return new Promise<T>((resolve, reject) => {
      const open = this.begin(path, (error) => {
        this.hitCount += 1;
        reject(error);
      });
      read().then(
        (value) => {
          if (this.end(open)) {
            resolve(value);
          }
        },
        (error: unknown) => {
          if (this.end(open)) {
            reject(error instanceof Error ? error : new Error(String(error)));
          }
        },
      );
    });
  }

  close(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.announce(null);
  }

  private tick(): void {
    const now = performance.now();
    // Time this process did not run (the Mac slept, a long computation) is not time macOS took.
    const passed = Math.min(now - this.lastTick, this.tickMs * 2);
    this.lastTick = now;
    if (this.open.size === 0) {
      if (this.timer !== null) {
        clearInterval(this.timer);
        this.timer = null;
      }
      this.announce(null);
      return;
    }
    const limit = this.limitMs;
    const late: OpenRead[] = [];
    let slowest: OpenRead | null = null;
    // Only the oldest reads can be running: the others wait for a thread, not for macOS.
    let running = this.threads - this.stuck;
    for (const read of this.open) {
      if (running <= 0) {
        break;
      }
      running -= 1;
      read.waitedMs += passed;
      if (read.waitedMs >= limit) {
        late.push(read);
      } else if (slowest === null || read.waitedMs > slowest.waitedMs) {
        slowest = read;
      }
    }
    let longest = 0;
    for (const read of late) {
      this.open.delete(read);
      this.stuck += 1;
      this.skip(read.path, read.waitedMs, Math.max(0, read.waitedMs - longest));
      longest = Math.max(longest, read.waitedMs);
    }
    // With no thread left, the queued reads would wait for ever: they are given up too. They were never
    // tried, so they are not named as skipped folders.
    const queued = this.stuck >= this.threads ? [...this.open] : [];
    for (const read of queued) {
      this.open.delete(read);
      this.stuck += 1;
    }
    const waitedFor = slowest !== null && slowest.waitedMs >= this.limits.noticeMs ? slowest.path : null;
    this.announce(queued.length === 0 ? waitedFor : null);
    for (const read of late) {
      read.giveUp(new ScanTimeoutError(read.path));
    }
    for (const read of queued) {
      read.giveUp(new ScanTimeoutError(read.path, TOO_MANY));
    }
  }

  private announce(path: string | null): void {
    const next = path ?? this.elsewhere.values().next().value ?? null;
    if (next !== this.waitingFor) {
      this.waitingFor = next;
      this.onWaiting?.(next);
    }
  }
}

let session: ReadSession | null = null;

/** Limits every read of this process from now on, until endReadLimits(). One session at a time. */
export function startReadLimits(options: ReadSessionOptions): ReadSession {
  if (session !== null) {
    throw new Error('Reads are limited already');
  }
  session = new ReadSession(options);
  return session;
}

export function endReadLimits(): void {
  session?.close();
  session = null;
}

/** The running session, or null when reads have no limit. */
export function readSession(): ReadSession | null {
  return session;
}

/**
 * Runs `work` and says whether it met a skipped folder. For code that leaves out just the item
 * concerned: what it met then no longer counts against the whole rule. Not for work that runs at the
 * same time as other reads of the rule.
 */
export async function noticingSkipped<T>(work: () => Promise<T>): Promise<{ value: T; skipped: boolean }> {
  const current = session;
  if (current === null) {
    return { value: await work(), skipped: false };
  }
  const before = current.hits;
  const value = await work();
  const met = current.hits - before;
  current.addHits(-met);
  return { value, skipped: met > 0 };
}

/**
 * A value worked out once and remembered. When working it out met a skipped folder, everyone who
 * uses the remembered value counts as having met it too.
 */
export function rememberReads<T>(value: Promise<T>): () => Promise<T> {
  const current = session;
  if (current === null) {
    return () => value;
  }
  const before = current.hits;
  let met = 0;
  let settled = false;
  const settle = (): void => {
    met = current.hits - before;
    settled = true;
  };
  value.then(settle, settle);
  return () => {
    if (settled) {
      current.addHits(met);
    }
    return value;
  };
}

function limited<A extends unknown[], R>(read: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
  return (...args) => (session === null ? read(...args) : session.run(String(args[0]), () => read(...args)));
}

// The casts keep each function's overloads (readdir's withFileTypes, lstat's bigint).
type OnePath = (path: string) => Promise<unknown>;
export const access: typeof fsAccess = limited(fsAccess);
export const lstat = limited(fsLstat as OnePath) as typeof fsLstat;
export const readdir = limited(fsReaddir as OnePath) as typeof fsReaddir;
export const readFile = limited(fsReadFile as OnePath) as typeof fsReadFile;
export const readlink = limited(fsReadlink as OnePath) as typeof fsReadlink;
export const stat = limited(fsStat as OnePath) as typeof fsStat;
/** fs.realpath.native; use realPath() from realpath.ts. */
export const realpathNative = limited<[string], string>(promisify(realpath.native));

// For measuring, which makes millions of reads: callbacks instead of promises. Meeting a skipped
// folder does not count as a hit here, because measuring runs beside the rules.

type Answer<T> = (error: Error | null, value: T) => void;

type CallbackRead<T> = (path: string, answer: Answer<T>) => void;

function limitedCallback<T>(read: CallbackRead<T>): CallbackRead<T> {
  return (path, answer) => {
    const current = session;
    if (current === null) {
      read(path, answer);
      return;
    }
    const refused = current.refusal(path);
    if (refused !== null) {
      // Later, as every read answers later.
      setImmediate(() => {
        answer(refused, undefined as T);
      });
      return;
    }
    const open = current.begin(path, (error) => {
      answer(error, undefined as T);
    });
    read(path, (error, value) => {
      if (current.end(open)) {
        answer(error, value);
      }
    });
  };
}

export const lstatFast: CallbackRead<Stats> = limitedCallback(lstatCallback);
export const readdirFast: CallbackRead<string[]> = limitedCallback(readdirCallback);
