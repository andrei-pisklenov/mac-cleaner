import { chmod, symlink, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { scan } from '../../scanner.ts';
import { proc } from '../../testing/fake-system.ts';
import type { FakeSystemOptions } from '../../testing/fake-system.ts';
import { makeTempDir, writeTree } from '../../testing/fixture.ts';
import type { ScanContext } from '../types.ts';
import { chromeCache } from './chrome-cache.ts';
import { jetbrainsOldCaches } from './jetbrains-old-caches.ts';
import { jsiiCache } from './jsii-cache.ts';
import { playwrightOldBrowsers, referencedFolders } from './playwright-old-browsers.ts';
import { updateDownloads } from './update-downloads.ts';
import { testContext } from '../test-context.ts';

async function context(system: FakeSystemOptions = {}, now = new Date()): Promise<ScanContext> {
  return testContext(system, { now });
}

async function age(target: string, days: number): Promise<void> {
  const when = new Date(Date.now() - days * 86_400_000);
  await utimes(target, when, when);
}

describe('Google Chrome cache', () => {
  it('finds the cache folder with profile caches', async () => {
    const ctx = await context();
    await writeTree(ctx.home, { 'Library/Caches/Google/Chrome/Default/Cache/data': 1000, 'Library/Caches/Google/Chrome/Profile 1/x': 'x' });
    const report = await scan([chromeCache], ctx);
    expect(report.findings.map((f) => f.displayPath)).toEqual(['~/Library/Caches/Google/Chrome']);
    expect(report.findings[0]!.facts[0]).toMatch(/2 Chrome profiles/);
    expect(report.findings[0]!.blockedBy).toEqual([]);
  });

  it('waits while Chrome runs (its bundle ID in any letter case), and when running apps are unknown', async () => {
    for (const bundleIds of [['com.google.Chrome'], ['com.google.chrome'], null]) {
      const ctx = await context({ bundleIds });
      await writeTree(ctx.home, { 'Library/Caches/Google/Chrome/Default/x': 'x' });
      const report = await scan([chromeCache], ctx);
      expect(report.findings[0]!.blockedBy).toHaveLength(1);
    }
  });

  it('leaves a Chrome folder without profile caches alone', async () => {
    const ctx = await context();
    await writeTree(ctx.home, { 'Library/Caches/Google/Chrome/something-else/x': 'x' });
    const report = await scan([chromeCache], ctx);
    expect(report.findings).toEqual([]);
  });
});

describe('App update downloads', () => {
  it('offers only Squirrel folders that hold downloads, named after the app', async () => {
    const ctx = await context({ apps: { 'com.example.editor': ['/Applications/Editor.app'] } });
    await writeTree(ctx.home, {
      'Library/Caches/com.example.editor.ShipIt/ShipItState.plist': 'x',
      'Library/Caches/com.example.editor.ShipIt/update.abc123/Editor.zip': 50_000,
      'Library/Caches/com.example.chat.ShipIt/ShipItState.plist': 'x',
      'Library/Caches/com.example.chat.ShipIt/ShipIt_stdout.log': 'x',
      'Library/Caches/com.example.other.ShipIt/random-file': 'x',
    });
    const report = await scan([updateDownloads], ctx);
    expect(report.findings.map((f) => f.title)).toEqual(['Editor update downloads']);
    expect(report.findings[0]!.facts.join(' ')).toMatch(/1 downloaded update \(update\.abc123\)/);
  });

  it('waits while the app or an updater runs', async () => {
    const ctx = await context({
      bundleIds: ['com.example.editor'],
      processes: [proc('/Applications/Editor.app/Contents/Frameworks/Squirrel.framework/Resources/ShipIt')],
    });
    await writeTree(ctx.home, {
      'Library/Caches/com.example.editor.ShipIt/ShipItState.plist': 'x',
      'Library/Caches/com.example.editor.ShipIt/update.abc/x': 'x',
    });
    const report = await scan([updateDownloads], ctx);
    expect(report.findings[0]!.blockedBy).toHaveLength(2);
  });

  it('names the bundle ID when no app is installed for it', async () => {
    const ctx = await context();
    await writeTree(ctx.home, {
      'Library/Caches/com.gone.app.ShipIt/ShipItState.plist': 'x',
      'Library/Caches/com.gone.app.ShipIt/delta.resumedata': 'x',
    });
    const report = await scan([updateDownloads], ctx);
    expect(report.findings[0]!.title).toBe('com.gone.app update downloads');
    expect(report.findings[0]!.facts.join(' ')).toMatch(/No installed app/);
  });
});

describe('App update downloads without a Caches folder', () => {
  it('finds nothing when ~/Library/Caches does not exist', async () => {
    const ctx = await context();
    expect((await scan([updateDownloads], ctx)).nothingFound[0]?.message).toBe('There is no Caches folder');
  });
});

describe('JetBrains caches of removed versions', () => {
  /** Spotlight's answer for JetBrains apps: these paths, or null for "Spotlight unavailable". */
  function spotlight(apps: string[] | null): NonNullable<FakeSystemOptions['tool']> {
    return (candidates) => (candidates[0] === '/usr/bin/mdfind'
      ? apps === null ? { exitCode: 1, stdout: '' } : { exitCode: 0, stdout: apps.map((a) => `${a}\n`).join('') }
      : null);
  }

  /** A home with IntelliJ in ~/Applications; Spotlight knows it unless `system` says otherwise. */
  async function homeWithIde(
    installedDataDir: string,
    system?: (ide: string) => FakeSystemOptions,
  ): Promise<ScanContext> {
    const home = await makeTempDir('mac-cleaner-home-');
    const ide = path.join(home, 'Applications/IntelliJ IDEA.app');
    const ctx = await testContext(system?.(ide) ?? { tool: spotlight([ide]) }, {
      home,
      appFolders: [path.join(home, 'Applications')],
    });
    await writeTree(ctx.home, {
      [`Applications/IntelliJ IDEA.app/Contents/Resources/product-info.json`]: JSON.stringify({ dataDirectoryName: installedDataDir }),
      'Library/Caches/JetBrains/IntelliJIdea2025.1/index/x': 'x',
      'Library/Caches/JetBrains/IntelliJIdea2024.3/index/x': 'x',
      'Library/Caches/JetBrains/PyCharm2023.2/caches/x': 'x',
      'Library/Caches/JetBrains/Toolbox/x': 'x',
    });
    return ctx;
  }

  async function ageCaches(ctx: ScanContext, days: number): Promise<void> {
    const caches = path.join(ctx.home, 'Library/Caches/JetBrains');
    for (const name of ['IntelliJIdea2025.1', 'IntelliJIdea2024.3', 'PyCharm2023.2', 'IntelliJIdea2025.1/index', 'IntelliJIdea2024.3/index', 'PyCharm2023.2/caches']) {
      await age(path.join(caches, name), days);
    }
  }

  it('offers old versions unchanged for 180 days, never the installed one', async () => {
    const ctx = await homeWithIde('IntelliJIdea2025.1');
    await ageCaches(ctx, 200);
    const report = await scan([jetbrainsOldCaches], ctx);
    expect(report.findings.map((f) => f.title).sort()).toEqual([
      'JetBrains caches of IntelliJIdea2024.3',
      'JetBrains caches of PyCharm2023.2',
    ]);
    expect(report.findings[0]!.blockedBy).toEqual([]);
  });

  it('skips old versions used within JetBrains\' own 180 days', async () => {
    const ctx = await homeWithIde('IntelliJIdea2025.1');
    await ageCaches(ctx, 100);
    expect((await scan([jetbrainsOldCaches], ctx)).findings).toEqual([]);
  });

  it('knows IDEs Spotlight finds elsewhere and those of Toolbox 1.x', async () => {
    const elsewhere = await makeTempDir('mac-cleaner-apps-');
    await writeTree(elsewhere, { 'PyCharm.app/Contents/Resources/product-info.json': JSON.stringify({ dataDirectoryName: 'PyCharm2023.2' }) });
    const pycharm = path.join(elsewhere, 'PyCharm.app');
    const toolboxIde = 'Library/Application Support/JetBrains/Toolbox/apps/IDEA-U/ch-0/243.1/IntelliJ IDEA.app';
    const ctx = await homeWithIde('IntelliJIdea2025.1', (ide) => ({
      tool: spotlight([ide, pycharm, path.join(path.dirname(path.dirname(ide)), toolboxIde)]),
    }));
    await writeTree(ctx.home, { [`${toolboxIde}/Contents/Resources/product-info.json`]: JSON.stringify({ dataDirectoryName: 'IntelliJIdea2024.3' }) });
    await ageCaches(ctx, 200);
    const report = await scan([jetbrainsOldCaches], ctx);
    // Checked completely, and both old-looking versions belong to installed IDEs: nothing offered.
    expect(report.notChecked).toEqual([]);
    expect(report.findings).toEqual([]);

    // The Toolbox folder is read on its own: an IDE there that Spotlight does not list is the
    // canary that makes the rule wait, which only happens when the walk finds it.
    const missed = await homeWithIde('IntelliJIdea2025.1', (ide) => ({ tool: spotlight([ide, pycharm]) }));
    await writeTree(missed.home, { [`${toolboxIde}/Contents/Resources/product-info.json`]: JSON.stringify({ dataDirectoryName: 'IntelliJIdea2024.3' }) });
    await ageCaches(missed, 200);
    expect((await scan([jetbrainsOldCaches], missed)).notChecked).toHaveLength(1);
  });

  it('does not count IntelliJ-platform IDEs of other vendors (Android Studio) as missed by Spotlight', async () => {
    const ctx = await homeWithIde('IntelliJIdea2025.1', (ide) => ({
      tool: (candidates, args) => {
        if (candidates[0] === '/usr/bin/plutil') {
          return args.at(-1)?.includes('Android Studio.app') === true
            ? { exitCode: 0, stdout: 'com.google.android.studio\n' }
            : { exitCode: 0, stdout: 'com.jetbrains.intellij\n' };
        }
        return spotlight([ide])(candidates, args);
      },
    }));
    await writeTree(ctx.home, {
      'Applications/Android Studio.app/Contents/Resources/product-info.json': JSON.stringify({ dataDirectoryName: 'AndroidStudio2025.1' }),
    });
    await ageCaches(ctx, 200);
    const report = await scan([jetbrainsOldCaches], ctx);
    expect(report.notChecked).toEqual([]);
    expect(report.findings.map((f) => f.title).sort()).toEqual([
      'JetBrains caches of IntelliJIdea2024.3',
      'JetBrains caches of PyCharm2023.2',
    ]);
  });

  it('offers nothing when Spotlight cannot be asked or misses an IDE the folders show', async () => {
    for (const answer of [null, []]) {
      const blind = await homeWithIde('IntelliJIdea2025.1', () => ({ tool: spotlight(answer) }));
      await ageCaches(blind, 200);
      const report = await scan([jetbrainsOldCaches], blind);
      expect(report.findings).toEqual([]);
      expect(report.notChecked).toHaveLength(1);
    }
  });

  it('waits while a JetBrains IDE runs, but not for the Toolbox app alone', async () => {
    const running = await homeWithIde('IntelliJIdea2025.1', (ide) => ({
      tool: spotlight([ide]),
      processes: [proc('/Applications/GoLand.app/Contents/MacOS/goland')],
    }));
    await ageCaches(running, 200);
    expect((await scan([jetbrainsOldCaches], running)).findings[0]!.blockedBy).toEqual(['A JetBrains IDE is running (1 process); quit it first']);

    const unknown = await homeWithIde('IntelliJIdea2025.1', (ide) => ({ tool: spotlight([ide]), processes: null }));
    await ageCaches(unknown, 200);
    expect((await scan([jetbrainsOldCaches], unknown)).findings[0]!.blockedBy).toEqual(['Could not check whether a JetBrains IDE is running']);

    const toolbox = await homeWithIde('IntelliJIdea2025.1', (ide) => ({
      tool: spotlight([ide]),
      processes: [proc('/Users/x/Applications/JetBrains Toolbox.app/Contents/MacOS/jetbrains-toolbox')],
    }));
    await ageCaches(toolbox, 200);
    expect((await scan([jetbrainsOldCaches], toolbox)).findings[0]!.blockedBy).toEqual([]);
  });
});

describe('AWS jsii cache', () => {
  it('finds the package cache and waits while jsii runs', async () => {
    const ctx = await context({ processes: [proc('node /x/node_modules/@jsii/runtime/bin/jsii-runtime.js')] });
    await writeTree(ctx.home, { 'Library/Caches/com.amazonaws.jsii/package-cache/a/b': 'x' });
    const report = await scan([jsiiCache], ctx);
    expect(report.findings.map((f) => f.displayPath)).toEqual(['~/Library/Caches/com.amazonaws.jsii']);
    expect(report.findings[0]!.blockedBy.join(' ')).toMatch(/jsii/);
  });
});

describe('Old Playwright browsers', () => {
  it('reads browser folders, including per-platform overrides', () => {
    const json = JSON.stringify({
      browsers: [
        { name: 'chromium', revision: '1254' },
        { name: 'chromium-headless-shell', revision: '1254' },
        { name: 'webkit', revision: '2388', revisionOverrides: { mac14: '2251' } },
      ],
    });
    expect(referencedFolders(json).sort()).toEqual(['chromium-1254', 'chromium_headless_shell-1254', 'webkit-2251', 'webkit-2388']);
  });

  async function homeWithPlaywright(links = true): Promise<{ ctx: ScanContext; project: string }> {
    const ctx = await context();
    const project = await makeTempDir('mac-cleaner-project-');
    await writeTree(project, {
      'node_modules/playwright-core/browsers.json': JSON.stringify({ browsers: [{ name: 'chromium', revision: '1200' }] }),
    });
    await writeTree(ctx.home, {
      'Library/Caches/ms-playwright/chromium-1100/x': 'x', // unused, old
      'Library/Caches/ms-playwright/chromium-1200/x': 'x', // used by the project
      'Library/Caches/ms-playwright/chromium-1300/x': 'x', // newest: always kept
      'Library/Caches/ms-playwright/firefox-1500/x': 'x', // only firefox build: newest, kept
      ...links
        ? {
            'Library/Caches/ms-playwright/.links/abc': path.join(project, 'node_modules/playwright-core'),
            'Library/Caches/ms-playwright/.links/gone': '/nonexistent/project/node_modules/playwright-core',
          }
        : {},
    });
    return { ctx, project };
  }

  it('offers only builds no project lists and that are not the newest', async () => {
    const { ctx } = await homeWithPlaywright();
    const report = await scan([playwrightOldBrowsers], ctx);
    expect(report.findings.map((f) => f.title)).toEqual(['Playwright chromium-1100']);
    expect(report.findings[0]!.facts.join(' ')).toMatch(/No project that uses Playwright lists chromium-1100 \(1 project checked\)/);
  });

  it('offers nothing when a project’s browser list cannot be read', async () => {
    const { ctx, project } = await homeWithPlaywright();
    await writeFile(path.join(project, 'node_modules/playwright-core/browsers.json'), 'not json');
    const report = await scan([playwrightOldBrowsers], ctx);
    expect(report.findings).toEqual([]);
    expect(report.notChecked).toHaveLength(1);
  });

  it('waits while Playwright runs, and when processes cannot be listed', async () => {
    const { ctx } = await homeWithPlaywright();
    const running = { ...ctx, system: (await context({ processes: [proc('/usr/local/bin/node /work/node_modules/.bin/playwright test')] })).system };
    expect((await scan([playwrightOldBrowsers], running)).findings[0]!.blockedBy).toEqual(['Playwright is running (1 process); quit it first']);
    const unknown = { ...ctx, system: (await context({ processes: null })).system };
    expect((await scan([playwrightOldBrowsers], unknown)).findings[0]!.blockedBy).toEqual(['Could not check whether Playwright is running']);
  });

  it('follows PLAYWRIGHT_BROWSERS_PATH inside the home folder; "0" (browsers inside each project) and outside are ignored', async () => {
    const { ctx } = await homeWithPlaywright();
    await writeTree(ctx.home, { 'browsers/.links/x': '/nonexistent', 'browsers/chromium-1000/x': 'x', 'browsers/chromium-1001/x': 'x' });
    const moved = await scan([playwrightOldBrowsers], { ...ctx, env: { PLAYWRIGHT_BROWSERS_PATH: path.join(ctx.home, 'browsers') } });
    expect(moved.findings.map((f) => f.displayPath)).toEqual(['~/browsers/chromium-1000']);
    for (const value of ['0', '/tmp/browsers']) {
      const report = await scan([playwrightOldBrowsers], { ...ctx, env: { PLAYWRIGHT_BROWSERS_PATH: value } });
      expect(report.findings.map((f) => f.displayPath), value).toEqual(['~/Library/Caches/ms-playwright/chromium-1100']);
    }
  });

  it('offers nothing when a project folder cannot be looked at, rather than taking it as gone', async () => {
    const { ctx, project } = await homeWithPlaywright();
    await chmod(path.join(project, 'node_modules'), 0o000);
    try {
      const report = await scan([playwrightOldBrowsers], ctx);
      expect(report.findings).toEqual([]);
      expect(report.notChecked[0]!.message).toMatch(/could not be read/);
    } finally {
      await chmod(path.join(project, 'node_modules'), 0o755);
    }
  });

  it('follows a .links record that names a symbolic link to a project', async () => {
    const { ctx, project } = await homeWithPlaywright();
    const linked = path.join(await makeTempDir('mac-cleaner-link-'), 'playwright-core');
    await symlink(path.join(project, 'node_modules/playwright-core'), linked);
    await writeFile(path.join(ctx.home, 'Library/Caches/ms-playwright/.links/abc'), linked);
    const report = await scan([playwrightOldBrowsers], ctx);
    // chromium-1200 is still listed by the project behind the link.
    expect(report.findings.map((f) => f.title)).toEqual(['Playwright chromium-1100']);
  });

  it('offers nothing when Playwright\'s list of projects (.links) is missing', async () => {
    const { ctx } = await homeWithPlaywright(false);
    const report = await scan([playwrightOldBrowsers], ctx);
    expect(report.findings).toEqual([]);
    expect(report.notChecked).toHaveLength(1);
  });
});
