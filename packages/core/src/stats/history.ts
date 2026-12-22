// The action log as History shows it: its newest lines, read back into typed fields. The log is
// written by removal/log.ts (logEvent); the cleanup statistics read it on their own (stats.ts).
// Read only.

import { readDataFile } from '../removal/data-files.ts';
import { actionLogFile } from '../removal/journal.ts';

/** One line of the action log, with the fields History shows; null where the line has none. */
export interface ActionLogEntry {
  /** When it happened (ISO 8601); '' when the line has no time. */
  at: string;
  /**
   * What happened: request, skip, quarantine, trash, command, restore, replaced (written only by
   * versions before specs/20261219-235718-restore-safety/), purge, error or abort; '' when missing.
   */
  event: string;
  runId: string | null;
  findingId: string | null;
  /** The item's path, written with ~ for the home folder (older builds may have written it whole). */
  path: string | null;
  bytes: number | null;
  reason: string | null;
  /** The item's group, so a project's folders show as one entry. Null in older lines. */
  group: { id: string; title: string } | null;
  /** Where it came from: the app or the command line. Null in older lines. */
  source: 'app' | 'cli' | null;
  /** For a purge or tool command: how much the volume's free space grew (freeAfter - freeBefore). */
  freeGain: number | null;
}

/** One log line, or null when it is damaged or not an object. */
function parseEntry(line: string): ActionLogEntry | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return null;
  }
  const e = parsed as Record<string, unknown>;
  const str = (key: string): string | null => {
    const value = e[key];
    return typeof value === 'string' ? value : null;
  };
  const num = (key: string): number | null => {
    const value = e[key];
    return typeof value === 'number' ? value : null;
  };
  const groupId = str('groupId');
  const freeBefore = num('freeBefore');
  const freeAfter = num('freeAfter');
  const source = str('source');
  return {
    at: str('at') ?? '',
    event: str('event') ?? '',
    runId: str('runId'),
    findingId: str('findingId'),
    path: str('path'),
    bytes: num('bytes'),
    reason: str('reason'),
    group: groupId === null ? null : { id: groupId, title: str('groupTitle') ?? '' },
    source: source === 'app' || source === 'cli' ? source : null,
    freeGain: freeBefore !== null && freeAfter !== null ? freeAfter - freeBefore : null,
  };
}

/**
 * The newest entries of the action log of `home`, newest first: the last `last` lines, without
 * the damaged ones among them. Empty when there is no log yet.
 */
export async function readActionLog(home: string, options: { last: number }): Promise<ActionLogEntry[]> {
  let text: string;
  try {
    // A link (or a second name) at the log is never read through: no entries, as with no log.
    text = await readDataFile(actionLogFile(home)) ?? '';
  } catch {
    return [];
  }
  if (text === '') {
    return [];
  }
  return text.trim().split('\n').slice(-options.last).reverse()
    .map(parseEntry)
    .filter((entry) => entry !== null);
}
