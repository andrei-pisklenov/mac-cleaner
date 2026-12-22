import { utimes } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { scan } from '../../scanner.ts';
import type { ProcessInfo } from '../../system/probe.ts';
import { fakeSystem } from '../../testing/fake-system.ts';
import { makeTempDir, writeTree } from '../../testing/fixture.ts';
import { jetbrainsCurrentCaches } from '../review/jetbrains-current-caches.ts';
import { jetbrainsOldCaches } from '../safe/jetbrains-old-caches.ts';
import type { ScanContext } from '../types.ts';
import { compareBuilds } from './jetbrains.ts';

/**
 * JetBrains Toolbox keeps the previous build of an IDE for instant rollback. That copy can use the
 * same cache folder (dataDirectoryName) as the installed build, or the previous version's one.
 * Toolbox 1.x: apps/<product>/<channel>/<build>/<IDE>.app, older builds next to the newest.
 * Toolbox 2.0 and later: the IDE in ~/Applications, updated in place, and the previous build in
 * the Toolbox's cache folder.
 */

const TOOLBOX_1 = 'Library/Application Support/JetBrains/Toolbox/apps/IDEA-U/ch-0';
// Made up below the cache folder: JetBrains names only a `backup` folder (on Windows), and the
// rule counts every app anywhere in the cache folder as a rollback copy.
const TOOLBOX_CACHE = 'Library/Caches/JetBrains/Toolbox/backup/IDEA-U';
const CACHES = 'Library/Caches/JetBrains';

interface App {
  /** Relative to the home folder. */
  app: string;
  dataDir: string;
  build?: string;
}

/** A process running from inside an app bundle. Built by hand: the paths have spaces. */
function runningFrom(app: string): ProcessInfo {
  const executable = `${app}/Contents/MacOS/idea`;
  return { pid: 42, executable, commandLine: executable };
}

/**
 * A fake home with these apps and cache folders 200 days old. Spotlight lists `indexed` (default:
 * every app outside the Toolbox's cache folder) in the given order; `running` names one app.
 */
async function home(apps: App[], options: { indexed?: string[]; running?: string } = {}): Promise<ScanContext> {
  const root = await makeTempDir('mac-cleaner-home-');
  const tree: Record<string, string> = {};
  for (const a of apps) {
    tree[`${a.app}/Contents/Resources/product-info.json`] = JSON.stringify({
      dataDirectoryName: a.dataDir,
      ...(a.build === undefined ? {} : { buildNumber: a.build }),
    });
  }
  const dataDirs = [...new Set([...apps.map((a) => a.dataDir), 'PyCharm2023.2'])];
  for (const dir of dataDirs) {
    tree[`${CACHES}/${dir}/caches/x`] = 'x';
    tree[`${CACHES}/${dir}/index/x`] = 'x';
  }
  await writeTree(root, tree);
  const old = new Date(Date.now() - 200 * 86_400_000);
  for (const dir of dataDirs) {
    for (const sub of ['caches', 'index', '']) {
      await utimes(path.join(root, CACHES, dir, sub), old, old);
    }
  }
  const indexed = (options.indexed ?? apps.map((a) => a.app).filter((a) => !a.startsWith('Library/Caches/')))
    .map((a) => path.join(root, a));
  return {
    home: root,
    env: {},
    uid: process.getuid?.() ?? 0,
    now: new Date(),
    appFolders: [path.join(root, 'Applications')],
    system: fakeSystem({
      tool: (candidates) => (candidates[0] === '/usr/bin/mdfind'
        ? { exitCode: 0, stdout: indexed.map((a) => `${a}\n`).join('') }
        : null),
      processes: options.running === undefined ? [] : [runningFrom(path.join(root, options.running))],
    }),
  };
}

async function installedRule(ctx: ScanContext) {
  const report = await scan([jetbrainsCurrentCaches], ctx);
  return report.findings;
}

async function oldRule(ctx: ScanContext) {
  const report = await scan([jetbrainsOldCaches], ctx);
  expect(report.notChecked).toEqual([]);
  return report.findings.map((f) => f.title).sort();
}

