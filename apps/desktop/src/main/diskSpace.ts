import { statfs } from 'node:fs/promises';

import { runProgram as runWithin } from '@mac-cleaner/core';

import type { DiskSpace } from '../shared/api.ts';

/** Free and total bytes of the volume holding `dir`; null when it cannot be read. */
export async function readDiskSpace(dir: string): Promise<DiskSpace | null> {
  try {
    const stats = await statfs(dir);
    return { freeBytes: stats.bavail * stats.bsize, totalBytes: stats.blocks * stats.bsize };
  } catch {
    return null;
  }
}

/**
 * Runs a fixed program without a shell, with only the environment given, and gives its standard
 * output; rejects on any failure.
 */
export type ProgramRunner = (
  file: string,
  args: readonly string[],
  timeoutMs: number,
  env: Readonly<Record<string, string>>,
) => Promise<string>;

export const runProgram: ProgramRunner = async (file, args, timeoutMs, env) => {
  // Killed at the time limit and not waited for after it, or one stuck program would hold back every later read.
  const { exitCode, stdout } = await runWithin(file, args, { env: { ...env }, timeoutMs, graceMs: 0, maxBuffer: 4096 });
  if (exitCode !== 0) {
    throw new Error(`${file} failed (${String(exitCode)})`);
  }
  return stdout;
};

const OSASCRIPT = '/usr/bin/osascript';

/**
 * Asks Foundation for NSURLVolumeAvailableCapacityForImportantUsageKey of the folder given as the
 * argument: a read of one volume property, nothing else. Prints the number, or nothing.
 */
const IMPORTANT_USAGE_SCRIPT = 'ObjC.import("Foundation"); function run(argv) { '
  + 'const key = $.NSURLVolumeAvailableCapacityForImportantUsageKey; '
  + 'const values = $.NSURL.fileURLWithPath(argv[0]).resourceValuesForKeysError($([key]), null); '
  + 'if (values.isNil()) { return ""; } const value = values.objectForKey(key); '
  + 'return value.isNil() ? "" : String(value.longLongValue); }';

/** osascript starts in well under a second; a hung one must not hold back the disk numbers. */
export const IMPORTANT_USAGE_TIMEOUT_MS = 2000;

/** The script's output as bytes; null for anything but a whole, positive number. */
export function parseAvailableBytes(output: string): number | null {
  const text = output.trim();
  if (!/^\d+$/.test(text)) {
    return null;
  }
  const bytes = Number(text);
  return Number.isSafeInteger(bytes) && bytes > 0 ? bytes : null;
}

/**
 * Reads the space macOS calls "available for important use" (free space plus purgeable data, what
 * Finder and System Settings show) for the volume holding the home folder; null when it cannot be
 * read. osascript gets a minimal environment, like every system command (constitution, Technology
 * and Security Constraints), never the app's own. Reads that overlap share one osascript, and a
 * result is reused for `maxAgeMs`: short, because the late read after a removal must see the space
 * APFS gave back.
 */
export function availableBytesReader(
  home: string,
  run: ProgramRunner = runProgram,
  maxAgeMs = 500,
  now: () => number = Date.now,
): () => Promise<number | null> {
  const env = { PATH: '/usr/bin:/bin', HOME: home, LANG: 'en_US.UTF-8' };
  let inFlight: Promise<number | null> | null = null;
  let last: { at: number; bytes: number | null } | null = null;
  return () => {
    if (last !== null && now() - last.at < maxAgeMs) {
      return Promise.resolve(last.bytes);
    }
    inFlight ??= run(OSASCRIPT, ['-l', 'JavaScript', '-e', IMPORTANT_USAGE_SCRIPT, home], IMPORTANT_USAGE_TIMEOUT_MS, env)
      .then(parseAvailableBytes, () => null)
      .then((bytes) => {
        last = { at: now(), bytes };
        inFlight = null;
        return bytes;
      });
    return inFlight;
  };
}

/** The snapshot list must not hold back the disk numbers longer than the available-space read may. */
const SNAPSHOT_DATES_TIMEOUT_MS = 2000;

/** The promise's value, or null when it fails or takes longer than `ms`. */
function within<T>(start: () => Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const settle = (value: T | null): void => {
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => {
      resolve(null);
    }, ms);
    Promise.resolve().then(start).then(settle, () => {
      settle(null);
    });
  });
}

/** How many local snapshots there are and when the oldest was taken; null for none or unknown. */
function localSnapshots(dates: readonly Date[] | null): NonNullable<DiskSpace['localSnapshots']> | null {
  const times = (dates ?? []).map((date) => date.getTime()).filter((time) => Number.isFinite(time));
  return times.length === 0 ? null : { count: times.length, oldest: new Date(Math.min(...times)).toISOString() };
}

/**
 * The disk numbers for the sidebar: statfs, plus `availableBytes` when `available` is given and
 * reads a number above the free space, and with it `localSnapshots` when `snapshotDates` is given
 * and lists Time Machine local snapshots within `snapshotTimeoutMs`. On a fake home (tests, smoke)
 * pass null for both: nothing about this Mac's disk is asked beyond statfs of the fake home's volume.
 */
export function diskSpaceReader(
  dir: string,
  available: (() => Promise<number | null>) | null,
  snapshotDates: (() => Promise<Date[] | null>) | null = null,
  snapshotTimeoutMs = SNAPSHOT_DATES_TIMEOUT_MS,
): () => Promise<DiskSpace | null> {
  return async () => {
    const [disk, extra, dates] = await Promise.all([
      readDiskSpace(dir),
      available === null ? Promise.resolve(null) : available().catch(() => null),
      snapshotDates === null ? Promise.resolve(null) : within(snapshotDates, snapshotTimeoutMs),
    ]);
    if (disk === null) {
      return null;
    }
    const above = extra !== null && extra > disk.freeBytes && extra <= disk.totalBytes;
    if (!above) {
      return disk;
    }
    const snapshots = localSnapshots(dates);
    return snapshots === null
      ? { ...disk, availableBytes: extra }
      : { ...disk, availableBytes: extra, localSnapshots: snapshots };
  };
}
