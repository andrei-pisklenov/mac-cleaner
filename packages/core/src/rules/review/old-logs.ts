// Old crash reports and logs in ~/Library/Logs. No source gives an age limit: the 30 days are a
// product choice, so both rules are Needs review. Evidence: rules-evidence.md section 15.
import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';

import { deniedReason } from '../../deny.ts';
import { formatNumber } from '../../format.ts';
import { daysSince, measureFor } from '../helpers.ts';
import { EVIDENCE } from '../sources.ts';
import type { Candidate, Rule, RuleOutcome, ScanContext, Source } from '../types.ts';

/** Reports and logs changed more recently than this are not offered. */
const MIN_AGE_DAYS = 30;

const EVIDENCE_LINK = `${EVIDENCE}#15-crash-reports-librarylogsdiagnosticreports-and-user-logs-older-than-30-days`;

const CONSOLE_REPORTS: Source = {
  kind: 'official',
  title: 'View reports in Console | Console User Guide, Apple Support',
  url: 'https://support.apple.com/guide/console/cnsl664be99a/mac',
};

interface OldEntry {
  path: string;
  name: string;
  folder: boolean;
  ageDays: number;
}

type Listing =
  | {
    status: 'ok';
    entries: OldEntry[];
    /** Changed within MIN_AGE_DAYS. */
    recent: number;
    /** Folders that could not be read completely, so their age is not known. */
    incomplete: number;
  }
  | { status: 'missing' }
  | { status: 'unreadable' };

/**
 * The direct entries of `folder` unchanged for MIN_AGE_DAYS, as the scanner would accept them: no
 * symbolic links, owned by the user, not on the deny-list. A folder counts by the newest change
 * anywhere inside it and only when it could be read completely, so its age is known.
 */
async function oldEntries(
  ctx: ScanContext,
  folder: string,
  options: { skip?: ReadonlySet<string>; filesOnly?: boolean } = {},
): Promise<Listing> {
  let names: string[];
  try {
    names = await readdir(folder);
  } catch (error: unknown) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? { status: 'missing' } : { status: 'unreadable' };
  }
  const entries: OldEntry[] = [];
  let recent = 0;
  let incomplete = 0;
  for (const name of names.sort()) {
    ctx.signal?.throwIfAborted();
    if (name.startsWith('.') || options.skip?.has(name.toLowerCase()) === true) {
      continue;
    }
    const full = path.join(folder, name);
    const stats = await lstat(full).catch(() => null);
    if (stats === null || stats.isSymbolicLink() || stats.uid !== ctx.uid || deniedReason(full, ctx.home) !== null) {
      continue;
    }
    const isFolder = stats.isDirectory();
    if (!isFolder && !stats.isFile()) {
      continue;
    }
    if (isFolder && options.filesOnly === true) {
      continue;
    }
    let newest = stats.mtimeMs;
    if (isFolder) {
      const size = await measureFor(ctx, full).catch(() => null);
      if (size === null || size.unreadable > 0 || size.otherDisks > 0) {
        incomplete += 1;
        continue;
      }
      newest = size.newestChangeMs;
    }
    const ageDays = daysSince(ctx, newest);
    if (ageDays < MIN_AGE_DAYS) {
      recent += 1;
      continue;
    }
    entries.push({ path: full, name, folder: isFolder, ageDays });
  }
  return { status: 'ok', entries, recent, incomplete };
}

/** " (3 changed more recently; 1 could not be read completely)", or "" when nothing was left out. */
function skippedNote(recent: number, incomplete: number): string {
  const notes = [
    ...(recent > 0 ? [`${formatNumber(recent)} changed more recently`] : []),
    ...(incomplete > 0 ? [`${formatNumber(incomplete)} could not be read completely`] : []),
  ];
  return notes.length === 0 ? '' : ` (${notes.join('; ')})`;
}

function unchanged(entry: OldEntry): string {
  return `Unchanged for ${formatNumber(entry.ageDays)} days${entry.folder ? ' (nothing inside changed)' : ''}`;
}

const REPORTS = ['Library', 'Logs', 'DiagnosticReports'];

/** Reports macOS moved aside after offering to send them; the same kind of files. */
const RETIRED = 'Retired';

