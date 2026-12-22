// The deleting process of a purge (specs/20261220-225901-purge-never-follows-links/), which also
// makes the checked moves (specs/20261221-121628-checked-moves/): the caller's side (openDeleter:
// one process per purge, removal or restore call, one request at a time, a time limit per
// request); the process side is delete-serve.ts. How the process starts is up to the caller, as for the
// measuring processes: core forks Node (delete-fork.ts, the command line and tests), the app sets
// its utility process with setDeleteProcess. The purge trusts a reply only after parseReply has rebuilt it.
import { forkDeleteProcess } from './delete-fork.ts';
import type { DeleteProcess, SpawnDeleteProcess } from './delete-serve.ts';
import type { DeleteReply, DeleteRequest } from './delete-walk.ts';
import { OTHER_PREFIX } from './move-walk.ts';
import type { MoveReply, MoveRequest } from './move-walk.ts';
import { isPlainName } from './delete-walk.ts';

export type { DeleteProcess, SpawnDeleteProcess } from './delete-serve.ts';
export type { DeleteReply, DeleteRequest } from './delete-walk.ts';
export type { MoveReply, MoveRequest } from './move-walk.ts';

/** Ten minutes per stored entry (spec FR-005). */
export const DELETE_TIME_LIMIT_MS = 10 * 60 * 1000;

/** One minute per move: a handful of system calls (checked-moves FR-007). */
export const MOVE_TIME_LIMIT_MS = 60 * 1000;

export const FOLDER_CHANGED = 'A folder inside changed while it was being deleted (another program may have swapped in a link)';

let spawnDefault: SpawnDeleteProcess = forkDeleteProcess;

/**
 * Sets how later deleters start their process: the app passes its utility process before any
 * purge (the packaged app cannot fork itself as Node); `null` goes back to the Node fork.
 */
export function setDeleteProcess(spawn: SpawnDeleteProcess | null): void {
  spawnDefault = spawn ?? forkDeleteProcess;
}

/** A reply as the purge trusts it: the id it waits for, and every field of its kind. */
export function parseReply(value: unknown, id: number): DeleteReply | null {
  const v = value as Partial<Record<'id' | 'ok' | 'kind' | 'path' | 'code' | 'more' | 'deleted', unknown>> | null;
  if (typeof v !== 'object' || v?.id !== id) {
    return null;
  }
  if (v.ok === true) {
    return { id, ok: true };
  }
  const count = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0;
  if (v.ok === false && v.kind === 'changed' && count(v.deleted)) {
    return { id, ok: false, kind: 'changed', deleted: v.deleted };
  }
  if (v.ok === false && v.kind === 'problems' && typeof v.path === 'string' && typeof v.code === 'string'
    && count(v.more) && count(v.deleted)) {
    return { id, ok: false, kind: 'problems', path: v.path, code: v.code, more: v.more, deleted: v.deleted };
  }
  return null;
}

const MOVE_CODES = /^[A-Z][A-Z0-9_]*$/;

/** A move reply as the caller trusts it: the id it waits for, and every field of its kind. */
export function parseMoveReply(value: unknown, id: number): MoveReply | null {
  const v = value as Partial<Record<'id' | 'op' | 'kind' | 'code' | 'where' | 'other' | 'name', unknown>> | null;
  if (typeof v !== 'object' || v?.id !== id || v.op !== 'move') {
    return null;
  }
  if (v.kind === 'moved') {
    return { id, op: 'move', kind: 'moved' };
  }
  if (typeof v.code !== 'string' || !MOVE_CODES.test(v.code)) {
    return null;
  }
  if (v.kind === 'refused' || v.kind === 'put-back') {
    return { id, op: 'move', kind: v.kind, code: v.code };
  }
  if (v.kind === 'stranded' && (v.where === 'staging' || v.where === 'target' || v.where === 'place') && typeof v.other === 'boolean') {
    return { id, op: 'move', kind: 'stranded', where: v.where, other: v.other, code: v.code };
  }
  // Moved out to a fresh name: only a plain name of that form, so the caller builds a path in the shared folder.
  if (v.kind === 'stranded' && v.where === 'shared' && v.other === true && typeof v.name === 'string'
    && isPlainName(v.name) && v.name.startsWith(OTHER_PREFIX)) {
    return { id, op: 'move', kind: 'stranded', where: 'shared', name: v.name, other: true, code: v.code };
  }
  return null;
}

/** What a move request comes back with: the walk's reply, or why none came. */
export type MoveAnswer = MoveReply | { kind: 'no-answer'; reason: string };

/** The message a deleting process sends once, when it is ready to take requests. */
export function isReady(value: unknown): boolean {
  return typeof value === 'object' && value !== null && (value as { ready?: unknown }).ready === true;
}

/** The reason a partly deleted item shows for a reply that is not done. */
export function replyReason(reply: Exclude<DeleteReply, { ok: true }>): string {
  if (reply.kind === 'changed') {
    return FOLDER_CHANGED;
  }
  return `Could not delete ${reply.path} (${reply.code})${reply.more > 0 ? ` and ${reply.more} more` : ''}`;
}

/** "10 minutes", "1 minute", or milliseconds for a limit that is not whole minutes (tests). */
export function limitText(ms: number): string {
  if (ms >= 60_000 && ms % 60_000 === 0) {
    const minutes = ms / 60_000;
    return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  }
  return `${ms} ms`;
}

