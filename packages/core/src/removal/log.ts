// The action log: one JSON line per step of a removal, restore, purge or tool command, appended
// and never rewritten. History in the app and the cleanup statistics read it.
import { statfs } from 'node:fs/promises';

import { scrubHome, tildify } from '../paths.ts';
import { actionLogFile, realIo } from './journal.ts';
import type { ItemGroup, JournalIo, PurgeReason } from './journal.ts';

// History still reads the `replaced` lines older restores wrote; nothing writes them any more.
type LogEvent = 'request' | 'skip' | 'quarantine' | 'trash' | 'command' | 'restore' | 'purge' | 'error' | 'abort';

interface LogFields {
  runId?: string;
  findingId?: string;
  ruleId?: string;
  path?: string;
  bytes?: number;
  reason?: string;
  count?: number;
  /** For purge events: why it was deleted for good. */
  purgedBy?: PurgeReason;
  /**
   * For purge and command events: the free space macOS reported for the home folder's volume right
   * before and right after (statfs, like `df`). Other programs write at the same time, so the
   * difference is approximate; a Time Machine local snapshot can keep it at zero.
   */
  freeBefore?: number;
  freeAfter?: number;
  /** The item's group (ID and title), so History can show a project's folders as one entry. */
  groupId?: string;
  groupTitle?: string;
}

/** Log fields for an item's group, or none. */
export function groupFields(group: ItemGroup | undefined): Pick<LogFields, 'groupId' | 'groupTitle'> {
  return group === undefined ? {} : { groupId: group.id, groupTitle: group.title };
}

/** Where the removals of this process come from, written on every log line ("app" or "cli"). */
let logSource: 'app' | 'cli' | null = null;

/** Set once at start by the app and by the command line, so History can say where a removal came from. */
export function setLogSource(source: 'app' | 'cli' | null): void {
  logSource = source;
}

/** Free bytes of the volume `home` is on, as `df` shows them; null when it cannot be read. */
export async function volumeFree(home: string): Promise<number | null> {
  try {
    const info = await statfs(home);
    return info.bavail * info.bsize;
  } catch {
    return null;
  }
}

/**
 * Appends one event to the action log. Paths are written with ~, and so is the home folder inside
 * a reason (a system error names the absolute path), so the log holds no user name.
 */
export async function logEvent(
  home: string,
  io: JournalIo,
  event: LogEvent,
  fields: LogFields,
): Promise<void> {
  const entry = {
    at: new Date().toISOString(),
    event,
    ...(logSource === null ? {} : { source: logSource }),
    ...fields,
    ...(fields.path === undefined ? {} : { path: tildify(fields.path, home) }),
    ...(fields.reason === undefined ? {} : { reason: scrubHome(fields.reason, home) }),
  };
  await io.appendLine(actionLogFile(home), JSON.stringify(entry));
}

/**
 * Logs a request the app refused before it reached removal, restore or purge (not valid, no scan,
 * a missing confirmation, or stopped by an error), so History shows why nothing happened. Only a
 * fixed reason or the error's text: nothing from the window's request. Never throws.
 */
export async function logRefused(home: string, reason: string, fields: { runId?: string } = {}): Promise<void> {
  await logEvent(home, realIo, 'abort', { ...fields, reason }).catch(() => undefined);
}