describe('build numbers', () => {
  it('compare by their numbers, a missing one oldest', () => {
    expect(compareBuilds('251.23774.435', '251.9999.1')).toBeGreaterThan(0);
    expect(compareBuilds('243.1', '251.1')).toBeLessThan(0);
    expect(compareBuilds('251.1', '251.1')).toBe(0);
    expect(compareBuilds('', '1')).toBeLessThan(0);
  });
});

describe('JetBrains Toolbox 1.x rollback builds (apps/<product>/<channel>/<build>)', () => {
  const current = { app: `${TOOLBOX_1}/251.200/IntelliJ IDEA.app`, dataDir: 'IntelliJIdea2025.1', build: '251.200' };
  const sameVersion = { app: `${TOOLBOX_1}/251.100/IntelliJ IDEA.app`, dataDir: 'IntelliJIdea2025.1', build: '251.100' };
  const previousVersion = { app: `${TOOLBOX_1}/243.50/IntelliJ IDEA.app`, dataDir: 'IntelliJIdea2024.3', build: '243.50' };

  it('labels shared caches after the newest build, whatever order the apps are found in', async () => {
    for (const indexed of [[current.app, sameVersion.app], [sameVersion.app, current.app]]) {
      const ctx = await home([current, sameVersion], { indexed });
      const findings = await installedRule(ctx);
      expect(findings.map((f) => f.displayPath).sort()).toEqual([
        `~/${CACHES}/IntelliJIdea2025.1/caches`,
        `~/${CACHES}/IntelliJIdea2025.1/index`,
      ]);
      expect(findings[0]!.facts).toEqual([
        'Belongs to the installed IntelliJ IDEA 251.200',
        'Also used by the build 251.100 the JetBrains Toolbox keeps for rollback; waits while any of them runs',
      ]);
      expect(findings[0]!.blockedBy).toEqual([]);
    }
  });

  it('waits while either build runs', async () => {
    for (const running of [current.app, sameVersion.app]) {
      for (const indexed of [[current.app, sameVersion.app], [sameVersion.app, current.app]]) {
        const findings = await installedRule(await home([current, sameVersion], { indexed, running }));
        expect(findings).toHaveLength(2);
        for (const f of findings) {
          expect(f.blockedBy).toEqual(['IntelliJ IDEA is running (1 process); quit it first']);
        }
      }
    }
  });

  it('falls back to the build folder names without a build number', async () => {
    const ctx = await home([
      { app: current.app, dataDir: current.dataDir },
      { app: sameVersion.app, dataDir: sameVersion.dataDir },
    ], { running: sameVersion.app });
    const findings = await installedRule(ctx);
    expect(findings[0]!.facts[0]).toBe('Belongs to the installed IntelliJ IDEA 251.200');
    expect(findings[0]!.blockedBy).toHaveLength(1);
  });

  it('does not show a rollback build’s own version as installed, nor offer it as old', async () => {
    const ctx = await home([current, previousVersion]);
    expect((await installedRule(ctx)).map((f) => f.displayPath).sort()).toEqual([
      `~/${CACHES}/IntelliJIdea2025.1/caches`,
      `~/${CACHES}/IntelliJIdea2025.1/index`,
    ]);
    expect(await oldRule(ctx)).toEqual(['JetBrains caches of PyCharm2023.2']);
  });

  it('keeps builds in different channels (side-by-side versions) installed', async () => {
    const otherChannel = { ...previousVersion, app: previousVersion.app.replace('/ch-0/', '/ch-1/') };
    const ctx = await home([current, otherChannel]);
    expect((await installedRule(ctx)).map((f) => f.title).sort()).toEqual([
      'IntelliJ IDEA caches (IntelliJIdea2024.3)',
      'IntelliJ IDEA caches (IntelliJIdea2025.1)',
      'IntelliJ IDEA indexes (IntelliJIdea2024.3)',
      'IntelliJ IDEA indexes (IntelliJIdea2025.1)',
    ]);
  });
});

