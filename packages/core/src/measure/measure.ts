import { lstat, readdir } from 'node:fs';
import { lstat as lstatAsync } from 'node:fs/promises';
import type { Stats } from 'node:fs';

import { allocatedBytes } from './size.ts';

export interface Measurement {
  /** Bytes allocated on disk; files with several hard links are counted once. */
  bytes: number;
  files: number;
  folders: number;
  /** Newest modification time of anything inside, in ms since the epoch (0 when empty). */
  newestChangeMs: number;
  /** When the measured root itself was created (its birth time), in ms since the epoch; 0 when unknown. */
  createdMs: number;
  /** Symbolic links found inside; never followed, counted at their own (tiny) size. */
  symlinks: number;
  /** Folders on another disk mounted inside; skipped. */
  otherDisks: number;
  /** Entries that could not be read; the measurement is then partial. */
  unreadable: number;
  /** Files with content but no blocks on disk, such as cloud files not downloaded yet. */
  notOnDisk: number;
  /**
   * Bytes of hard-linked files that also have links outside what was measured (a pnpm store,
   * Yarn's hardlinks-global): counted in `bytes`, but removing the folder does not free them.
   */
  sharedBytes: number;
}

interface MeasureOptions {
  /** Most file system calls waiting at the same time (they run on libuv's thread pool). */
  concurrency?: number;
  signal?: AbortSignal;
}

/**
 * When an entry was created, from the `lstat` already made: APFS and HFS+ keep a birth time; a
 * file system without one reports 0 or a negative value, which counts as unknown (0).
 */
export function birthTimeMs(stats: Stats): number {
  return Number.isFinite(stats.birthtimeMs) && stats.birthtimeMs > 0 ? stats.birthtimeMs : 0;
}

/**
 * Measures a folder (or a single file) without following symbolic links and without leaving
 * the disk it starts on. Only reads metadata (lstat, readdir); never opens a file.
 *
 * Throws when the root itself cannot be read or is a symbolic link.
 *
 * Written with callbacks and one work list instead of an async function per entry: measuring
 * node_modules folders with millions of files was bound by the JavaScript thread, not the disk
 * (about 19 µs per file with promises, 10 µs like this, measured on APFS).
 */
export async function measure(root: string, options: MeasureOptions = {}): Promise<Measurement> {
  const concurrency = options.concurrency ?? 32;
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new RangeError(`Invalid concurrency: ${String(concurrency)}`);
  }
  const { signal } = options;
  signal?.throwIfAborted();
  const result: Measurement = {
    bytes: 0,
    files: 0,
    folders: 0,
    newestChangeMs: 0,
    createdMs: 0,
    symlinks: 0,
    otherDisks: 0,
    unreadable: 0,
    notOnDisk: 0,
    sharedBytes: 0,
  };
  // Hard-linked files share their blocks: count each (device, inode) once, and remember how many
  // of its links were seen, to tell links that all lie inside from links shared with outside.
  // APFS inode numbers fit easily in a double, so the plain number is exact here.
  const seenLinked = new Map<string, { links: number; seen: number; bytes: number }>();

  const rootStats = await lstatAsync(root);
  if (rootStats.isSymbolicLink()) {
    throw new Error('Refusing to measure a symbolic link');
  }
  const rootDevice = rootStats.dev;
  result.createdMs = birthTimeMs(rootStats);

  /** Folders still to list (strings) and entries still to lstat ([path]), taken from the end. */
  const work: (string | [string])[] = [];

  const account = (entryPath: string, stats: Stats): void => {
    if (stats.isSymbolicLink()) {
      result.symlinks += 1;
      result.bytes += allocatedBytes(stats);
      return;
    }
    if (stats.dev !== rootDevice) {
      result.otherDisks += 1;
      return;
    }
    result.newestChangeMs = Math.max(result.newestChangeMs, stats.mtimeMs);
    const directory = stats.isDirectory();
    if (directory) {
      result.folders += 1;
      work.push(entryPath);
    } else {
      result.files += 1;
    }
    if (stats.nlink > 1 && stats.isFile()) {
      const key = `${String(stats.dev)}:${String(stats.ino)}`;
      const known = seenLinked.get(key);
      if (known !== undefined) {
        known.seen += 1;
        return;
      }
      seenLinked.set(key, { links: stats.nlink, seen: 1, bytes: allocatedBytes(stats) });
    }
    if (stats.isFile() && stats.size > 0 && stats.blocks === 0) {
      result.notOnDisk += 1;
    }
    result.bytes += allocatedBytes(stats);
  };

  account(root, rootStats);
  await new Promise<void>((resolve, reject) => {
    let active = 0;
    let finished = false;
    const fail = (error: unknown): void => {
      finished = true;
      reject(error instanceof Error ? error : new Error(String(error)));
    };
    const pump = (): void => {
      if (finished) {
        return;
      }
      if (signal?.aborted === true) {
        fail(signal.reason);
        return;
      }
      while (active < concurrency && work.length > 0) {
        const job = work.pop();
        active += 1;
        if (typeof job === 'string') {
          readdir(job, (error, names) => {
            active -= 1;
            if (error === null) {
              // Plain concatenation: path.join normalises every name, which shows up at millions of files.
              const prefix = job.endsWith('/') ? job : `${job}/`;
              for (const name of names) {
                work.push([prefix + name]);
              }
            } else {
              result.unreadable += 1;
            }
            pump();
          });
        } else if (job !== undefined) {
          const [entryPath] = job;
          lstat(entryPath, (error, stats) => {
            active -= 1;
            if (error === null) {
              account(entryPath, stats);
            } else {
              result.unreadable += 1;
            }
            pump();
          });
        }
      }
      if (active === 0 && work.length === 0) {
        finished = true;
        resolve();
      }
    };
    pump();
  });
  for (const linked of seenLinked.values()) {
    if (linked.seen < linked.links) {
      result.sharedBytes += linked.bytes;
    }
  }
  return result;
}
