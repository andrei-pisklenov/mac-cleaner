// One purge or restore of a quarantine run at a time, in this process and across processes (the
// app's purge at start and `yarn mac-cleaner quarantine purge` or `restore` may run together).
// Without it, two of them read the same manifest, race on the same entries and the last manifest
// write wins, so an item that is gone could stay recorded as partly purged.
import { lstat } from 'node:fs/promises';
import { uptime } from 'node:os';
import path from 'node:path';

import { createDataFile, readDataFile, removeDataFile } from './data-files.ts';
import { isRunId, quarantineRoot, runDir } from './journal.ts';

/**
 * The lock file inside the run folder. Nothing else reads it: purge and restore touch only the
 * manifest and items/<n>, and a run folder is taken back only right after its creation, before any
 * purge or restore could lock it.
 */
const LOCK_FILE = '.lock';

/**
 * How long a second process waits for a run another process holds, and how often it looks again.
 * Tests shorten the wait.
 */
export const runLockTiming = { waitMs: 3_000, pollMs: 100 };

/** A lock file without a readable process ID counts as left over after this long. */
const UNREADABLE_STALE_MS = 10_000;

/** Another process holds the run past the wait: the caller refuses, or skips the run. */
export class RunBusyError extends Error {
  constructor() {
    super('Another Mac Cleaner (the app or the command line) is working on this quarantine run; try again when it has finished');
    this.name = 'RunBusyError';
  }
}

/** Runs that a purge or restore of this process is working on, by quarantine folder and run ID. */
const runLocks = new Map<string, Promise<unknown>>();

/**
 * Runs `work` after every earlier purge or restore of the same run has finished: first those of
 * this process (a double click), then, with a lock file in the run folder, those of another process.
 */
export async function withRunLock<T>(home: string, runId: string, work: () => Promise<T>): Promise<T> {
  // Not runDir: a malformed run ID must reach readManifest and come back empty, not throw here.
  const key = `${quarantineRoot(home)}\0${runId}`;
  const before = runLocks.get(key) ?? Promise.resolve();
  const current = before.catch(() => undefined).then(() => withLockFile(home, runId, work));
  const settled = current.catch(() => undefined);
  runLocks.set(key, settled);
  try {
    return await current;
  } finally {
    if (runLocks.get(key) === settled) {
      runLocks.delete(key);
    }
  }
}

async function withLockFile<T>(home: string, runId: string, work: () => Promise<T>): Promise<T> {
  // A malformed ID or a missing run folder holds nothing to work on: the work finds that itself.
  // A lock that cannot be written (a full disk, a read-only folder) is no reason to refuse: a full
  // disk is exactly when the user purges, and the run is then protected only within this process.
  const lock = isRunId(runId) ? await acquire(path.join(runDir(home, runId), LOCK_FILE)) : null;
  try {
    return await work();
  } finally {
    if (lock !== null) {
      await removeDataFile(lock).catch(() => undefined);
    }
  }
}

/**
 * Creates the lock file (exclusive), waiting while a live process holds it. Null when there is no
 * run folder, or when the lock file cannot be written: the work then goes ahead without it. A lock
 * that stays in the way past the wait (held, or a leftover that cannot be removed, such as a folder
 * named `.lock`) makes the run busy: the loop never runs past the deadline.
 */
async function acquire(file: string): Promise<string | null> {
  const deadline = Date.now() + runLockTiming.waitMs;
  for (;;) {
    if (Date.now() >= deadline) {
      throw new RunBusyError();
    }
    const created = await create(file);
    if (created !== 'exists') {
      return created === 'created' ? file : null;
    }
    const state = await holderState(file);
    if (state === 'released') {
      continue;
    }
    if (state === 'stale') {
      // Two processes that find the same stale lock at the same moment could both take it; that
      // needs a crash first and two starts within a few milliseconds, so it is accepted.
      // By name in the checked run folder: a link is removed as a link, never followed.
      const removed = await removeDataFile(file).then(() => true, () => false);
      if (removed) {
        continue;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, runLockTiming.pollMs));
  }
}

/**
 * Creates the lock file with this process's ID: created, exists (someone holds it), or no lock.
 * Only as a new plain file in the checked run folder (data-files.ts): a link at its name counts as
 * taken, and a linked run folder gives no lock (the work then finds no manifest it may read).
 */
async function create(file: string): Promise<'created' | 'exists' | 'no-lock'> {
  try {
    return await createDataFile(file, JSON.stringify({ pid: process.pid, at: new Date().toISOString() })) ? 'created' : 'exists';
  } catch {
    // No run folder, a refused folder on the way, or a lock that cannot be written (a full disk:
    // createDataFile takes back what it created, as an empty lock would hold other processes back).
    return 'no-lock';
  }
}

/**
 * Whether the lock's writer still holds it. Judged by the process, not by age (a large purge can
 * take long), except that a lock from before this Mac's last start is always left over: its process
 * ID may belong to another program by now.
 */
async function holderState(file: string): Promise<'held' | 'stale' | 'released'> {
  const stats = await lstat(file).catch(() => null);
  if (stats === null) {
    return 'released'; // Released meanwhile: try again at once, without removing anything.
  }
  if (!stats.isFile()) {
    // Never written by create(): a link (removed as a link, its target untouched) or a folder.
    return 'stale';
  }
  if (stats.mtimeMs < Date.now() - uptime() * 1000) {
    return 'stale';
  }
  let pid: unknown;
  try {
    // Never through a link or a second name (data-files.ts): such a lock counts as unreadable.
    const text = await readDataFile(file);
    if (text === null) {
      return 'released';
    }
    pid = (JSON.parse(text) as { pid?: unknown }).pid;
  } catch {
    // Being written right now, or damaged by a crash during the write: give the writer a moment.
    return Date.now() - stats.mtimeMs > UNREADABLE_STALE_MS ? 'stale' : 'held';
  }
  if (!Number.isInteger(pid) || (pid as number) <= 0) {
    return 'stale';
  }
  // This process holds no lock of its own here (the in-process queue runs one at a time), so its
  // own ID is a leftover too.
  if (pid === process.pid) {
    return 'stale';
  }
  try {
    process.kill(pid as number, 0);
    return 'held';
  } catch (error: unknown) {
    // EPERM: the process exists but belongs to someone else, so it is alive.
    return (error as NodeJS.ErrnoException).code === 'ESRCH' ? 'stale' : 'held';
  }
}
