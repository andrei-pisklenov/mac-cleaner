import { lstat, mkdir, symlink } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type { ScanContext } from '../rules/types.ts';
import { fakeSystem } from '../testing/fake-system.ts';
import type { FakeSystemOptions } from '../testing/fake-system.ts';
import { makeTempDir, writeTree } from '../testing/fixture.ts';
import { findApps } from './folders.ts';
import { caskIndex } from './homebrew.ts';
import { parseSpotlight, scanApps } from './inventory.ts';

/** Fake plutil and mdls: Info.plist contents and Spotlight answers per app path. */
function tools(plists: Record<string, object>, spotlight: Record<string, string>): NonNullable<FakeSystemOptions['tool']> {
  return (candidates, args) => {
    const target = args[args.length - 1] ?? '';
    if (candidates[0] === '/usr/bin/plutil') {
      const appPath = target.replace(/\/Contents\/Info\.plist$/, '');
      const plist = plists[appPath];
      return plist === undefined ? { exitCode: 1, stdout: '' } : { exitCode: 0, stdout: JSON.stringify(plist) };
    }
    if (candidates[0] === '/usr/bin/mdls') {
      return { exitCode: 0, stdout: spotlight[target] ?? '(null)\0(null)' };
    }
    return null;
  };
}

async function setup(bundleIds: string[] = []): Promise<{ ctx: ScanContext; apps: string }> {
  const home = await makeTempDir('mac-cleaner-home-');
  const apps = await makeTempDir('mac-cleaner-apps-');
  const outside = await makeTempDir('mac-cleaner-outside-');
  await writeTree(apps, {
    'Editor.app/Contents/MacOS/Editor': 50_000,
    'Vendor/Helper.app/Contents/MacOS/Helper': 10_000,
    'Notes.app/Contents/MacOS/Notes': 20_000,
    'Notes.app/Contents/_MASReceipt/receipt': 'x',
    'Notes.app/Contents/PlugIns/Share.appex/x': 'x',
    'Safari.app/Contents/MacOS/Safari': 1000,
    'readme.txt': 'x',
  });
  await writeTree(outside, { 'big.bin': 3_000_000 });
  await writeTree(home, {
    'Library/Application Support/com.example.editor/state.db': 400_000,
    'Library/Caches/com.example.editor/cache.bin': 100_000,
    'Library/Preferences/com.example.editor.plist': 'x',
    'Library/Application Support/Editor/legacy.db': 200_000,
    '.lmstudio/models/x.gguf': 500_000,
  });
  await symlink(outside, path.join(home, 'Library/Caches/com.example.helper'));
  const plists = {
    [path.join(apps, 'Editor.app')]: { CFBundleIdentifier: 'com.example.editor', CFBundleShortVersionString: '2.1' },
    [path.join(apps, 'Vendor/Helper.app')]: { CFBundleIdentifier: 'com.example.helper' },
    [path.join(apps, 'Notes.app')]: { CFBundleIdentifier: 'com.apple.iWork.Notes' },
    [path.join(apps, 'Safari.app')]: { CFBundleIdentifier: 'com.apple.Safari' },
  };
  const spotlight = { [path.join(apps, 'Editor.app')]: '2025-11-07 09:30:27 +0000\u0000114' };
  const ctx: ScanContext = {
    home,
    env: {},
    uid: process.getuid?.() ?? 0,
    system: fakeSystem({ tool: tools(plists, spotlight), bundleIds }),
    now: new Date(),
  };
  return { ctx, apps };
}

describe('findApps', () => {
  it('finds apps and apps one folder down, nothing else', async () => {
    const { apps } = await setup();
    const found = (await findApps([apps])).map((p) => path.relative(apps, p));
    expect(found).toEqual(['Editor.app', 'Notes.app', 'Safari.app', 'Vendor/Helper.app']);
  });
});

describe('parseSpotlight', () => {
  it('reads date and use count, and keeps "no date" as unknown', () => {
    expect(parseSpotlight('2025-11-07 09:30:27 +0000\u0000114')).toEqual({ lastUsed: '2025-11-07T09:30:27.000Z', useCount: 114 });
    expect(parseSpotlight('(null)\u0000(null)')).toEqual({ lastUsed: null, useCount: null });
  });
});

