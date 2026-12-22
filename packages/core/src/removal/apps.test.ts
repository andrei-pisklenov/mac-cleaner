import { renameSync } from 'node:fs';
import { chmod, mkdir, rename, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { scanApps } from '../apps/inventory.ts';
import type { AppEntry } from '../apps/inventory.ts';
import { caskIndex } from '../apps/homebrew.ts';
import type { ScanContext } from '../rules/types.ts';
import { fakeSystem } from '../testing/fake-system.ts';
import type { FakeSystemOptions } from '../testing/fake-system.ts';
import { makeTempDir, writeTree } from '../testing/fixture.ts';
import { removeApp } from './apps.ts';
import { APP_REMOVAL_RULE_ID, listRuns, realIo } from './journal.ts';
import { protectedPlaceProblem } from './protected-places.ts';
import { restoreItems, restorePreview } from './restore.ts';
import type { JournalIo } from './journal.ts';
import { purgeExpired } from './purge.ts';
import { exists, logEvents, logLines } from './test-fixture.ts';

interface Setup {
  home: string;
  appPath: string;
  ctx: (system?: FakeSystemOptions) => ScanContext;
  app: AppEntry;
  trash: (p: string) => Promise<void>;
}

async function setup(): Promise<Setup> {
  const home = await makeTempDir('mac-cleaner-home-');
  await writeTree(home, {
    'Applications/Editor.app/Contents/MacOS/Editor': 50_000,
    'Library/Application Support/com.example.editor/state.db': 400_000,
    'Library/Caches/com.example.editor/cache.bin': 100_000,
    // Matched by name only: never removed.
    'Library/Application Support/Editor/legacy.db': 200_000,
  });
  const appPath = path.join(home, 'Applications', 'Editor.app');
  const ctx = (system: FakeSystemOptions = {}): ScanContext => ({
    home,
    env: {},
    uid: process.getuid?.() ?? 0,
    system: fakeSystem({
      tool: (candidates) => {
        if (candidates[0] === '/usr/bin/plutil') {
          return { exitCode: 0, stdout: JSON.stringify({ CFBundleIdentifier: 'com.example.editor', CFBundleShortVersionString: '2.1' }) };
        }
        return candidates[0] === '/usr/bin/mdls' ? { exitCode: 0, stdout: '(null)\0(null)' } : null;
      },
      ...system,
    }),
    now: new Date('2026-11-27T12:00:00Z'),
  });
  const [app] = await scanApps(ctx(), { appFolders: [path.join(home, 'Applications')], caskroomRoots: [] });
  const trash = async (p: string): Promise<void> => {
    await mkdir(path.join(home, '.Trash'), { recursive: true });
    await rename(p, path.join(home, '.Trash', path.basename(p)));
  };
  return { home, appPath, ctx, app: app!, trash };
}

const ALL = ['~/Library/Application Support/com.example.editor', '~/Library/Caches/com.example.editor'];
const yes = { typed: 'delete', acknowledged: true };

describe('removeApp', () => {
  it('removes only apps in the scan context\'s app folders, as the inventory lists them', async () => {
    const s = await setup();
    const elsewhere = { ...s.ctx(), appFolders: [path.join(s.home, 'Other Applications')] };
    const request = { appId: s.app.id, parts: ALL, ...yes };
    const result = await removeApp({ ctx: elsewhere, apps: [s.app], trash: s.trash }, request);
    expect(result.aborted).toBe('Only apps in Applications can be removed');
    expect(await exists(s.appPath)).toBe(true);
  });

  it('moves the app to the Trash and its own data to quarantine, never name-only matches', async () => {
    const s = await setup();
    const result = await removeApp(
      { ctx: s.ctx(), apps: [s.app], trash: s.trash },
      { appId: s.app.id, parts: [...ALL, '~/Library/Application Support/Editor'], ...yes },
    );
    expect(result.aborted).toBeUndefined();
    expect(result.app).toBe('trashed');
    expect(await exists(s.appPath)).toBe(false);
    expect(await exists(path.join(s.home, '.Trash', 'Editor.app'))).toBe(true);
    expect(result.parts.filter((p) => p.status === 'moved')).toHaveLength(2);
    // A skipped folder reads like the others: the app's name and the folder's label, with its size.
    expect(result.parts.find((p) => p.status === 'skipped')).toMatchObject({
      title: 'Editor: App data (by name)',
      reason: expect.stringMatching(/clearly belong/) as unknown,
      bytes: s.app.parts.find((p) => p.match === 'name')!.bytes,
    });
    expect(await exists(path.join(s.home, 'Library/Application Support/Editor/legacy.db'))).toBe(true);
    // App data is a Needs review item: never purged automatically.
    const { manifests } = await listRuns(s.home);
    expect(manifests[0]!.items.map((i) => i.list)).toEqual(['review', 'review']);
    expect((await purgeExpired(s.home, manifests, new Date('2030-01-01'))).purged).toEqual([]);
  });

  it('removes nothing when the action log cannot be written', async () => {
    const s = await setup();
    const fullDisk: JournalIo = { ...realIo, appendLine: () => Promise.reject(new Error('ENOSPC: no space left on device')) };
    const env = { ctx: s.ctx(), apps: [s.app], trash: s.trash, io: fullDisk };
    const result = await removeApp(env, { appId: s.app.id, parts: ALL, ...yes });
    expect(result.app).toBe('kept');
    expect(result.aborted).toMatch(/action log/);
    expect(await exists(s.appPath)).toBe(true);
  });

  it('needs the typed word and the ticked warning', async () => {
    const s = await setup();
    for (const confirmation of [{ typed: 'Delete', acknowledged: true }, { typed: 'delete', acknowledged: false }]) {
      const env = { ctx: s.ctx(), apps: [s.app], trash: s.trash };
      const result = await removeApp(env, { appId: s.app.id, parts: ALL, ...confirmation });
      expect(result.app).toBe('kept');
    }
    expect(await exists(s.appPath)).toBe(true);
  });

  it('keeps a running app, or one whose running state is unknown', async () => {
    const s = await setup();
    for (const [bundleIds, reason] of [
      [['com.example.editor'], 'Editor is running; quit it first'],
      [null, 'Could not check whether Editor is running, so nothing was removed'],
    ] as const) {
      const ctx = s.ctx({ bundleIds: bundleIds === null ? null : [...bundleIds] });
      const env = { ctx, apps: [s.app], trash: s.trash };
      const result = await removeApp(env, { appId: s.app.id, parts: ALL, ...yes });
      expect(result).toMatchObject({ app: 'kept', aborted: reason });
    }
    expect(await exists(s.appPath)).toBe(true);
  });

  it('keeps an app without a valid bundle ID: running apps are known only by it (FR-011)', async () => {
    const s = await setup();
    const tool = (candidates: readonly string[]): { exitCode: number; stdout: string } | null => {
      if (candidates[0] === '/usr/bin/plutil') {
        return { exitCode: 0, stdout: JSON.stringify({ CFBundleShortVersionString: '2.1' }) };
      }
      return candidates[0] === '/usr/bin/mdls' ? { exitCode: 0, stdout: '(null)\0(null)' } : null;
    };
    const [app] = await scanApps(s.ctx({ tool }), { appFolders: [path.join(s.home, 'Applications')], caskroomRoots: [] });
    expect(app!.running).toBeNull();
    const env = { ctx: s.ctx({ tool }), apps: [app!], trash: s.trash };
    const result = await removeApp(env, { appId: app!.id, parts: [], ...yes });
    expect(result).toMatchObject({ app: 'kept', aborted: 'Could not check whether Editor is running, so nothing was removed' });
    expect(await exists(s.appPath)).toBe(true);
  });

  it('keeps everything when the app cannot be moved, and when files inside it are open', async () => {
    const s = await setup();
    const failing = (): Promise<void> => Promise.reject(new Error('Permission denied'));
    const failingEnv = { ctx: s.ctx(), apps: [s.app], trash: failing };
    const refused = await removeApp(failingEnv, { appId: s.app.id, parts: ALL, ...yes });
    expect(refused).toEqual(expect.objectContaining({ app: 'kept', needsFinder: true }));
    const open = await removeApp(
      { ctx: s.ctx({ openFiles: [path.join(s.appPath, 'Contents/MacOS/Editor')] }), apps: [s.app], trash: s.trash },
      { appId: s.app.id, parts: ALL, ...yes },
    );
    expect(open.aborted).toMatch(/files open/);
    expect(await exists(s.appPath)).toBe(true);
    expect(await exists(path.join(s.home, 'Library/Caches/com.example.editor'))).toBe(true);
  });

  it('keeps the app and its data when Finder reported the move but the Trash does not hold the bundle (checked-moves FR-009)', async () => {
    const s = await setup();
    await mkdir(path.join(s.home, '.Trash'));
    const elsewhere = async (p: string): Promise<void> => {
      await rename(p, path.join(s.home, 'Editor-elsewhere.app'));
    };
    const result = await removeApp(
      { ctx: s.ctx(), apps: [s.app], trash: elsewhere },
      { appId: s.app.id, parts: ALL, ...yes },
    );
    const otherTrashed = expect.stringMatching(/^Finder reported it moved, but something else may/) as unknown;
    expect(result).toMatchObject({ app: 'kept', needsFinder: true, aborted: otherTrashed });
    expect(await exists(path.join(s.home, 'Library/Caches/com.example.editor/cache.bin'))).toBe(true);
  });

  it('never calls Finder when the folder above the app became a link right before its move', async () => {
    const s = await setup();
    let called = false;
    const ctx = s.ctx();
    const swapping: ScanContext = {
      ...ctx,
      system: {
        ...ctx.system,
        openFiles: async () => {
          renameSync(path.join(s.home, 'Applications'), path.join(s.home, 'Applications-real'));
          await symlink(path.join(s.home, 'Applications-real'), path.join(s.home, 'Applications'));
          return [];
        },
      },
    };
    const trash = (): Promise<void> => {
      called = true;
      return Promise.resolve();
    };
    const result = await removeApp({ ctx: swapping, apps: [s.app], trash }, { appId: s.app.id, parts: ALL, ...yes });
    expect(called).toBe(false);
    expect(result).toMatchObject({ app: 'kept', aborted: expect.stringMatching(/A folder on the way is now a link/) as unknown });
    expect(await exists(path.join(s.home, 'Applications-real/Editor.app'))).toBe(true);
  });

  it('counts the app as trashed when Finder reports an error but the bundle left its place', async () => {
    const s = await setup();
    // Finder finishes the move, then reports an error (an AppleEvent timeout on a large bundle).
    const lateError = async (p: string): Promise<void> => {
      await s.trash(p);
      throw new Error('AppleEvent timed out. (-1712)');
    };
    const env = { ctx: s.ctx(), apps: [s.app], trash: lateError };
    const result = await removeApp(env, { appId: s.app.id, parts: ALL, ...yes });
    expect(result).toMatchObject({ app: 'trashed' });
    expect(result.aborted).toBeUndefined();
    expect(result.needsFinder).toBeUndefined();
    expect(result.parts.filter((p) => p.status === 'moved')).toHaveLength(2);
    expect(await logEvents(s.home)).toEqual(['request', 'trash', 'request', 'quarantine', 'quarantine']);

    // Another bundle standing at the app's place (an updater replaced it) is not "gone": the
    // app counts as kept and its data folders stay where they are.
    const t = await setup();
    const replaced = async (p: string): Promise<void> => {
      await t.trash(p);
      await writeTree(p, { 'Contents/MacOS/Other': 10 });
      throw new Error('AppleEvent timed out. (-1712)');
    };
    const otherEnv = { ctx: t.ctx(), apps: [t.app], trash: replaced };
    const other = await removeApp(otherEnv, { appId: t.app.id, parts: ALL, ...yes });
    expect(other).toMatchObject({ app: 'kept', needsFinder: true, runId: null, parts: [], aborted: 'Something else now stands at the app\'s place; its data was not touched' });
    expect(await logEvents(t.home)).toEqual(['request', 'error']);
    expect(await exists(path.join(t.home, 'Library/Caches/com.example.editor/cache.bin'))).toBe(true);
    expect(await exists(path.join(t.home, 'Library/Application Support/com.example.editor/state.db'))).toBe(true);

    // The same bundle still in its place after the error: it stayed, and nothing else moved.
    const u = await setup();
    const refused = await removeApp(
      { ctx: u.ctx(), apps: [u.app], trash: () => Promise.reject(new Error('AppleEvent timed out. (-1712)')) },
      { appId: u.app.id, parts: ALL, ...yes },
    );
    expect(refused).toMatchObject({ app: 'kept', needsFinder: true, aborted: expect.stringMatching(/could not be moved to the Trash \(AppleEvent timed out/) as unknown });
    expect(await logEvents(u.home)).toEqual(['request', 'error']);
    expect(await exists(path.join(u.home, 'Library/Caches/com.example.editor'))).toBe(true);
  });

  it('keeps the data when another bundle stands at the app\'s place after a Trash move without an error, or the place cannot be read', async () => {
    // Finder moved the bundle and returned, but an updater put a new bundle at the same place.
    const s = await setup();
    const swapped = async (p: string): Promise<void> => {
      await s.trash(p);
      await writeTree(p, { 'Contents/MacOS/Editor': 10 });
    };
    const result = await removeApp(
      { ctx: s.ctx(), apps: [s.app], trash: swapped },
      { appId: s.app.id, parts: ALL, ...yes },
    );
    expect(result).toMatchObject({ app: 'kept', runId: null, parts: [], aborted: expect.stringMatching(/Something else now stands/) as unknown });
    expect(await logEvents(s.home)).toEqual(['request', 'error']);
    expect(await exists(path.join(s.home, 'Library/Caches/com.example.editor/cache.bin'))).toBe(true);
    expect(await exists(path.join(s.home, 'Library/Application Support/com.example.editor/state.db'))).toBe(true);

    // Finder reports an error and the app's folder can no longer be searched: lstat fails with
    // EACCES, not ENOENT, so nothing says the app left and the data stays.
    const t = await setup();
    const folder = path.dirname(t.appPath);
    const unreadable = async (p: string): Promise<void> => {
      await t.trash(p);
      await chmod(folder, 0o000);
      throw new Error('AppleEvent timed out. (-1712)');
    };
    try {
      const locked = await removeApp(
        { ctx: t.ctx(), apps: [t.app], trash: unreadable },
        { appId: t.app.id, parts: ALL, ...yes },
      );
      expect(locked).toMatchObject({ app: 'kept', needsFinder: true, aborted: expect.stringMatching(/^Could not check the app's place \(EACCES/) as unknown });
    } finally {
      await chmod(folder, 0o755);
    }
    expect(await logEvents(t.home)).toEqual(['request', 'error']);
    expect(await exists(path.join(t.home, 'Library/Caches/com.example.editor/cache.bin'))).toBe(true);
  });

  it('skips a data folder that changed since the scan, and refuses protected or unknown apps', async () => {
    const s = await setup();
    const protectedResult = await removeApp(
      { ctx: s.ctx(), apps: [s.app], trash: s.trash, protectedBundleIds: ['com.example.editor'] },
      { appId: s.app.id, parts: ALL, ...yes },
    );
    expect(protectedResult.aborted).toMatch(/itself/);
    const unknown = await removeApp({ ctx: s.ctx(), apps: [s.app], trash: s.trash }, { appId: 'app:nope', parts: [], ...yes });
    expect(unknown.app).toBe('kept');

    await writeFile(path.join(s.home, 'Library/Caches/com.example.editor/new.bin'), 'x'.repeat(5000));
    const env = { ctx: s.ctx(), apps: [s.app], trash: s.trash };
    const result = await removeApp(env, { appId: s.app.id, parts: ALL, ...yes });
    expect(result.app).toBe('trashed');
    expect(result.parts.find((p) => p.title.includes('Cache'))?.reason).toMatch(/changed since the scan/);
    expect(await exists(path.join(s.home, 'Library/Caches/com.example.editor/new.bin'))).toBe(true);
  });

  it('runs brew uninstall only for the cask that links to exactly this app', async () => {
    const s = await setup();
    const caskroom = await makeTempDir('mac-cleaner-caskroom-');
    await mkdir(path.join(caskroom, 'editor', '2.1'), { recursive: true });
    await mkdir(path.join(caskroom, 'other-editor', '1.0'), { recursive: true });
    await symlink('/Applications/Editor.app', path.join(caskroom, 'other-editor', '1.0', 'Editor.app'));
    expect((await caskIndex([caskroom])).owners.get(s.appPath)).toBeUndefined();

    // A token that only looks right (links elsewhere): no brew, the Trash route instead.
    const brewCalls: string[][] = [];
    const tool = (candidates: readonly string[], args: readonly string[]) => {
      if (candidates[0]?.endsWith('/brew') === true) {
        brewCalls.push([...args]);
        return { exitCode: 1, stdout: '' };
      }
      if (candidates[0] === '/usr/bin/plutil') {
        return { exitCode: 0, stdout: JSON.stringify({ CFBundleIdentifier: 'com.example.editor', CFBundleShortVersionString: '2.1' }) };
      }
      return candidates[0] === '/usr/bin/mdls' ? { exitCode: 0, stdout: '(null)\0(null)' } : null;
    };
    const viaTrash = await removeApp(
      { ctx: s.ctx({ tool }), apps: [s.app], trash: s.trash, caskroomRoots: [caskroom] },
      { appId: s.app.id, parts: [], ...yes },
    );
    expect(viaTrash.app).toBe('trashed');
    expect(brewCalls).toEqual([]);

    // The cask that links here: brew uninstalls it.
    const t = await setup();
    await symlink(t.appPath, path.join(caskroom, 'editor', '2.1', 'Editor.app'));
    const brew = (candidates: readonly string[], args: readonly string[]) => {
      if (candidates[0]?.endsWith('/brew') !== true) {
        return tool(candidates, args);
      }
      brewCalls.push([...args]);
      renameSync(t.appPath, `${t.appPath}.gone`);
      return { exitCode: 0, stdout: '' };
    };
    // The inventory saw the cask (the dialog said "Homebrew uninstalls it"), and so does removal.
    const options = { appFolders: [path.dirname(t.appPath)], caskroomRoots: [caskroom] };
    const [linked] = await scanApps(t.ctx({ tool }), options);
    expect(linked!.homebrewCask).toBe('editor');
    const viaBrew = await removeApp(
      { ctx: t.ctx({ tool: brew }), apps: [linked!], trash: t.trash, caskroomRoots: [caskroom] },
      { appId: t.app.id, parts: ALL, ...yes },
    );
    expect(brewCalls).toEqual([['uninstall', '--cask', 'editor']]);
    expect(viaBrew.app).toBe('uninstalled');
    expect(viaBrew.parts.filter((p) => p.status === 'moved')).toHaveLength(2);
  });

  it('refuses a cask that installed other apps too, since brew uninstall would remove them with it', async () => {
    const s = await setup();
    const caskroom = await makeTempDir('mac-cleaner-caskroom-');
    await mkdir(path.join(caskroom, 'editor-suite', '2.1'), { recursive: true });
    await symlink(s.appPath, path.join(caskroom, 'editor-suite', '2.1', 'Editor.app'));
    const viewer = path.join(s.home, 'Applications', 'Viewer.app');
    await writeTree(viewer, { 'Contents/MacOS/Viewer': 10 });
    await symlink(viewer, path.join(caskroom, 'editor-suite', '2.1', 'Viewer.app'));
    // A link left in an older version folder to a bundle that is gone names nothing.
    await mkdir(path.join(caskroom, 'editor-suite', '2.0'), { recursive: true });
    await symlink(path.join(s.home, 'Applications', 'Old Viewer.app'), path.join(caskroom, 'editor-suite', '2.0', 'Old Viewer.app'));
    const brewCalls: string[][] = [];
    const tool = (candidates: readonly string[], args: readonly string[]) => {
      if (candidates[0]?.endsWith('/brew') === true) {
        brewCalls.push([...args]);
        return { exitCode: 0, stdout: '' };
      }
      if (candidates[0] === '/usr/bin/plutil') {
        return { exitCode: 0, stdout: JSON.stringify({ CFBundleIdentifier: 'com.example.editor', CFBundleShortVersionString: '2.1' }) };
      }
      return { exitCode: 0, stdout: '(null)\0(null)' };
    };
    const apps = await scanApps(s.ctx({ tool }), { appFolders: [path.dirname(s.appPath)], caskroomRoots: [caskroom] });
    const app = apps.find((a) => a.name === 'Editor')!;
    expect(app.homebrewCask).toBe('editor-suite');
    const env = { ctx: s.ctx({ tool }), apps: [app], trash: s.trash, caskroomRoots: [caskroom] };
    const result = await removeApp(env, { appId: app.id, parts: ALL, ...yes });
    expect(result).toMatchObject({ app: 'kept', aborted: expect.stringMatching(/also remove Viewer with the cask editor-suite/) as unknown });
    expect(result.aborted).not.toContain('Old Viewer');
    expect(brewCalls).toEqual([]);
    expect(await exists(s.appPath)).toBe(true);
    expect(await exists(path.join(s.home, 'Library/Caches/com.example.editor'))).toBe(true);

    // Once the other app is gone, only stale links are left: Homebrew runs for this app.
    renameSync(viewer, path.join(s.home, 'Viewer elsewhere'));
    await removeApp(env, { appId: app.id, parts: ALL, ...yes });
    expect(brewCalls).toEqual([['uninstall', '--cask', 'editor-suite']]);
  });

  it('refuses a cask whose other app another cask links to as well', async () => {
    // Shared.app is linked from two casks; the app's own cask is either of them, so the order the
    // Caskroom is read in (which cask "owns" Shared.app) never decides.
    for (const own of ['aaa-editor', 'zzz-editor']) {
      const s = await setup();
      const caskroom = await makeTempDir('mac-cleaner-caskroom-');
      const shared = path.join(s.home, 'Applications', 'Shared.app');
      await writeTree(shared, { 'Contents/MacOS/Shared': 10 });
      for (const token of ['aaa-editor', 'zzz-editor']) {
        await mkdir(path.join(caskroom, token, '1.0'), { recursive: true });
        await symlink(shared, path.join(caskroom, token, '1.0', 'Shared.app'));
      }
      await symlink(s.appPath, path.join(caskroom, own, '1.0', 'Editor.app'));
      const brewCalls: string[][] = [];
      const tool = (candidates: readonly string[], args: readonly string[]) => {
        if (candidates[0]?.endsWith('/brew') === true) {
          brewCalls.push([...args]);
          return { exitCode: 0, stdout: '' };
        }
        if (candidates[0] === '/usr/bin/plutil') {
          return { exitCode: 0, stdout: JSON.stringify({ CFBundleIdentifier: 'com.example.editor', CFBundleShortVersionString: '2.1' }) };
        }
        return { exitCode: 0, stdout: '(null)\0(null)' };
      };
      const options = { appFolders: [path.dirname(s.appPath)], caskroomRoots: [caskroom] };
      const app = (await scanApps(s.ctx({ tool }), options)).find((a) => a.name === 'Editor')!;
      expect(app.homebrewCask).toBe(own);
      const env = { ctx: s.ctx({ tool }), apps: [app], trash: s.trash, caskroomRoots: [caskroom] };
      const result = await removeApp(env, { appId: app.id, parts: [], ...yes });
      expect(result.app, own).toBe('kept');
      expect(result.aborted).toContain(`also remove Shared with the cask ${own}`);
      expect(brewCalls).toEqual([]);
      expect(await exists(s.appPath)).toBe(true);
    }
  });

  it('removes nothing when the app gained or lost its Homebrew cask since the scan', async () => {
    const s = await setup();
    const caskroom = await makeTempDir('mac-cleaner-caskroom-');
    await mkdir(path.join(caskroom, 'editor', '2.1'), { recursive: true });
    await symlink(s.appPath, path.join(caskroom, 'editor', '2.1', 'Editor.app'));
    const brewCalls: string[][] = [];
    const tool = (candidates: readonly string[], args: readonly string[]) => {
      if (candidates[0]?.endsWith('/brew') === true) {
        brewCalls.push([...args]);
        return { exitCode: 0, stdout: '' };
      }
      if (candidates[0] === '/usr/bin/plutil') {
        return { exitCode: 0, stdout: JSON.stringify({ CFBundleIdentifier: 'com.example.editor', CFBundleShortVersionString: '2.1' }) };
      }
      return candidates[0] === '/usr/bin/mdls' ? { exitCode: 0, stdout: '(null)\0(null)' } : null;
    };
    // Scanned without the cask, so the dialog promised the Trash: Homebrew must not run instead.
    const result = await removeApp(
      { ctx: s.ctx({ tool }), apps: [s.app], trash: s.trash, caskroomRoots: [caskroom] },
      { appId: s.app.id, parts: ALL, ...yes },
    );
    expect(result).toMatchObject({ app: 'kept', aborted: expect.stringMatching(/changed since the scan/) as unknown });
    expect(brewCalls).toEqual([]);
    expect(await exists(s.appPath)).toBe(true);
  });

  it('moves an App Store app to the Trash even when a cask links to it, as the dialog says', async () => {
    const s = await setup();
    await writeTree(s.appPath, { 'Contents/_MASReceipt/receipt': 'x' });
    const caskroom = await makeTempDir('mac-cleaner-caskroom-');
    await mkdir(path.join(caskroom, 'editor', '2.1'), { recursive: true });
    await symlink(s.appPath, path.join(caskroom, 'editor', '2.1', 'Editor.app'));
    const brewCalls: string[][] = [];
    const tool = (candidates: readonly string[], args: readonly string[]) => {
      if (candidates[0]?.endsWith('/brew') === true) {
        brewCalls.push([...args]);
        return { exitCode: 0, stdout: '' };
      }
      if (candidates[0] === '/usr/bin/plutil') {
        return { exitCode: 0, stdout: JSON.stringify({ CFBundleIdentifier: 'com.example.editor', CFBundleShortVersionString: '2.1' }) };
      }
      return { exitCode: 0, stdout: '(null)\0(null)' };
    };
    const [app] = await scanApps(s.ctx({ tool }), { appFolders: [path.dirname(s.appPath)], caskroomRoots: [caskroom] });
    expect([app!.origin, app!.homebrewCask]).toEqual(['app-store', 'editor']);
    const result = await removeApp(
      { ctx: s.ctx({ tool }), apps: [app!], trash: s.trash, caskroomRoots: [caskroom] },
      { appId: app!.id, parts: [], ...yes },
    );
    expect(result.app).toBe('trashed');
    expect(brewCalls).toEqual([]);
  });

  it('logs a refusal before the request as one abort line, with the app only when the scan knows it', async () => {
    const s = await setup();
    const env = { ctx: s.ctx({ bundleIds: ['com.example.editor'] }), apps: [s.app], trash: s.trash };
    await removeApp(env, { appId: s.app.id, parts: ALL, ...yes });
    await removeApp(env, { appId: 'app:/Users/someone/Unknown.app', parts: [], ...yes });
    expect(await logLines(s.home)).toEqual([
      expect.objectContaining({ event: 'abort', findingId: s.app.id, path: '~/Applications/Editor.app', reason: 'Editor is running; quit it first' }),
      { at: expect.any(String) as unknown, event: 'abort', reason: 'Not in the latest scan' },
    ]);
    expect(await exists(s.appPath)).toBe(true);
  });

  it('logs an abort line when the app went but its data could not follow', async () => {
    const s = await setup();
    // No quarantine journal can be written: the app still goes to the Trash, its data stays.
    const noJournal: JournalIo = { ...realIo, writeFileAtomic: () => Promise.reject(new Error('ENOSPC: no space left on device')) };
    const env = { ctx: s.ctx(), apps: [s.app], trash: s.trash, io: noJournal };
    const result = await removeApp(env, { appId: s.app.id, parts: ALL, ...yes });
    expect(result.app).toBe('trashed');
    expect(result.aborted).toMatch(/^The app was removed, but its data was not/);
    const lines = await logLines(s.home);
    // Each data folder that stayed has its skip line, as when removing findings.
    expect(lines.map((l) => l['event'])).toEqual(['request', 'trash', 'skip', 'skip', 'abort']);
    expect(lines.at(-1)).toMatchObject({ findingId: s.app.id, reason: result.aborted });
    expect(await exists(path.join(s.home, 'Library/Caches/com.example.editor'))).toBe(true);
  });

  it('logs every data folder that stayed as a skip line, after the app\'s own lines', async () => {
    const s = await setup();
    await writeFile(path.join(s.home, 'Library/Caches/com.example.editor/new.bin'), 'x'.repeat(5000));
    const env = { ctx: s.ctx(), apps: [s.app], trash: s.trash };
    // A folder the scan does not list: skipped, and its ID stays out of the log.
    const result = await removeApp(env, { appId: s.app.id, parts: [...ALL, '~/Elsewhere'], ...yes });
    expect(result.app).toBe('trashed');
    const lines = await logLines(s.home);
    expect(lines.map((l) => l['event'])).toEqual(['request', 'trash', 'request', 'quarantine', 'skip', 'skip']);
    expect(lines.filter((l) => l['event'] === 'skip')).toEqual(expect.arrayContaining([
      expect.objectContaining({ findingId: expect.stringContaining('Caches/com.example.editor') as unknown, reason: expect.stringMatching(/changed since the scan/) as unknown }),
      { at: expect.any(String) as unknown, event: 'skip', reason: 'Only folders that clearly belong to the app are removed' },
    ]));
  });

  it('skips a data folder that changed right before its move, with one skip line and no error line', async () => {
    const s = await setup();
    const caches = path.join(s.home, 'Library/Caches/com.example.editor');
    // The app goes to the Trash before its data folders move: the folder is replaced in that instant.
    const trash = async (p: string): Promise<void> => {
      await s.trash(p);
      await rename(caches, `${caches}-old`);
      await writeTree(caches, { 'rebuilt.bin': 'made in the meantime' });
    };
    const result = await removeApp({ ctx: s.ctx(), apps: [s.app], trash }, { appId: s.app.id, parts: ALL, ...yes });
    expect(result.app).toBe('trashed');
    expect(result.parts.map((p) => p.status).sort()).toEqual(['moved', 'skipped']);
    expect(result.parts.find((p) => p.status === 'skipped')!.reason).toBe('It changed since the scan; scan again');
    expect(await exists(path.join(caches, 'rebuilt.bin'))).toBe(true);
    const events = (await logLines(s.home)).map((l) => l['event']);
    expect(events).toEqual(['request', 'trash', 'request', 'quarantine', 'skip']);
  });

  it('logs an error after the request when Homebrew fails, is missing, or the app stays in its place', async () => {
    const plist = { exitCode: 0, stdout: JSON.stringify({ CFBundleIdentifier: 'com.example.editor', CFBundleShortVersionString: '2.1' }) };
    const withBrew = (brew: { exitCode: number; stdout: string } | null) => (candidates: readonly string[]) => {
      if (candidates[0]?.endsWith('/brew') === true) {
        return brew;
      }
      return candidates[0] === '/usr/bin/plutil' ? plist : { exitCode: 0, stdout: '(null)\0(null)' };
    };
    const linkedSetup = async (): Promise<{ s: Setup; caskroom: string; app: AppEntry }> => {
      const s = await setup();
      const caskroom = await makeTempDir('mac-cleaner-caskroom-');
      await mkdir(path.join(caskroom, 'editor', '2.1'), { recursive: true });
      await symlink(s.appPath, path.join(caskroom, 'editor', '2.1', 'Editor.app'));
      const [app] = await scanApps(s.ctx(), { appFolders: [path.dirname(s.appPath)], caskroomRoots: [caskroom] });
      return { s, caskroom, app: app! };
    };

    const failing = await linkedSetup();
    const brewFails = failing.s.ctx({ tool: withBrew({ exitCode: 1, stdout: '' }) });
    const failed = await removeApp(
      { ctx: brewFails, apps: [failing.app], trash: failing.s.trash, caskroomRoots: [failing.caskroom] },
      { appId: failing.app.id, parts: ALL, ...yes },
    );
    expect(failed).toMatchObject({ app: 'kept', aborted: expect.stringMatching(/could not finish uninstalling/) as unknown });
    expect(await logEvents(failing.s.home)).toEqual(['request', 'error']);

    const missing = await linkedSetup();
    const noBrew = missing.s.ctx({ tool: withBrew(null) });
    const notFound = await removeApp(
      { ctx: noBrew, apps: [missing.app], trash: missing.s.trash, caskroomRoots: [missing.caskroom] },
      { appId: missing.app.id, parts: ALL, ...yes },
    );
    expect(notFound.aborted).toMatch(/Homebrew was not found/);
    expect(notFound.aborted).not.toMatch(/may have removed/);
    expect(await logEvents(missing.s.home)).toEqual(['request', 'error']);
    expect(await exists(missing.s.appPath)).toBe(true);

    // An unexpected error from the tool runner speaks of Homebrew, never of the Trash or Finder.
    const throws = await linkedSetup();
    const brewThrows = (candidates: readonly string[]): { exitCode: number; stdout: string } => {
      if (candidates[0]?.endsWith('/brew') === true) {
        throw new Error('spawn failed');
      }
      return candidates[0] === '/usr/bin/plutil' ? plist : { exitCode: 0, stdout: '(null)\0(null)' };
    };
    const thrown = await removeApp(
      {
        ctx: throws.s.ctx({ tool: brewThrows }),
        apps: [throws.app],
        trash: throws.s.trash,
        caskroomRoots: [throws.caskroom],
      },
      { appId: throws.app.id, parts: ALL, ...yes },
    );
    expect(thrown).toMatchObject({ app: 'kept', aborted: expect.stringMatching(/Homebrew could not be started \(spawn failed\)/) as unknown });
    expect(thrown.needsFinder).toBeUndefined();
    expect(await logEvents(throws.s.home)).toEqual(['request', 'error']);
    expect(await exists(throws.s.appPath)).toBe(true);

    const stays = await setup();
    const stayed = await removeApp(
      { ctx: stays.ctx(), apps: [stays.app], trash: () => Promise.resolve() },
      { appId: stays.app.id, parts: ALL, ...yes },
    );
    expect(stayed).toMatchObject({ app: 'kept', aborted: expect.stringMatching(/still in its place/) as unknown });
    expect(await logEvents(stays.home)).toEqual(['request', 'error']);
    expect((await listRuns(stays.home)).manifests).toEqual([]);
  });

  it('keeps the data when another copy of the app uses it', async () => {
    const s = await setup();
    const other = await removeApp(
      { ctx: s.ctx({ apps: { 'com.example.editor': [s.appPath, '/Volumes/Backup/Editor.app'] } }), apps: [s.app], trash: s.trash },
      { appId: s.app.id, parts: ALL, ...yes },
    );
    expect(other.app).toBe('trashed');
    expect(other.parts).toHaveLength(2);
    expect(other.parts.every((p) => p.status === 'skipped' && p.reason?.includes('Another copy') === true)).toBe(true);
    expect(await exists(path.join(s.home, 'Library/Caches/com.example.editor'))).toBe(true);

    // A listed app whose ID differs only in case reaches the same folders on a case-insensitive volume.
    const c = await setup();
    const variant: AppEntry = { ...c.app, id: 'app:~/Other/Editor.app', path: path.join(c.home, 'Other', 'Editor.app'), bundleId: 'com.Example.Editor' };
    const cased = await removeApp(
      { ctx: c.ctx(), apps: [c.app, variant], trash: c.trash },
      { appId: c.app.id, parts: ALL, ...yes },
    );
    expect(cased.parts.every((p) => p.status === 'skipped' && p.reason?.includes('Another copy') === true)).toBe(true);
    expect(await exists(path.join(c.home, 'Library/Caches/com.example.editor'))).toBe(true);

    const t = await setup();
    const spotlightDown = await removeApp(
      { ctx: t.ctx({ apps: null }), apps: [t.app], trash: t.trash },
      { appId: t.app.id, parts: ALL, ...yes },
    );
    expect(spotlightDown.parts.every((p) => p.status === 'skipped')).toBe(true);
  });

  it('never takes a JetBrains folder another build uses, even one Spotlight does not know', async () => {
    const home = await makeTempDir('mac-cleaner-home-');
    const ide = (where: string, build: string): Record<string, string | number> => ({
      [`${where}/Contents/MacOS/idea`]: 1000,
      [`${where}/Contents/Resources/product-info.json`]: JSON.stringify({ dataDirectoryName: 'IntelliJIdea2025.1', buildNumber: build }),
    });
    await writeTree(home, {
      ...ide('Applications/IntelliJ IDEA.app', '251.2'),
      'Library/Application Support/JetBrains/IntelliJIdea2025.1/options/ide.xml': 4000,
      'Library/Caches/JetBrains/IntelliJIdea2025.1/index.bin': 8000,
    });
    const main = path.join(home, 'Applications', 'IntelliJ IDEA.app');
    const ctx = (): ScanContext => ({
      home,
      env: {},
      uid: process.getuid?.() ?? 0,
      appFolders: [path.join(home, 'Applications')],
      // Spotlight knows only the installed IDE, never the Toolbox's rollback copy.
      system: fakeSystem({
        apps: { 'com.jetbrains.intellij': [main] },
        tool: (candidates) => {
          if (candidates[0] === '/usr/bin/plutil') {
            return { exitCode: 0, stdout: JSON.stringify({ CFBundleIdentifier: 'com.jetbrains.intellij', CFBundleShortVersionString: '2025.1' }) };
          }
          if (candidates[0] === '/usr/bin/mdfind') {
            return { exitCode: 0, stdout: main };
          }
          return candidates[0] === '/usr/bin/mdls' ? { exitCode: 0, stdout: '(null)\0(null)' } : null;
        },
      }),
      now: new Date('2026-12-04T12:00:00Z'),
    });
    const settings = '~/Library/Application Support/JetBrains/IntelliJIdea2025.1';
    const caches = '~/Library/Caches/JetBrains/IntelliJIdea2025.1';
    let trashed = 0;
    const trash = async (p: string): Promise<void> => {
      await mkdir(path.join(home, '.Trash'), { recursive: true });
      trashed += 1;
      await rename(p, path.join(home, '.Trash', `${String(trashed)} ${path.basename(p)}`));
    };

    // Alone at the scan; a rollback copy appears in the Toolbox's cache folder before removal.
    const [alone] = await scanApps(ctx(), { appFolders: [path.join(home, 'Applications')], caskroomRoots: [] });
    expect(alone!.parts.find((p) => p.displayPath === settings)!.strong).toBe(true);
    await writeTree(home, ide('Library/Caches/JetBrains/Toolbox/rollback/IntelliJ IDEA.app', '251.1'));
    const result = await removeApp(
      { ctx: ctx(), apps: [alone!], trash },
      { appId: alone!.id, parts: [settings], ...yes },
    );
    const gone = expect.stringMatching(/no longer keeps it there/) as unknown;
    expect(result.parts).toEqual([expect.objectContaining({ status: 'skipped', reason: gone })]);
    expect(await exists(path.join(home, 'Library/Application Support/JetBrains/IntelliJIdea2025.1'))).toBe(true);

    // Shared already at the scan: shown as shared, and refused with the reason if asked anyway.
    await writeTree(home, ide('Applications/IntelliJ IDEA.app', '251.2'));
    const [shared] = await scanApps(ctx(), { appFolders: [path.join(home, 'Applications')], caskroomRoots: [] });
    const rollback = expect.stringMatching(/Toolbox\/rollback/) as unknown;
    expect(shared!.parts.find((p) => p.displayPath === caches)).toMatchObject({ strong: false, sharedWith: rollback });
    const refused = await removeApp(
      { ctx: ctx(), apps: [shared!], trash },
      { appId: shared!.id, parts: [caches], ...yes },
    );
    const usedByOther = expect.stringMatching(/Another JetBrains build uses it/) as unknown;
    expect(refused.parts[0]).toMatchObject({ status: 'skipped', reason: usedByOther });
    expect(await exists(path.join(home, 'Library/Caches/JetBrains/IntelliJIdea2025.1'))).toBe(true);
  });
});

describe('Remove app and places macOS protects (restore-protected-places)', () => {
  it('takes back every data folder it can remove, the sandbox container included', async () => {
    const s = await setup();
    const id = 'com.example.editor';
    await writeTree(s.home, {
      [`Library/Containers/${id}/Data/state.db`]: 10,
      [`Library/HTTPStorages/${id}/x`]: 10,
      [`Library/WebKit/${id}/x`]: 10,
      [`Library/Logs/${id}/x.log`]: 10,
      [`Library/Saved Application State/${id}.savedState/x`]: 10,
      [`Library/Application Scripts/${id}/x`]: 10,
    });
    const [app] = await scanApps(s.ctx(), { appFolders: [path.join(s.home, 'Applications')], caskroomRoots: [] });
    const strong = app!.parts.filter((p) => p.strong && p.match !== 'app');
    expect(strong.map((p) => p.displayPath)).toContain(`~/Library/Containers/${id}`);
    // Every place Remove app can take is one restore may put back.
    for (const part of strong) {
      const problem = protectedPlaceProblem(s.home, { originalPath: part.path, ruleId: APP_REMOVAL_RULE_ID }, []);
      expect(problem, part.displayPath).toBeNull();
    }
    const request = { appId: app!.id, parts: strong.map((p) => p.displayPath), ...yes };
    const result = await removeApp({ ctx: s.ctx(), apps: [app!], trash: s.trash }, request);
    expect(result.parts.filter((p) => p.status !== 'moved').map((p) => `${p.title}: ${p.reason ?? ''}`)).toEqual([]);
    const { asking } = await restorePreview(s.home, result.runId!);
    expect(asking.map((a) => a.path)).toEqual([`~/Library/Containers/${id}`]);
    const restored = await restoreItems(s.home, result.runId!, { confirmed: asking });
    expect(restored.skipped).toEqual([]);
    expect(await exists(path.join(s.home, `Library/Containers/${id}/Data/state.db`))).toBe(true);
  });
});
