// The temporary environments of "pipx run", never pipx's key file and locks in the same folder.
// Needs review: pipx documents that it rebuilds them, not deleting them by hand.
// Evidence: docs/rules-evidence.md, section 39.
import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';

import { formatNumber } from '../../format.ts';
import type { ProcessInfo } from '../../system/probe.ts';
import { blockWhileRunning, daysSince, isRealFolder, plural } from '../helpers.ts';
import { EVIDENCE } from '../sources.ts';
import type { Candidate, Rule, RuleOutcome, ScanContext } from '../types.ts';

/** A `pipx run` environment: the first 15 hex digits of a hash of what it runs. */
const RUN_ENVIRONMENT = /^[0-9a-f]{15}$/;

/** pipx rebuilds a run environment after this many days (TEMP_VENV_EXPIRATION_THRESHOLD_DAYS). */
const PIPX_RUN_EXPIRY_DAYS = 14;

const cacheFolder = (ctx: ScanContext): string => path.join(ctx.home, 'Library', 'Caches', 'pipx');

const isPipx = (cache: string) => (proc: ProcessInfo): boolean => (
  /(^|\/)pipx(\s|$)/.test(proc.commandLine)
  // A tool started with pipx run runs from its environment inside the cache.
  || proc.executable.startsWith(`${cache}/`)
  || proc.commandLine.includes(`${cache}/`)
);

export const pipxRunCache: Rule = {
  id: 'package-caches/pipx-run',
  version: 1,
  list: 'review',
  title: 'pipx run environments',
  why: 'Temporary environments pipx made to run tools with "pipx run". pipx builds each one again when it '
    + 'is missing, and replaces it itself after 14 days.',
  after: 'The next "pipx run" of each tool downloads and installs it again, which takes a few seconds to a '
    + 'minute and needs the network.',
  risk: 'pipx’s docs say it rebuilds these environments, but not that they can be deleted by hand. pipx’s '
    + 'key file and lock files in the same folder are never offered.',
  action: { kind: 'quarantine' },
  sources: [
    {
      kind: 'official',
      title: 'How pipx works | pipx',
      url: 'https://pipx.pypa.io/stable/explanation/how-pipx-works.html',
    },
    { kind: 'official', title: 'Configure paths | pipx', url: 'https://pipx.pypa.io/stable/how-to/configure-paths.html' },
    {
      kind: 'source-code',
      title: 'commands/run.py | pypa/pipx',
      url: 'https://github.com/pypa/pipx/blob/1.22.0/src/pipx/commands/run.py',
    },
  ],
  evidence: `${EVIDENCE}#39-pipx-run-environments-librarycachespipx`,
  roots: (ctx) => [cacheFolder(ctx)],
  claims: (ctx) => [cacheFolder(ctx)],
  find: async (ctx): Promise<RuleOutcome> => {
    const cache = cacheFolder(ctx);
    if (!(await isRealFolder(cache))) {
      return { status: 'none', reason: 'No pipx cache folder' };
    }
    let names: string[];
    try {
      names = (await readdir(cache)).sort();
    } catch {
      return { status: 'not-checked', reason: 'pipx\'s cache folder could not be read' };
    }
    const blockedBy = await blockWhileRunning(ctx, 'pipx', isPipx(cache));
    const group = { key: path.relative(ctx.home, cache), title: 'pipx run environments', path: cache };
    const candidates: Candidate[] = [];
    let inUse = 0;
    for (const name of names.filter((n) => RUN_ENVIRONMENT.test(n))) {
      const folder = path.join(cache, name);
      if (!(await isRealFolder(folder))) {
        continue;
      }
      // pipx holds a lock file next to an environment while a run uses it.
      if (names.some((n) => n.startsWith(`.${name}.run-`) && n.endsWith('.lock'))) {
        inUse += 1;
        continue;
      }
      const stats = await lstat(folder).catch(() => null);
      if (stats === null) {
        continue; // pipx removed it in the meantime.
      }
      const days = Math.max(0, daysSince(ctx, stats.mtimeMs));
      candidates.push({
        key: path.relative(ctx.home, folder),
        title: `pipx run environment ${name}`,
        path: folder,
        facts: [
          'A pipx run environment (named by a hash) in ~/Library/Caches/pipx',
          days > PIPX_RUN_EXPIRY_DAYS
            ? `Folder last changed ${formatNumber(days)} days ago; pipx replaces environments older than ${formatNumber(PIPX_RUN_EXPIRY_DAYS)} days on their next run`
            : `Folder last changed ${plural(days, 'day', 'days')} ago`,
          'pipx’s key file (.run-key) and lock files in the same folder are never offered',
        ],
        blockedBy,
        group,
      });
    }
    return candidates.length > 0
      ? { status: 'found', candidates }
      : {
          status: 'none',
          reason: 'No pipx run environments' + (inUse > 0 ? ` (${formatNumber(inUse)} in use by a pipx run, left alone)` : ''),
        };
  },
};