export const oldCrashReports: Rule = {
  id: 'logs/crash-reports-old',
  // 2: all old reports are one group (one row, one tick), counted as reports.
  version: 2,
  list: 'review',
  title: 'Old crash report',
  memberNoun: { one: 'report', many: 'reports' },
  why: 'macOS writes a report each time an app crashes, hangs or uses too many resources. Console lists them '
    + 'and offers to move them to the Trash; no app reads them back.',
  after: 'The report is gone and can no longer be sent to the app’s developer. Nothing needs to be rebuilt.',
  risk: 'Keep reports you still want to send to a developer or support.',
  reasoning: 'Apple documents no retention period. Reports older than 30 days are rarely still needed for a bug '
    + 'report; the 30 days are Mac Cleaner’s choice.',
  action: { kind: 'quarantine' },
  sources: [CONSOLE_REPORTS],
  evidence: EVIDENCE_LINK,
  roots: (ctx) => [path.join(ctx.home, ...REPORTS)],
  find: async (ctx): Promise<RuleOutcome> => {
    const folder = path.join(ctx.home, ...REPORTS);
    const top = await oldEntries(ctx, folder, { filesOnly: true });
    if (top.status === 'missing') {
      return { status: 'none', reason: 'There is no DiagnosticReports folder' };
    }
    if (top.status === 'unreadable') {
      return { status: 'not-checked', reason: '~/Library/Logs/DiagnosticReports could not be read' };
    }
    const retired = await oldEntries(ctx, path.join(folder, RETIRED), { filesOnly: true });
    const entries = [...top.entries, ...(retired.status === 'ok' ? retired.entries : [])];
    const recent = top.recent + (retired.status === 'ok' ? retired.recent : 0);
    const retiredNote = retired.status === 'unreadable' ? 'The Retired folder could not be read; reports there are not listed' : null;
    // One row for all of them: there can be hundreds, and each is a small file of the same kind.
    const group = { key: 'DiagnosticReports', title: 'Old crash reports', path: folder };
    const candidates: Candidate[] = entries.map((entry) => ({
      key: path.relative(ctx.home, entry.path),
      title: `Crash report ${entry.name}`,
      path: entry.path,
      facts: [
        unchanged(entry),
        ...(path.basename(path.dirname(entry.path)) === RETIRED ? ['In the Retired folder'] : []),
        ...(retiredNote === null ? [] : [retiredNote]),
      ],
      blockedBy: [],
      group,
    }));
    return candidates.length > 0
      ? { status: 'found', candidates }
      : {
          status: 'none',
          reason: `No crash reports older than ${formatNumber(MIN_AGE_DAYS)} days${recent > 0 ? ` (${formatNumber(recent)} newer kept)` : ''}`
            + (retired.status === 'unreadable' ? ' (the Retired folder could not be read)' : ''),
        };
  },
};

/** Entries of ~/Library/Logs other rules or the deny-list speak for (compared in lower case). */
const NOT_LOGS = new Set(['diagnosticreports', 'maccleaner']);

export const oldUserLogs: Rule = {
  id: 'logs/user-logs-old',
  version: 1,
  list: 'review',
  title: 'Old logs',
  why: 'Apps and tools write logs to ~/Library/Logs to record what they did. Nothing in this folder or file '
    + 'changed for 30 days, so the app is not writing to it any more.',
  after: 'The logs are gone. Apps start new ones when they need to; nothing has to be rebuilt.',
  risk: 'Logs help when you troubleshoot an app or send a report to its support. Keep the ones you still need.',
  reasoning: 'No documentation gives an age limit for logs. Logs record what happened and are not read back '
    + 'by the apps; the 30 days are Mac Cleaner’s choice.',
  action: { kind: 'quarantine' },
  sources: [CONSOLE_REPORTS],
  evidence: EVIDENCE_LINK,
  roots: (ctx) => [path.join(ctx.home, 'Library', 'Logs')],
  find: async (ctx): Promise<RuleOutcome> => {
    const listing = await oldEntries(ctx, path.join(ctx.home, 'Library', 'Logs'), { skip: NOT_LOGS });
    if (listing.status === 'missing') {
      return { status: 'none', reason: 'There is no ~/Library/Logs folder' };
    }
    if (listing.status === 'unreadable') {
      return { status: 'not-checked', reason: '~/Library/Logs could not be read' };
    }
    const candidates: Candidate[] = listing.entries.map((entry) => ({
      key: path.relative(ctx.home, entry.path),
      title: entry.folder ? `Logs in ${entry.name}` : `Log ${entry.name}`,
      path: entry.path,
      facts: [unchanged(entry)],
      blockedBy: [],
    }));
    return candidates.length > 0
      ? { status: 'found', candidates }
      : {
          status: 'none',
          reason: `No logs unchanged for ${formatNumber(MIN_AGE_DAYS)} days${skippedNote(listing.recent, listing.incomplete)}`,
        };
  },
};
