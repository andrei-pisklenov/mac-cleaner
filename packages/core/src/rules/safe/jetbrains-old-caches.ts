import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { formatNumber } from '../../format.ts';
import { blockWhileRunning, daysSince, isRealFolder, shallowNewestChange } from '../helpers.ts';
import { installedBuild, installedJetBrainsVersions } from '../shared/jetbrains.ts';
import { EVIDENCE } from '../sources.ts';
import type { Candidate, Rule } from '../types.ts';

/** A JetBrains cache folder name: product plus version, such as IntelliJIdea2025.1 or WebStorm2024.3. */
const VERSIONED_NAME = /^[A-Za-z]+\d{4}\.\d+$/;

/** Only offer caches nothing has touched for this long: the same wait as JetBrains' own cleanup. */
const MIN_UNCHANGED_DAYS = 180;

/** A JetBrains IDE process: an app of the IDE family (not the Toolbox), or the IntelliJ platform's main class. */
const IDE_APPS = [
  'IntelliJ',
  'PyCharm',
  'WebStorm',
  'GoLand',
  'CLion',
  'Rider',
  'PhpStorm',
  'RubyMine',
  'DataGrip',
  'DataSpell',
  'RustRover',
  'Aqua',
  'Writerside',
  'Fleet',
  'JetBrains(?! Toolbox)',
];
const IDE_PROCESS = new RegExp(`/(?:${IDE_APPS.join('|')})[^/]*\\.app/`, 'i');

export const jetbrainsOldCaches: Rule = {
  id: 'ide-caches/jetbrains-old-versions',
  version: 3,
  list: 'safe',
  title: 'JetBrains caches of removed IDE versions',
  why: 'Caches and indexes of a JetBrains IDE version that is no longer installed. JetBrains deletes these '
    + 'itself after a while ("Delete Leftover IDE Directories").',
  after: 'Nothing changes for the installed IDEs. The old version’s Local History goes with it, as with '
    + 'JetBrains’ own cleanup. Settings and plugins live elsewhere and are not touched.',
  action: { kind: 'quarantine' },
  sources: [{
    kind: 'official',
    title: 'Directories used by the IDE | IntelliJ IDEA Documentation',
    url: 'https://www.jetbrains.com/help/idea/directories-used-by-the-ide-to-store-settings-caches-plugins-and-logs.html',
  }],
  evidence: `${EVIDENCE}#13-jetbrains-ide-caches-of-versions-no-longer-installed`,
  roots: (ctx) => [path.join(ctx.home, 'Library', 'Caches', 'JetBrains')],
  claims: (ctx) => [path.join(ctx.home, 'Library', 'Caches', 'JetBrains')],
  find: async (ctx) => {
    const root = path.join(ctx.home, 'Library', 'Caches', 'JetBrains');
    if (!(await isRealFolder(root))) {
      return { status: 'none', reason: 'No JetBrains caches' };
    }
    const installed = await installedJetBrainsVersions(ctx);
    if (!installed.complete) {
      return {
        status: 'not-checked',
        reason: 'Spotlight could not tell which JetBrains IDEs are installed (its index may be off)',
      };
    }
    const blockedBy = await blockWhileRunning(
      ctx,
      'a JetBrains IDE',
      (proc) => IDE_PROCESS.test(proc.executable) || proc.commandLine.includes('com.intellij.idea.Main'),
    );
    const names = [...installed.versions.keys()].sort();
    const installedNames = names.filter((n) => installedBuild(installed.versions.get(n) ?? []) !== undefined);
    const rollbackNames = names.filter((n) => !installedNames.includes(n));
    const installedList = (installedNames.length === 0 ? 'none found' : installedNames.join(', '))
      + (rollbackNames.length === 0 ? '' : `; kept by the Toolbox for rollback: ${rollbackNames.join(', ')}`);
    const candidates: Candidate[] = [];
    for (const name of (await readdir(root)).filter((n) => VERSIONED_NAME.test(n))) {
      const folder = path.join(root, name);
      // A rollback copy counts too: the Toolbox can switch back to it at once, and it deletes the
      // copy itself after a few days.
      if (installed.versions.has(name) || !(await isRealFolder(folder))) {
        continue;
      }
      const unchangedDays = daysSince(ctx, await shallowNewestChange(folder));
      if (unchangedDays < MIN_UNCHANGED_DAYS) {
        continue; // Used within JetBrains' own waiting time: maybe an IDE installed somewhere unusual.
      }
      candidates.push({
        key: path.relative(ctx.home, folder),
        title: `JetBrains caches of ${name}`,
        path: folder,
        facts: [
          `No installed JetBrains IDE uses ${name} (installed: ${installedList}; checked Applications, the Toolbox and Spotlight)`,
          `The folder and its top-level entries not changed for ${formatNumber(unchangedDays)} days (JetBrains' own cleanup waits ${formatNumber(MIN_UNCHANGED_DAYS)})`,
        ],
        blockedBy,
      });
    }
    return candidates.length === 0
      ? { status: 'none', reason: `Only caches of installed, rollback or recently used versions (installed: ${installedList})` }
      : { status: 'found', candidates };
  },
};