describe('JetBrains Toolbox 2.0 and later: rollback copy in the Toolbox cache folder', () => {
  const installed = { app: 'Applications/IntelliJ IDEA Ultimate.app', dataDir: 'IntelliJIdea2025.2', build: '252.200' };
  const sameVersion = { app: `${TOOLBOX_CACHE}/252.100/IntelliJ IDEA Ultimate.app`, dataDir: 'IntelliJIdea2025.2', build: '252.100' };
  const previousVersion = { app: `${TOOLBOX_CACHE}/251.300/IntelliJ IDEA Ultimate.app`, dataDir: 'IntelliJIdea2025.1', build: '251.300' };

  it('labels shared caches after the installed IDE, even when the copy is a newer build', async () => {
    // After a rollback the installed build is the older one; the copy in the cache is still a copy.
    const newerCopy = { ...sameVersion, build: '252.999' };
    for (const copy of [sameVersion, newerCopy]) {
      const findings = await installedRule(await home([installed, copy], { indexed: [copy.app, installed.app] }));
      expect(findings).toHaveLength(2);
      expect(findings[0]!.title).toBe('IntelliJ IDEA Ultimate caches (IntelliJIdea2025.2)');
      expect(findings[0]!.facts).toEqual([
        'Belongs to the installed IntelliJ IDEA Ultimate 252.200',
        `Also used by the build ${copy.build} the JetBrains Toolbox keeps for rollback; waits while any of them runs`,
      ]);
    }
  });

  it('waits while either the installed IDE or the rollback copy runs', async () => {
    for (const running of [installed.app, sameVersion.app]) {
      const findings = await installedRule(await home([installed, sameVersion], { running }));
      expect(findings.map((f) => f.blockedBy)).toEqual([
        ['IntelliJ IDEA Ultimate is running (1 process); quit it first'],
        ['IntelliJ IDEA Ultimate is running (1 process); quit it first'],
      ]);
    }
  });

  it('does not show the copy’s own version as installed, nor offer it as old', async () => {
    const ctx = await home([installed, previousVersion]);
    expect((await installedRule(ctx)).map((f) => f.title).sort()).toEqual([
      'IntelliJ IDEA Ultimate caches (IntelliJIdea2025.2)',
      'IntelliJ IDEA Ultimate indexes (IntelliJIdea2025.2)',
    ]);
    // Spotlight does not list the copy in the cache folder: still checked completely.
    expect(await oldRule(ctx)).toEqual(['JetBrains caches of PyCharm2023.2']);
  });

  it('names a folder two installed builds share after the newest and waits while either runs', async () => {
    const older = { app: 'Applications/IntelliJ IDEA Ultimate 2025.2.1.app', dataDir: 'IntelliJIdea2025.2', build: '252.100' };
    for (const indexed of [[installed.app, older.app], [older.app, installed.app]]) {
      for (const running of [undefined, installed.app, older.app]) {
        const options = { indexed, ...(running === undefined ? {} : { running }) };
        const findings = await installedRule(await home([installed, older], options));
        expect(findings.map((f) => f.title).sort()).toEqual([
          'IntelliJ IDEA Ultimate caches (IntelliJIdea2025.2)',
          'IntelliJ IDEA Ultimate indexes (IntelliJIdea2025.2)',
        ]);
        expect(findings[0]!.facts).toEqual([
          'Belongs to the installed IntelliJ IDEA Ultimate 252.200',
          'Also used by another installed IntelliJ IDEA Ultimate 2025.2.1 252.100; waits while any of them runs',
        ]);
        expect(findings[0]!.blockedBy).toHaveLength(running === undefined ? 0 : 1);
      }
    }
  });

  it('treats the copy as a copy when Spotlight lists it too', async () => {
    const ctx = await home([installed, previousVersion], { indexed: [previousVersion.app, installed.app] });
    expect((await installedRule(ctx)).map((f) => f.title)).not.toContain('IntelliJ IDEA Ultimate caches (IntelliJIdea2025.1)');
    expect(await oldRule(ctx)).toEqual(['JetBrains caches of PyCharm2023.2']);
  });

  it('offers the previous version once the Toolbox has deleted the copy', async () => {
    const ctx = await home([installed]);
    await writeTree(ctx.home, { [`${CACHES}/IntelliJIdea2025.1/index/x`]: 'x' });
    const old = new Date(Date.now() - 200 * 86_400_000);
    for (const sub of ['IntelliJIdea2025.1/index', 'IntelliJIdea2025.1']) {
      await utimes(path.join(ctx.home, CACHES, sub), old, old);
    }
    expect(await oldRule(ctx)).toEqual([
      'JetBrains caches of IntelliJIdea2025.1',
      'JetBrains caches of PyCharm2023.2',
    ]);
  });
});
