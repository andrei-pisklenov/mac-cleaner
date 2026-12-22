import path from 'node:path';

import { readDataFile, writeDataFile } from '@mac-cleaner/core';

/**
 * What is kept of the last full walk of the home folder, so the next walk after a restart can say
 * how long it takes: counts only, never a path or a name.
 */
export interface WalkCount {
  /** Files and folders the walk found. */
  entries: number;
  /** The disk's used inodes when the walk started, or null when unknown. */
  inodes: number | null;
  /** How long the walk took in milliseconds, or null when unknown (a file from before it was kept). */
  ms: number | null;
  measuredAt: string;
}

const positive = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/** Keeps only a valid count; anything else is null (then the next walk shows no estimate). */
export function sanitizeWalkCount(input: unknown): WalkCount | null {
  if (typeof input !== 'object' || input === null) {
    return null;
  }
  const raw = input as Record<string, unknown>;
  const { entries, inodes, ms, measuredAt } = raw;
  if (raw['version'] !== 1 || !positive(entries) || typeof measuredAt !== 'string' || Number.isNaN(Date.parse(measuredAt))) {
    return null;
  }
  return { entries, inodes: positive(inodes) ? inodes : null, ms: positive(ms) ? ms : null, measuredAt };
}

/**
 * `large-folders.json` in the app's own data folder (deny-listed, never walked). A lost or broken
 * file only costs the estimate of one walk. It is written and read through core's data-files.ts
 * like every data file: a link planted at its name is refused, never written through.
 */
export class WalkCountStore {
  private readonly file: string;

  constructor(userDataFolder: string) {
    this.file = path.join(userDataFolder, 'large-folders.json');
  }

  async load(): Promise<WalkCount | null> {
    try {
      const text = await readDataFile(this.file);
      return text === null ? null : sanitizeWalkCount(JSON.parse(text));
    } catch {
      return null;
    }
  }

  async save(count: WalkCount): Promise<void> {
    await writeDataFile(this.file, `${JSON.stringify({ version: 1, ...count }, null, 2)}\n`);
  }
}