/**
 * `nothingDeleted`: the walk answered that it removed nothing, or the process could not even be
 * started; anything else not done (the time limit, a process that ended, an invalid answer) is
 * unknown (specs/20261221-125240-restore-protected-places/ FR-006, FR-007).
 */
export type DeleteOutcome = { ok: true } | { ok: false; reason: string; nothingDeleted?: true };

export interface Deleter {
  /** Deletes one stored entry; never throws. */
  deleteEntry: (request: Omit<DeleteRequest, 'id'>) => Promise<DeleteOutcome>;
  /** Makes one checked move; never throws. */
  moveEntry: (request: Omit<MoveRequest, 'id'>) => Promise<MoveAnswer>;
  /** Ends the process. */
  close: () => void;
}

export interface DeleterOptions {
  timeoutMs?: number;
  moveTimeoutMs?: number;
}

/**
 * The caller's side. Starts the process at the first request; one request at a time. A reply that
 * does not parse, a process that ends or cannot start, and the time limit each end the request
 * with their reason and the process; the next request starts a new one.
 */
export function openDeleter(spawn: SpawnDeleteProcess = spawnDefault, options: DeleterOptions = {}): Deleter {
  const timeoutMs = options.timeoutMs ?? DELETE_TIME_LIMIT_MS;
  const moveTimeoutMs = options.moveTimeoutMs ?? MOVE_TIME_LIMIT_MS;
  let current: DeleteProcess | null = null;
  /**
   * Whether the current process said it is ready. A request is sent only after that, so a process
   * that ends (or is stopped at the time limit) before it is ready never had a request to act on:
   * nothing was deleted (specs/20261221-125240-restore-protected-places/ FR-006).
   */
  let ready = false;
  /** The request built for the current process while it is not ready yet. */
  let unsent: DeleteRequest | MoveRequest | null = null;
  let nextId = 1;
  /** The request waiting for its reply: `reply` takes a message, `fail` a reason and whether it never left. */
  let pending: {
    id: number;
    reply: (message: unknown) => void;
    fail: (reason: string, notStarted: boolean) => void;
  } | null = null;
  let queue = Promise.resolve();

  const stop = (): void => {
    const child = current;
    current = null;
    ready = false;
    unsent = null;
    child?.kill();
  };

  const start = (): DeleteProcess => {
    const child = spawn();
    child.onMessage((message) => {
      if (current !== child) {
        return;
      }
      if (isReady(message)) {
        ready = true;
        const request = unsent;
        unsent = null;
        if (request !== null) {
          child.send(request);
        }
        return;
      }
      pending?.reply(message);
    });
    child.onExit((detail) => {
      if (current !== child) {
        return;
      }
      const wasReady = ready;
      current = null;
      ready = false;
      unsent = null;
      pending?.fail(wasReady
        ? `The deleting process stopped before it finished (${detail})`
        : `The deleting process ended before it was ready (${detail})`, !wasReady);
    });
    return child;
  };

  /**
   * Sends one request and settles with what `parse` makes of its reply, or with `failed(reason)`
   * when no valid reply comes. An invalid reply also ends the process.
   */
  const run = <T>(
    build: (id: number) => DeleteRequest | MoveRequest,
    parse: (message: unknown, id: number) => T | null,
    /** `notStarted`: the process could not be started or was not ready, so the request never left. */
    failed: (reason: string, notStarted: boolean) => T,
    limitMs: number,
  ): Promise<T> => new Promise((resolve) => {
    const id = nextId++;
    const finish = (outcome: T): void => {
      if (pending?.id !== id) {
        return;
      }
      pending = null;
      clearTimeout(timer);
      resolve(outcome);
    };
    const timer = setTimeout(() => {
      const sent = ready;
      stop();
      finish(failed(`It took longer than ${limitText(limitMs)}`, !sent));
    }, limitMs);
    pending = {
      id,
      reply: (message) => {
        const parsed = parse(message, id);
        if (parsed === null) {
          stop();
          finish(failed('The deleting process sent an answer that is not valid', false));
          return;
        }
        finish(parsed);
      },
      fail: (reason, notStarted) => {
        finish(failed(reason, notStarted));
      },
    };
    try {
      current ??= start();
    } catch (error: unknown) {
      current = null;
      finish(failed(`The deleting process could not start (${error instanceof Error ? error.message : String(error)})`, true));
      return;
    }
    if (ready) {
      current.send(build(id));
    } else {
      unsent = build(id);
    }
  });

  const queued = <T>(task: () => Promise<T>): Promise<T> => {
    const result = queue.then(task);
    queue = result.then(() => undefined);
    return result;
  };

  return {
    deleteEntry: (request) => queued(() => run<DeleteOutcome>(
      (id) => ({ ...request, id }),
      (message, id) => {
        const reply = parseReply(message, id);
        if (reply === null) {
          return null;
        }
        if (reply.ok) {
          return { ok: true };
        }
        const reason = replyReason(reply);
        return reply.deleted === 0 ? { ok: false, reason, nothingDeleted: true } : { ok: false, reason };
      },
      (reason, notStarted) => {
        const text = reason.startsWith('It took longer') ? `Deleting took longer than ${limitText(timeoutMs)}` : reason;
        return notStarted ? { ok: false, reason: text, nothingDeleted: true } : { ok: false, reason: text };
      },
      timeoutMs,
    )),
    moveEntry: (request) => queued(() => run<MoveAnswer>(
      (id) => ({ ...request, id }),
      parseMoveReply,
      (reason) => ({ kind: 'no-answer', reason }),
      moveTimeoutMs,
    )),
    close: stop,
  };
}
