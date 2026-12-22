import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { isBundleId } from '../../apps/bundle-id.ts';
import { appNameFor, blockWhileAppRunning, blockWhileRunning, isRealFolder, plural } from '../helpers.ts';
import { APPLE_LIBRARY_CACHES, EVIDENCE } from '../sources.ts';
import type { Candidate, Rule } from '../types.ts';

const SHIPIT_SUFFIX = '.ShipIt';

/**
 * Update downloads of apps that update themselves with Squirrel.Mac (most Electron apps, such as
 * Cursor, Slack, VS Code). Only folders that hold real downloads are offered: folders with just
 * ShipIt's small state and log files are not worth anything.
 */
export const updateDownloads: Rule = {
  id: 'app-caches/update-downloads',
  // 3: a missing Caches folder is "nothing found"; only one that cannot be read is "not checked".
  version: 3,
  list: 'safe',
  title: 'App update downloads',
  why: 'Updates an app downloaded for itself with the Squirrel updater. Squirrel keeps them in the Caches '
    + 'folder and removes old ones itself; installed updates do not need them.',
  after: 'If an update was waiting to be installed, it is cancelled and the app downloads it again at its next '
    + 'update check.',
  action: { kind: 'quarantine' },
  sources: [
    {
      kind: 'source-code',
      title: 'SQRLUpdater.m | Squirrel.Mac',
      url: 'https://github.com/Squirrel/Squirrel.Mac/blob/master/Squirrel/SQRLUpdater.m',
    },
    {
      kind: 'source-code',
      title: 'SQRLDirectoryManager.m | Squirrel.Mac',
      url: 'https://github.com/Squirrel/Squirrel.Mac/blob/master/Squirrel/SQRLDirectoryManager.m',
    },
    { kind: 'official', title: 'autoUpdater | Electron', url: 'https://www.electronjs.org/docs/latest/api/auto-updater' },
    APPLE_LIBRARY_CACHES,
  ],
  evidence: `${EVIDENCE}#12-app-update-downloads-librarycachesidshipit`,
  roots: (ctx) => [path.join(ctx.home, 'Library', 'Caches')],
  // Wider than what find() offers on purpose: a `*.shipit` folder in another case is not Squirrel's
  // (it writes `.ShipIt`), so it is never offered, and claiming it keeps the catch-all
  // app-caches/unnamed rule from offering it as an app's cache either.
  claims: async (ctx) => {
    const caches = path.join(ctx.home, 'Library', 'Caches');
    const names = await readdir(caches).catch(() => [] as string[]);
    return names.filter((n) => n.toLowerCase().endsWith(SHIPIT_SUFFIX.toLowerCase())).map((n) => path.join(caches, n));
  },
  find: async (ctx) => {
    const caches = path.join(ctx.home, 'Library', 'Caches');
    let names: string[];
    try {
      names = await readdir(caches);
    } catch (error: unknown) {
      return (error as NodeJS.ErrnoException).code === 'ENOENT'
        ? { status: 'none', reason: 'There is no Caches folder' }
        : { status: 'not-checked', reason: 'The Caches folder could not be read' };
    }
    const candidates: Candidate[] = [];
    let unreadable = 0;
    for (const name of names.filter((n) => n.endsWith(SHIPIT_SUFFIX))) {
      const bundleId = name.slice(0, -SHIPIT_SUFFIX.length);
      const folder = path.join(caches, name);
      if (!isBundleId(bundleId) || !(await isRealFolder(folder))) {
        continue;
      }
      const entries = await readdir(folder).catch(() => null);
      if (entries === null) {
        unreadable += 1; // Cannot tell what is inside: never offered.
        continue;
      }
      if (!entries.includes('ShipItState.plist') && !entries.some((e) => e.startsWith('ShipIt_'))) {
        continue; // Not Squirrel's folder after all.
      }
      const downloads = entries.filter((e) => e.startsWith('update.') || e.endsWith('.resumedata'));
      if (downloads.length === 0) {
        continue; // Only state and log files: nothing worth offering.
      }
      const appName = await appNameFor(ctx, bundleId);
      const label = appName ?? bundleId;
      const facts = [
        `Squirrel updater folder of ${appName ?? `the app with bundle ID ${bundleId}`}`,
        `${plural(downloads.length, 'downloaded update', 'downloaded updates')} (${downloads.join(', ')})`,
      ];
      if (appName === null) {
        facts.push('No installed app with this bundle ID was found');
      }
      candidates.push({
        key: path.relative(ctx.home, folder),
        title: `${label} update downloads`,
        path: folder,
        facts,
        blockedBy: [
          ...await blockWhileAppRunning(ctx, bundleId, label),
          ...await blockWhileRunning(ctx, 'an app updater (ShipIt)', (proc) => path.basename(proc.executable) === 'ShipIt'),
        ],
      });
    }
    if (candidates.length === 0) {
      return unreadable > 0
        ? { status: 'not-checked', reason: `${plural(unreadable, 'updater folder', 'updater folders')} could not be read` }
        : { status: 'none', reason: 'No app has update downloads waiting' };
    }
    return { status: 'found', candidates };
  },
};