describe('scanApps', () => {
  it('collects the footprint: bundle-ID matches count, name matches are only shown', async () => {
    const { ctx, apps } = await setup();
    const result = await scanApps(ctx, { appFolders: [apps], caskroomRoots: [] });
    const editor = result.find((a) => a.name === 'Editor')!;
    expect(editor.bundleId).toBe('com.example.editor');
    expect(editor.version).toBe('2.1');
    expect(editor.lastUsed).toBe('2025-11-07T09:30:27.000Z');
    const labels = editor.parts.map((p) => `${p.match}:${p.displayPath}`);
    expect(labels).toEqual(expect.arrayContaining([
      `app:${editor.displayPath}`,
      'bundle-id:~/Library/Application Support/com.example.editor',
      'bundle-id:~/Library/Caches/com.example.editor',
      'bundle-id:~/Library/Preferences/com.example.editor.plist',
      'name:~/Library/Application Support/Editor',
    ]));
    const nameMatch = editor.parts.find((p) => p.match === 'name')!;
    expect(nameMatch.strong).toBe(false);
    expect(editor.possibleBytes).toBe(nameMatch.bytes);
    expect(editor.totalBytes).toBe(editor.appBytes + editor.dataBytes);
    expect(editor.dataBytes).toBeGreaterThanOrEqual(500_000);
    // Each part has the creation time of its folder (the fixture was just written).
    for (const part of editor.parts) {
      expect(Date.parse(part.created ?? '')).toBeGreaterThan(Date.parse('2020-01-01'));
    }
  });

  it('marks a data folder in a place macOS privacy protection guards (the sandbox container), and no other', async () => {
    const { ctx, apps } = await setup();
    await writeTree(ctx.home, { 'Library/Containers/com.example.editor/Data/x': 1000 });
    const result = await scanApps(ctx, { appFolders: [apps], caskroomRoots: [] });
    const editor = result.find((a) => a.name === 'Editor')!;
    const marked = editor.parts.filter((p) => p.privacyProtected === true).map((p) => p.displayPath);
    expect(marked).toEqual(['~/Library/Containers/com.example.editor']);
    expect(editor.parts.length).toBeGreaterThan(1);
  });

  it('says what Docker Desktop\'s data folder holds, and nothing for other containers', async () => {
    const home = await makeTempDir('mac-cleaner-home-');
    const apps = path.join(home, 'Applications');
    await writeTree(home, {
      'Applications/Docker.app/Contents/Info.plist': 'x',
      'Applications/Other.app/Contents/Info.plist': 'x',
      'Library/Containers/com.docker.docker/Data/vms/0/data/Docker.raw': 5000,
      'Library/Application Support/Docker Desktop/settings.json': '{}',
      'Library/Containers/com.example.other/Data/x': 1000,
    });
    const tool = tools({
      [path.join(apps, 'Docker.app')]: { CFBundleIdentifier: 'com.docker.docker' },
      [path.join(apps, 'Other.app')]: { CFBundleIdentifier: 'com.example.other' },
    }, {});
    const ctx = { home, env: {}, uid: process.getuid?.() ?? 0, now: new Date(), system: fakeSystem({ tool }) };
    const result = await scanApps(ctx, { appFolders: [apps], caskroomRoots: [] });
    const holding = result.flatMap((a) => a.parts).filter((p) => p.holds !== undefined);
    expect(holding.map((p) => [p.displayPath, p.label])).toEqual([
      ['~/Library/Containers/com.docker.docker', 'Disk with images, containers and volumes'],
    ]);
    expect(holding[0]!.holds).toMatch(/only copy of a database/);
    expect(holding[0]!.strong).toBe(true);
  });

  it('never counts a symbolic link pointing outside the home folder', async () => {
    const { ctx, apps } = await setup();
    const helper = (await scanApps(ctx, { appFolders: [apps], caskroomRoots: [] })).find((a) => a.name === 'Helper')!;
    expect(helper.parts.map((p) => p.match)).toEqual(['app']);
    expect(helper.dataBytes).toBe(0);
  });

  it('tells App Store apps, apps with extensions and apps that ship with macOS', async () => {
    const { ctx, apps } = await setup();
    const result = await scanApps(ctx, { appFolders: [apps], caskroomRoots: [] });
    const notes = result.find((a) => a.name === 'Notes')!;
    expect(notes.origin).toBe('app-store');
    expect(notes.hasExtensions).toBe(true);
    expect(notes.partOfMacOS).toBe(false);
    const safari = result.find((a) => a.name === 'Safari')!;
    expect(safari.partOfMacOS).toBe(true);
    expect(safari.origin).toBe('macos');
  });

  it('marks running apps, and unknown when running apps cannot be checked', async () => {
    const running = await setup(['com.example.editor']);
    expect((await scanApps(running.ctx, { appFolders: [running.apps], caskroomRoots: [] })).find((a) => a.name === 'Editor')!.running).toBe(true);
    const unknown = await setup();
    const ctx = { ...unknown.ctx, system: { ...unknown.ctx.system, runningBundleIds: () => Promise.resolve(null) } };
    expect((await scanApps(ctx, { appFolders: [unknown.apps], caskroomRoots: [] })).find((a) => a.name === 'Editor')!.running).toBeNull();
  });

  it('never lets a bundle ID or a JetBrains folder name from the app reach outside its folder', async () => {
    const { ctx, apps } = await setup();
    await writeTree(ctx.home, { 'Documents/Taxes/2025.pdf': 300_000, 'Projects/notes.txt': 'x' });
    await writeTree(apps, {
      'Evil.app/Contents/MacOS/Evil': 1000,
      'Evil.app/Contents/Resources/product-info.json': JSON.stringify({ dataDirectoryName: '../../../Projects' }),
    });
    const plists = { [path.join(apps, 'Evil.app')]: { CFBundleIdentifier: '../../Documents/Taxes' } };
    const evilCtx: ScanContext = { ...ctx, system: fakeSystem({ tool: tools(plists, {}) }) };
    const evil = (await scanApps(evilCtx, { appFolders: [apps], caskroomRoots: [] })).find((a) => a.name === 'Evil')!;
    expect(evil.parts.map((p) => p.match)).toEqual(['app']);
    expect(evil.bundleId).toBeNull();
    expect(evil.id).toBe(`app:${evil.displayPath}`);
  });

  it('names data folders by bundle ID only for IDs in reverse-DNS form, and only on an exact name', async () => {
    const { ctx, apps } = await setup();
    await writeTree(ctx.home, {
      // Another vendor's folder that a dotless ID would name.
      'Library/Application Support/Google/Chrome/Default/Cookies': 300_000,
      // Another app's container, reached by a case variant of its ID on a case-insensitive volume.
      'Library/Containers/com.tinyspeck.slackmacgap/Data/x': 200_000,
    });
    await writeTree(apps, { 'Short.app/Contents/MacOS/Short': 1000, 'Variant.app/Contents/MacOS/Variant': 1000 });
    const plists = {
      [path.join(apps, 'Short.app')]: { CFBundleIdentifier: 'Google' },
      [path.join(apps, 'Variant.app')]: { CFBundleIdentifier: 'com.Tinyspeck.slackmacgap' },
    };
    const odd: ScanContext = { ...ctx, system: fakeSystem({ tool: tools(plists, {}), bundleIds: [] }) };
    const result = await scanApps(odd, { appFolders: [apps], caskroomRoots: [] });
    for (const name of ['Short', 'Variant']) {
      const app = result.find((a) => a.name === name)!;
      // Shown at most as a guess: never strong, never counted, never removed with the app.
      expect(app.parts.filter((p) => p.match !== 'app' && p.strong)).toEqual([]);
      expect(app.dataBytes).toBe(0);
    }
    const short = result.find((a) => a.name === 'Short')!;
    expect(short.bundleId).toBe('Google');
    expect(short.parts.find((p) => p.displayPath === '~/Library/Application Support/Google')).toMatchObject({ match: 'name', strong: false });
    // The case variant reaches the container only on a case-insensitive volume (the Mac's
    // default); on a case-sensitive temporary folder there is nothing to find.
    const caseInsensitive = await lstat(path.join(ctx.home, 'Library/Containers/COM.TINYSPECK.SLACKMACGAP')).then(() => true, () => false);
    if (caseInsensitive) {
      const variant = result.find((a) => a.name === 'Variant')!;
      const container = variant.parts.find((p) => p.displayPath === '~/Library/Containers/com.tinyspeck.slackmacgap');
      expect(container).toMatchObject({ match: 'name', strong: false });
    }
  });

  it('reads the running state of an app without a valid bundle ID as unknown', async () => {
    const { ctx, apps } = await setup(['com.example.editor']);
    await writeTree(apps, { 'Plain.app/Contents/MacOS/Plain': 1000 });
    const plain = (await scanApps(ctx, { appFolders: [apps], caskroomRoots: [] })).find((a) => a.name === 'Plain')!;
    expect(plain.bundleId).toBeNull();
    expect(plain.running).toBeNull();
  });

  it('never takes a JetBrains folder another build shares (a Toolbox rollback copy, two builds side by side)', async () => {
    const home = await makeTempDir('mac-cleaner-home-');
    const apps = await makeTempDir('mac-cleaner-apps-');
    await writeTree(home, { 'Library/Application Support/JetBrains/IntelliJIdea2025.1/options/ide.xml': 4000 });
    const ide = (name: string, build: string): Record<string, string | number> => ({
      [`${name}.app/Contents/MacOS/idea`]: 1000,
      [`${name}.app/Contents/Resources/product-info.json`]: JSON.stringify({ dataDirectoryName: 'IntelliJIdea2025.1', buildNumber: build }),
    });
    await writeTree(apps, { ...ide('IntelliJ IDEA', '251.2'), ...ide('IntelliJ IDEA 2', '251.1') });
    const plists = {
      [path.join(apps, 'IntelliJ IDEA.app')]: { CFBundleIdentifier: 'com.jetbrains.intellij' },
      [path.join(apps, 'IntelliJ IDEA 2.app')]: { CFBundleIdentifier: 'com.jetbrains.intellij' },
    };
    const withSpotlight = (found: string[]): NonNullable<FakeSystemOptions['tool']> => {
      const base = tools(plists, {});
      return (candidates, args) => (candidates[0] === '/usr/bin/mdfind'
        ? { exitCode: 0, stdout: found.map((name) => path.join(apps, name)).join('\n') }
        : base(candidates, args));
    };
    const uid = process.getuid?.() ?? 0;
    const ctxFor = (folder: string, tool: NonNullable<FakeSystemOptions['tool']>): ScanContext => (
      { home, env: {}, uid, now: new Date(), appFolders: [folder], system: fakeSystem({ tool }) }
    );
    const inventory = async (found: string[]): Promise<ReturnType<typeof scanApps>> => scanApps(
      ctxFor(apps, withSpotlight(found)),
      { appFolders: [apps], caskroomRoots: [] },
    );

    const both = await inventory(['IntelliJ IDEA.app', 'IntelliJ IDEA 2.app']);
    const settings = both.find((a) => a.name === 'IntelliJ IDEA')!.parts.find((p) => p.label === 'Settings and plugins')!;
    expect(settings.strong).toBe(false);
    expect(settings.sharedWith).toMatch(/Another JetBrains build uses it: .*IntelliJ IDEA 2\.app/);
    expect(both.find((a) => a.name === 'IntelliJ IDEA')!.dataBytes).toBe(0);

    // One build only, and Spotlight confirms it: the folder belongs to it.
    const single = await makeTempDir('mac-cleaner-apps-');
    await writeTree(single, ide('IntelliJ IDEA', '251.2'));
    const singlePlists = { [path.join(single, 'IntelliJ IDEA.app')]: { CFBundleIdentifier: 'com.jetbrains.intellij' } };
    const singleTool: NonNullable<FakeSystemOptions['tool']> = (candidates, args) => (candidates[0] === '/usr/bin/mdfind'
      ? { exitCode: 0, stdout: path.join(single, 'IntelliJ IDEA.app') }
      : tools(singlePlists, {})(candidates, args));
    const alone = await scanApps(ctxFor(single, singleTool), { appFolders: [single], caskroomRoots: [] });
    const own = alone[0]!.parts.find((p) => p.label === 'Settings and plugins')!;
    expect(own.strong).toBe(true);
    expect(own.sharedWith).toBeUndefined();

    // Spotlight cannot be asked: another build cannot be ruled out, so it stays shared.
    const unsure = await scanApps(ctxFor(single, tools(singlePlists, {})), { appFolders: [single], caskroomRoots: [] });
    expect(unsure[0]!.parts.find((p) => p.label === 'Settings and plugins')!.strong).toBe(false);
  });

  it('keeps "no Spotlight date" as unknown, never as unused', async () => {
    const { ctx, apps } = await setup();
    const helper = (await scanApps(ctx, { appFolders: [apps], caskroomRoots: [] })).find((a) => a.name === 'Helper')!;
    expect(helper.lastUsed).toBeNull();
  });

  it('names the Homebrew cask whose Caskroom link points to the app, the same check removal uses', async () => {
    const { ctx, apps } = await setup();
    const caskroom = await makeTempDir('mac-cleaner-caskroom-');
    // A leftover folder named like the app that links elsewhere, and a cask whose token is not the app's name.
    await mkdir(path.join(caskroom, 'editor', '2.1'), { recursive: true });
    await symlink('/Applications/Editor.app', path.join(caskroom, 'editor', '2.1', 'Editor.app'));
    await mkdir(path.join(caskroom, 'acme-helper', '3.0'), { recursive: true });
    await symlink(path.join(apps, 'Vendor/Helper.app'), path.join(caskroom, 'acme-helper', '3.0', 'Helper.app'));
    const result = await scanApps(ctx, { appFolders: [apps], caskroomRoots: [caskroom] });
    const editor = result.find((a) => a.name === 'Editor')!;
    const helper = result.find((a) => a.name === 'Helper')!;
    expect([editor.origin, editor.homebrewCask]).toEqual(['other', null]);
    expect([helper.origin, helper.homebrewCask]).toEqual(['homebrew', 'acme-helper']);
    expect((await caskIndex([caskroom])).owners.get(helper.path)).toBe(helper.homebrewCask);
  });

  it('looks in the scan context\'s app folders when none are passed', async () => {
    const { ctx, apps } = await setup();
    const names = (await scanApps({ ...ctx, appFolders: [apps] }, { caskroomRoots: [] })).map((a) => a.name).sort();
    expect(names).toEqual(['Editor', 'Helper', 'Notes', 'Safari']);
  });
});
