import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';

import { ownerAllowed } from '../../candidate-path.ts';
import { shownPath, systemPath } from '../helpers.ts';
import { APPLE_LIBRARY_CACHES, EVIDENCE } from '../sources.ts';
import type { Candidate, Rule } from '../types.ts';

/** The folders this rule lists, relative to the system root. Only their direct children count. */
const LOG_FOLDERS = ['Library/Caches', 'Library/Logs', 'private/var/log'] as const;

/**
 * newsyslog's archive names: a log's name (`*.log`, or `*.out` as periodic's reports), a number,
 * and `.gz` or `.bz2` when compressed (`system.log.0.gz`, `wifi.log.3.bz2`, `keybagd.log.0`). The
 * active log (`system.log`) never matches, nor a `.gz` file without the number, nor a cache file
 * or versioned name that only ends in digits (`com.vendor.Database.501`, `Tool-1.2.0`).
 */
const ARCHIVE = /^([^/]*[A-Za-z][^/]*\.(?:log|out))\.(\d{1,3})(?:\.(gz|bz2))?$/;

/** The name of the log an archive was rotated from, or null when the name is not an archive's. */
export function rotatedFrom(name: string): string | null {
  const match = ARCHIVE.exec(name);
  return match?.[1] ?? null;
}

/**
 * Rotated log archives in the system's log and cache folders, report only (rules-evidence.md
 * section 31). Never the active logs, never anything one folder down.
 */
export const rotatedSystemLogs: Rule = {
  id: 'system/rotated-logs',
  version: 1,
  list: 'system',
  memberNoun: { one: 'file', many: 'files' },
  title: 'Old system log archive',
  why: 'macOS\'s newsyslog rotates system logs: it renames the full log to a numbered archive (.0, .1, …), '
    + 'usually compressed, and starts a new one. Only these archives are listed, never a log in use.',
  after: 'The archived log is gone, so it can no longer help with troubleshooting. newsyslog already keeps '
    + 'only a few archives per log and deletes the oldest itself, so the gain is small. Deleting them needs '
    + 'an admin password; Mac Cleaner only shows them.',
  risk: 'Deleted logs are gone for troubleshooting.',
  action: { kind: 'report' },
  sources: [
    APPLE_LIBRARY_CACHES,
    { kind: 'official', title: 'newsyslog.conf(5) | FreeBSD manual page', url: 'https://man.freebsd.org/cgi/man.cgi?query=newsyslog.conf&sektion=5' },
  ],
  evidence: `${EVIDENCE}#31-system-wide-librarycaches-librarylogs-privatevarlog`,
  roots: (ctx) => LOG_FOLDERS.map((folder) => systemPath(ctx, folder)),
  find: async (ctx) => {
    const candidates: Candidate[] = [];
    const unreadable: string[] = [];
    for (const folder of LOG_FOLDERS) {
      const full = systemPath(ctx, folder);
      let entries;
      try {
        entries = await readdir(full, { withFileTypes: true });
      } catch (error: unknown) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          unreadable.push(shownPath(folder));
        }
        continue;
      }
      for (const entry of entries) {
        // Dirent does not follow links: a link to an archive is not a file here.
        const base = entry.isFile() ? rotatedFrom(entry.name) : null;
        if (base === null) {
          continue;
        }
        // /Library/Caches lets every user write: another user's files are not listed.
        const owner = await lstat(path.join(full, entry.name)).then((s) => s.uid, () => null);
        if (owner === null || !ownerAllowed('system', owner, ctx.uid)) {
          continue;
        }
        candidates.push({
          key: `${folder}/${entry.name}`,
          title: entry.name,
          path: path.join(full, entry.name),
          facts: [
            `Named like an archive newsyslog rotated out of ${base}`,
            `Directly in ${shownPath(folder)}; the log in use is never listed`,
          ],
          blockedBy: [],
          group: { key: folder, title: `Old logs in ${shownPath(folder)}`, path: full },
        });
      }
    }
    if (candidates.length > 0) {
      // The folders that could not be read are named on every row, as the spec asks for a note.
      const note = unreadable.length === 0 ? [] : [`Could not read ${unreadable.join(', ')}; archives there are not listed`];
      return { status: 'found', candidates: candidates.map((c) => ({ ...c, facts: [...c.facts, ...note] })) };
    }
    if (unreadable.length === LOG_FOLDERS.length) {
      return { status: 'not-checked', reason: `Could not read ${unreadable.join(', ')}` };
    }
    return {
      status: 'none',
      reason: 'No rotated log archives'
        + (unreadable.length > 0 ? ` (could not read ${unreadable.join(', ')})` : ''),
    };
  },
};
