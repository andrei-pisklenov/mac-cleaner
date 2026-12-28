import { open, readdir } from 'node:fs/promises';
import path from 'node:path';

import type { FullDiskAccess } from '../shared/api.ts';

interface Probe {
  path: string;
  kind: 'file' | 'dir';
}

/**
 * Places macOS protects with Full Disk Access. Not every Mac has all of them (the per-user
 * privacy database is gone on recent macOS versions, Mail may never have been opened), so
 * several are tried. Files are only opened and closed, folders only listed; nothing is read.
 */
export function fullDiskAccessProbes(home: string): Probe[] {
  return [
    { path: path.join(home, 'Library', 'Safari'), kind: 'dir' },
    { path: path.join(home, 'Library', 'Mail'), kind: 'dir' },
    { path: path.join(home, 'Library', 'Messages'), kind: 'dir' },
    { path: path.join(home, 'Library', 'Application Support', 'com.apple.TCC', 'TCC.db'), kind: 'file' },
    { path: path.join('/Library', 'Application Support', 'com.apple.TCC'), kind: 'dir' },
  ];
}

/** `ok` when the probe could be read, otherwise the error code (or `unknown`). */
type ProbeOutcome = string;

/**
 * Any readable probe proves access. macOS refuses protected places with EPERM; EACCES is a
 * plain Unix permission problem and ENOENT means the place does not exist, so neither proves
 * anything.
 */
export function classifyProbes(outcomes: readonly ProbeOutcome[]): FullDiskAccess {
  if (outcomes.includes('ok')) {
    return 'granted';
  }
  return outcomes.includes('EPERM') ? 'denied' : 'unknown';
}

async function runProbe(probe: Probe): Promise<ProbeOutcome> {
  try {
    if (probe.kind === 'dir') {
      await readdir(probe.path);
    } else {
      const handle = await open(probe.path, 'r');
      await handle.close();
    }
    return 'ok';
  } catch (error: unknown) {
    return (error as NodeJS.ErrnoException).code ?? 'unknown';
  }
}

/** How long the check may take; macOS answers in milliseconds unless something holds it up. */
const LIMIT_MS = 5_000;

let running: Promise<FullDiskAccess> | null = null;

/**
 * Tries the places one after the other until one can be read. When macOS does not answer in time the
 * access is unknown, and no second check starts until that one ends: each read held up keeps one of
 * the main process's four file threads.
 */
export async function checkFullDiskAccess(
  home: string,
  limitMs = LIMIT_MS,
  probe: (place: Probe) => Promise<ProbeOutcome> = runProbe,
): Promise<FullDiskAccess> {
  running ??= (async () => {
    const outcomes: ProbeOutcome[] = [];
    for (const place of fullDiskAccessProbes(home)) {
      outcomes.push(await probe(place));
      if (outcomes.at(-1) === 'ok') {
        break;
      }
    }
    return classifyProbes(outcomes);
  })().finally(() => {
    running = null;
  });
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<FullDiskAccess>((resolve) => {
    timer = setTimeout(resolve, limitMs, 'unknown');
  });
  try {
    return await Promise.race([running, late]);
  } finally {
    clearTimeout(timer);
  }
}
