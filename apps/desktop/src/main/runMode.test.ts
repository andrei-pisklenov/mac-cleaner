import { existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, statSync, symlinkSync } from 'node:fs';
import path from 'node:path';

import { makeTempDir } from '@mac-cleaner/core/testing';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  checkFixtureHome,
  electronDataFolder,
  electronDataRefusal,
  fixtureTempFolder,
  fixtureUnchanged,
  folderIdentity,
  newSessionFolderIn,
  resolveRunMode,
  ROOT_REFUSAL,
  rootRefusal,
  sessionDataFolder,
  settingsFolder,
} from './runMode.ts';
import type { FolderIdentity, RunModeInput } from './runMode.ts';
import { darwinUserTempFolder } from './userTempFolder.ts';

/** Made-up paths below stand for separate folders: each spelling gets an identity of its own. */
const known = new Map<string, FolderIdentity>();
function textIdentity(folder: string): FolderIdentity {
  let identity = known.get(folder);
  if (identity === undefined) {
    identity = { dev: 1, ino: known.size + 1 };
    known.set(folder, identity);
  }
  return identity;
}

describe('checkFixtureHome (smoke runs that may remove things)', () => {
  const tmp = '/private/var/folders/ab/T';

  it('accepts a folder inside the temporary folder', () => {
    expect(checkFixtureHome(`${tmp}/mac-cleaner-smoke-home-x`, tmp, '/Users/me', textIdentity)).toBe(`${tmp}/mac-cleaner-smoke-home-x`);
  });

  it.each([
    ['the temporary folder itself', tmp],
    ['the real home folder', '/Users/me'],
    ['a folder in the real home outside the temporary folder', '/Users/me/fixture'],
    ['a sibling of the temporary folder', '/private/var/folders/ab/Tx'],
  ])('refuses %s', (_name, fixture) => {
    expect(() => checkFixtureHome(fixture, tmp, '/Users/me', textIdentity)).toThrow();
  });

  it('refuses a fixture inside the real home, even when the temporary folder is there too', () => {
    // TMPDIR comes from the same environment as MAC_CLEANER_SMOKE_HOME, so it may point into the home.
    expect(() => checkFixtureHome('/Users/me/T/fixture', '/Users/me/T', '/Users/me', textIdentity)).toThrow();
  });

  it('refuses a fixture that is or holds the real home, even inside the temporary folder', () => {
    expect(() => checkFixtureHome(`${tmp}/home`, tmp, `${tmp}/home`, textIdentity)).toThrow();
    expect(() => checkFixtureHome(`${tmp}/a`, tmp, `${tmp}/a/home`, textIdentity)).toThrow();
  });
});

describe('checkFixtureHome on real folders: the same folder under another spelling (F5)', () => {
  // A fake "real home" in the temporary folder; nothing here touches the real home.
  let base = '';
  let realHome = '';
  beforeAll(async () => {
    base = await makeTempDir('mc-fixture-identity-');
    realHome = path.join(base, 'a', 'Home');
    mkdirSync(realHome, { recursive: true });
    mkdirSync(path.join(base, 'fixture'));
  });

  it('gives both spellings through /System/Volumes/Data and another case the same identity (the premise)', () => {
    expect(folderIdentity(`/System/Volumes/Data${realHome}`)).toEqual(folderIdentity(realHome));
    expect(folderIdentity(path.join(base, 'A', 'HOME'))).toEqual(folderIdentity(realHome));
  });

  it('refuses the real home spelled through /System/Volumes/Data, with a temporary folder that holds it', () => {
    expect(() => checkFixtureHome(`/System/Volumes/Data${realHome}`, `/System/Volumes/Data${base}`, realHome, folderIdentity))
      .toThrow('must not be spelled through /System/Volumes');
  });

  it.each([
    ['the real home in another case', () => path.join(base, 'A', 'HOME')],
    ['a folder inside the real home, in another case', () => {
      mkdirSync(path.join(realHome, 'inside'), { recursive: true });
      return path.join(base, 'A', 'HOME', 'inside');
    }],
    ['a folder above the real home, in another case', () => path.join(base, 'A')],
  ])('refuses %s by device and inode', (_name, fixture) => {
    expect(() => checkFixtureHome(fixture(), base, realHome, folderIdentity)).toThrow('another spelling of it');
  });

  it('refuses a fixture or real home whose identity cannot be read', () => {
    expect(() => checkFixtureHome(path.join(base, 'missing'), base, realHome, folderIdentity)).toThrow('could not be checked');
  });

  it('refuses a real home whose identity cannot be read', () => {
    expect(() => checkFixtureHome(path.join(base, 'fixture'), base, realHome, (folder) => (folder === realHome ? null : folderIdentity(folder))))
      .toThrow('could not be checked');
  });

  it('accepts a separate fixture in the temporary folder', () => {
    expect(checkFixtureHome(path.join(base, 'fixture'), base, realHome, folderIdentity)).toBe(path.join(base, 'fixture'));
  });

  it('refuses the reviewer\'s case through resolveRunMode: packaged smoke with the firmlink spelling', () => {
    expect(() => resolveRunMode({
      env: { MAC_CLEANER_SMOKE: '1' },
      isPackaged: true,
      realHome,
      fixture: {
        realPath: `/System/Volumes/Data${realHome}`,
        realTmp: `/System/Volumes/Data${path.dirname(realHome)}`,
        identityOf: folderIdentity,
      },
    })).toThrow();
  });
});

describe('resolveRunMode', () => {
  const tmp = '/private/var/folders/ab/T';
  const fixture = `${tmp}/mac-cleaner-smoke-home-x`;
  const input = (env: Record<string, string>, more: Partial<RunModeInput> = {}): RunModeInput => {
    const fixtureHome = env['MAC_CLEANER_SMOKE_HOME'];
    return {
      env,
      isPackaged: false,
      realHome: '/Users/me',
      fixture: fixtureHome === undefined
        ? undefined
        : { realPath: fixtureHome, realTmp: tmp, identityOf: textIdentity },
      ...more,
    };
  };

  it('needs no temporary folder for the app or a smoke run without a fixture home', () => {
    expect(resolveRunMode({ env: {}, isPackaged: true, realHome: '/Users/me', fixture: undefined }).kind).toBe('app');
    expect(resolveRunMode({ env: { MAC_CLEANER_SMOKE: '1' }, isPackaged: false, realHome: '/Users/me', fixture: undefined }).kind)
      .toBe('smoke-real-home');
  });

  it('is the app on the real home without a test switch, whatever else is set', () => {
    expect(resolveRunMode(input({}))).toEqual({ kind: 'app', home: '/Users/me', test: false, e2e: false, canWrite: true, isolated: false, homeTools: false, smoke: null });
    expect(resolveRunMode(input({ MAC_CLEANER_SMOKE_HOME: fixture })).kind).toBe('app');
    expect(resolveRunMode(input({ MAC_CLEANER_SMOKE: '0' }, { isPackaged: true })).kind).toBe('app');
  });

  it('runs a smoke or end-to-end test on a checked fixture home, isolated', () => {
    expect(resolveRunMode(input({ MAC_CLEANER_SMOKE: '1', MAC_CLEANER_SMOKE_HOME: fixture }, { isPackaged: true })).kind).toBe('fixture');
    expect(resolveRunMode(input({ MAC_CLEANER_SMOKE: '1', MAC_CLEANER_SMOKE_HOME: fixture })))
      .toEqual({
        kind: 'fixture',
        home: fixture,
        test: true,
        e2e: false,
        canWrite: true,
        isolated: true,
        homeTools: true,
        smoke: { expectFinding: undefined, screenshotDir: undefined },
        fixtureIdentity: textIdentity(fixture),
      });
    expect(resolveRunMode(input({ MAC_CLEANER_E2E: '1', MAC_CLEANER_SMOKE_HOME: fixture })))
      .toEqual({
        kind: 'fixture',
        home: fixture,
        test: true,
        e2e: true,
        canWrite: true,
        isolated: true,
        homeTools: true,
        smoke: null,
        fixtureIdentity: textIdentity(fixture),
      });
  });

  it('runs no tool from the fake home in the packaged app, which may hold Full Disk Access', () => {
    const packaged = resolveRunMode(input({ MAC_CLEANER_SMOKE: '1', MAC_CLEANER_SMOKE_HOME: fixture }, { isPackaged: true }));
    expect(packaged).toMatchObject({ kind: 'fixture', isolated: true, homeTools: false });
  });

  it('runs a smoke test from source on the real home without writing anything', () => {
    expect(resolveRunMode(input({ MAC_CLEANER_SMOKE: '1' })))
      .toEqual({
        kind: 'smoke-real-home',
        home: '/Users/me',
        test: true,
        e2e: false,
        canWrite: false,
        isolated: false,
        homeTools: false,
        smoke: { expectFinding: undefined, screenshotDir: undefined },
      });
  });

  it('reads the smoke run\'s expected finding and screenshot folder', () => {
    const env = { MAC_CLEANER_SMOKE: '1', MAC_CLEANER_SMOKE_HOME: fixture, MAC_CLEANER_SMOKE_EXPECT: '~/.npm/_cacache', MAC_CLEANER_SMOKE_SCREENSHOTS: '/tmp/shots' };
    expect(resolveRunMode(input(env)).smoke).toEqual({ expectFinding: '~/.npm/_cacache', screenshotDir: '/tmp/shots' });
    expect(resolveRunMode(input({ MAC_CLEANER_SMOKE: '1', MAC_CLEANER_SMOKE_SCREENSHOTS: '/Users/me/shots' })).smoke)
      .toEqual({ expectFinding: undefined, screenshotDir: '/Users/me/shots' });
    // End-to-end tests run no scripted checks, whatever is set.
    expect(resolveRunMode(input({ ...env, MAC_CLEANER_SMOKE: '0', MAC_CLEANER_E2E: '1' })).smoke).toBeNull();
  });

  it.each([
    ['an end-to-end test without a fixture home', input({ MAC_CLEANER_E2E: '1' })],
    ['an end-to-end test of the packaged app', input({ MAC_CLEANER_E2E: '1', MAC_CLEANER_SMOKE_HOME: fixture }, { isPackaged: true })],
    // Environment variables alone must not turn the packaged app, which may hold Full Disk Access,
    // into a hidden scan of the real home that prints its findings.
    ['a smoke test of the packaged app without a fixture home', input({ MAC_CLEANER_SMOKE: '1' }, { isPackaged: true })],
    ['a fixture home outside the temporary folder', input({ MAC_CLEANER_SMOKE: '1', MAC_CLEANER_SMOKE_HOME: '/Users/me/fixture' })],
    ['an expected finding without a fixture home', input({ MAC_CLEANER_SMOKE: '1', MAC_CLEANER_SMOKE_EXPECT: '~/.npm/_cacache' })],
    // Another program must not make the packaged app, which may hold Full Disk Access, write files where it chooses.
    ['screenshots from the packaged app', input(
      { MAC_CLEANER_SMOKE: '1', MAC_CLEANER_SMOKE_HOME: fixture, MAC_CLEANER_SMOKE_SCREENSHOTS: `${tmp}/shots` },
      { isPackaged: true },
    )],
    ['a relative screenshot folder', input({ MAC_CLEANER_SMOKE: '1', MAC_CLEANER_SMOKE_SCREENSHOTS: 'shots' })],
  ])('refuses %s', (_name, value) => {
    expect(() => resolveRunMode(value)).toThrow();
  });
});

describe('rootRefusal', () => {
  it('refuses root with the command line\'s sentence, and nobody else', () => {
    expect(rootRefusal(0)).toBe(ROOT_REFUSAL);
    expect(ROOT_REFUSAL).toContain('as root (sudo)');
    expect(rootRefusal(501)).toBeNull();
    expect(rootRefusal(undefined)).toBeNull();
  });
});

describe('settingsFolder and electronDataFolder (Chromium\'s userData and sessionData)', () => {
  const tmp = '/private/var/folders/ab/T';
  const fixture = `${tmp}/mac-cleaner-smoke-home-x`;
  const mode = (env: Record<string, string>) => resolveRunMode({
    env,
    isPackaged: false,
    realHome: '/Users/me',
    fixture: env['MAC_CLEANER_SMOKE_HOME'] === undefined ? undefined : { realPath: fixture, realTmp: tmp, identityOf: textIdentity },
  });
  const noTemp = (): string => {
    throw new Error('no temporary folder expected');
  };

  it('keeps the app\'s data in the folder the command line and the deny-list know', () => {
    expect(settingsFolder(mode({}))).toBe('/Users/me/Library/Application Support/Mac Cleaner');
    expect(electronDataFolder(mode({}), noTemp)).toBe('/Users/me/Library/Application Support/Mac Cleaner');
  });

  it('keeps a test run on a fixture home inside the fixture home', () => {
    const folder = `${fixture}/Library/Application Support/Mac Cleaner`;
    expect(electronDataFolder(mode({ MAC_CLEANER_SMOKE: '1', MAC_CLEANER_SMOKE_HOME: fixture }), noTemp)).toBe(folder);
    expect(electronDataFolder(mode({ MAC_CLEANER_E2E: '1', MAC_CLEANER_SMOKE_HOME: fixture }), noTemp)).toBe(folder);
    expect(settingsFolder(mode({ MAC_CLEANER_E2E: '1', MAC_CLEANER_SMOKE_HOME: fixture }))).toBe(folder);
  });

  it('gives a smoke run on the real home a temporary folder, never the real app\'s; its settings stay read from there', () => {
    const smoke = mode({ MAC_CLEANER_SMOKE: '1' });
    expect(electronDataFolder(smoke, () => `${tmp}/mac-cleaner-screenshots-1`)).toBe(`${tmp}/mac-cleaner-screenshots-1`);
    expect(settingsFolder(smoke)).toBe('/Users/me/Library/Application Support/Mac Cleaner');
  });
});

describe('electronDataRefusal (Chromium\'s data folder is checked before it is used, FR-008)', () => {
  const fixtureMode = (home: string) => resolveRunMode({
    env: { MAC_CLEANER_SMOKE: '1' },
    isPackaged: false,
    realHome: '/Users/me',
    fixture: { realPath: home, realTmp: path.dirname(home), identityOf: textIdentity },
  });

  it('creates a missing settings folder and accepts it', async () => {
    const home = await makeTempDir('mc-electron-data-');
    const mode = fixtureMode(home);
    expect(electronDataRefusal(mode, settingsFolder(mode))).toBeNull();
    expect(existsSync(settingsFolder(mode))).toBe(true);
  });

  it('refuses a settings folder that is a link, with the message, and creates nothing where it points', async () => {
    const home = await makeTempDir('mc-electron-data-');
    const outside = path.join(home, 'outside');
    mkdirSync(outside);
    mkdirSync(path.join(home, 'Library/Application Support'), { recursive: true });
    const mode = fixtureMode(home);
    symlinkSync(outside, settingsFolder(mode));
    expect(electronDataRefusal(mode, settingsFolder(mode))).toBe('~/Library/Application Support/Mac Cleaner is a link, or not a plain folder '
      + 'of yours. Mac Cleaner never follows links in its own data folders. Move it away in Finder, then try again.');
    expect(readdirSync(outside)).toEqual([]);
  });

  it('checks nothing for a smoke run on the real home, which uses a new temporary folder', () => {
    const mode = resolveRunMode({ env: { MAC_CLEANER_SMOKE: '1' }, isPackaged: false, realHome: '/Users/me', fixture: undefined });
    expect(electronDataRefusal(mode, '/nowhere/at/all')).toBeNull();
  });
});

describe('the temporary folder a fixture home must lie in (packaged: the per-user one macOS defines)', () => {
  it('takes the per-user temporary folder in a packaged build, never the environment\'s', () => {
    const fromEnvironment = (): string => '/Users/Shared/from-TMPDIR';
    const perUser = (): string => '/private/var/folders/xy/T';
    expect(fixtureTempFolder(true, fromEnvironment, perUser)).toBe('/private/var/folders/xy/T');
    expect(fixtureTempFolder(false, fromEnvironment, perUser)).toBe('/Users/Shared/from-TMPDIR');
  });

  it('reads the per-user temporary folder from macOS, an existing folder', () => {
    const folder = darwinUserTempFolder();
    expect(path.isAbsolute(folder)).toBe(true);
    expect(folderIdentity(folder)).not.toBeNull();
  });

  it('refuses a packaged smoke run on a fixture in a folder TMPDIR names, and accepts it from source', async () => {
    const base = await makeTempDir('mc-fixture-temp-');
    const environmentTemp = path.join(base, 'from-TMPDIR');
    const userTemp = path.join(base, 'per-user');
    const fixture = path.join(environmentTemp, 'mac-cleaner-smoke-home-x');
    mkdirSync(fixture, { recursive: true });
    mkdirSync(userTemp);
    const start = (isPackaged: boolean) => resolveRunMode({
      env: { MAC_CLEANER_SMOKE: '1' },
      isPackaged,
      realHome: path.join(base, 'home'),
      fixture: {
        realPath: fixture,
        realTmp: fixtureTempFolder(isPackaged, () => environmentTemp, () => userTemp),
        identityOf: (folder) => (folder === path.join(base, 'home') ? { dev: -1, ino: -1 } : folderIdentity(folder)),
      },
    });
    expect(() => start(true)).toThrow('must be inside the temporary folder');
    expect(start(false).kind).toBe('fixture');
  });

  it('refuses a fixture whose temporary folder cannot be checked', async () => {
    const base = await makeTempDir('mc-fixture-temp-');
    const tmp = path.join(base, 'T');
    const fixture = path.join(tmp, 'fixture');
    mkdirSync(fixture, { recursive: true });
    const realHome = path.join(base, 'home');
    mkdirSync(realHome);
    expect(() => checkFixtureHome(fixture, tmp, realHome, (folder) => (folder === tmp ? null : folderIdentity(folder))))
      .toThrow('could not be checked');
    expect(checkFixtureHome(fixture, tmp, realHome, folderIdentity)).toBe(fixture);
  });
});

describe('sessionDataFolder (Chromium\'s session data is never in the settings folder itself, FR-012)', () => {
  const make = { inTemp: () => '/private/var/folders/xy/T/mac-cleaner-session-1', inUserData: () => '/fixture/Mac Cleaner/Session-1' };

  it('gives the app a new folder in the temporary folder, a test run a new folder inside its fixture\'s settings folder', () => {
    const app = resolveRunMode({ env: {}, isPackaged: true, realHome: '/Users/me', fixture: undefined });
    expect(sessionDataFolder(app, settingsFolder(app), make)).toBe('/private/var/folders/xy/T/mac-cleaner-session-1');
    const fixture = resolveRunMode({
      env: { MAC_CLEANER_SMOKE: '1' },
      isPackaged: false,
      realHome: '/Users/me',
      fixture: { realPath: '/private/var/folders/ab/T/h', realTmp: '/private/var/folders/ab/T', identityOf: textIdentity },
    });
    expect(sessionDataFolder(fixture, settingsFolder(fixture), make)).toBe('/fixture/Mac Cleaner/Session-1');
  });

  it('keeps the new temporary folder of a smoke run on the real home', () => {
    const mode = resolveRunMode({ env: { MAC_CLEANER_SMOKE: '1' }, isPackaged: false, realHome: '/Users/me', fixture: undefined });
    expect(sessionDataFolder(mode, '/private/var/folders/xy/T/mac-cleaner-screenshots-1', make))
      .toBe('/private/var/folders/xy/T/mac-cleaner-screenshots-1');
  });
});

describe('fixtureUnchanged (the smoke run confirms its fixture home before it removes or purges, FR-013)', () => {
  it('is true for the checked fixture, false once another folder stands at its path or it cannot be read', async () => {
    const tmp = await makeTempDir('mc-fixture-swap-');
    const fixture = path.join(tmp, 'mac-cleaner-smoke-home-x');
    const realHome = path.join(tmp, 'real-home');
    mkdirSync(fixture);
    mkdirSync(realHome);
    const mode = resolveRunMode({
      env: { MAC_CLEANER_SMOKE: '1' },
      isPackaged: false,
      realHome,
      fixture: { realPath: fixture, realTmp: tmp, identityOf: folderIdentity },
    });
    expect(fixtureUnchanged(mode, folderIdentity)).toBe(true);
    // Another folder at the same path (the real home, through a link swapped in): its identity.
    const swapped = (folder: string): FolderIdentity | null => folderIdentity(folder === fixture ? realHome : folder);
    expect(fixtureUnchanged(mode, swapped)).toBe(false);
    expect(fixtureUnchanged(mode, () => null)).toBe(false);
  });

  it('is always true outside a fixture run', () => {
    const mode = resolveRunMode({ env: {}, isPackaged: true, realHome: '/Users/me', fixture: undefined });
    expect(fixtureUnchanged(mode, () => null)).toBe(true);
  });
});

describe('newSessionFolderIn (the app\'s session folder, R2 and R3)', () => {
  it('makes a new folder only the user can open and names it by device and inode', async () => {
    // A temporary stand-in for the per-user temporary folder, removed with the test's folders.
    const temp = await makeTempDir('mc-session-in-');
    const named = newSessionFolderIn(temp);
    expect(named).toMatch(/^\/\.vol\/\d+\/\d+$/);
    const [made] = readdirSync(temp);
    expect(made).toMatch(/^mac-cleaner-session-/);
    const folder = path.join(temp, made ?? '');
    expect(statSync(named).ino).toBe(lstatSync(folder).ino);
    expect(lstatSync(folder).mode & 0o777).toBe(0o700);
    expect(newSessionFolderIn(temp)).not.toBe(named);
  });

  it('refuses a folder that is not the user\'s', async () => {
    const temp = await makeTempDir('mc-session-in-');
    expect(() => newSessionFolderIn(temp, (process.getuid?.() ?? 0) + 1)).toThrow('is not a new plain folder of yours');
  });

  it('works in the real per-user temporary folder\'s spelling (getconf, realpath): the folder it would use is real and the user\'s', () => {
    const temp = darwinUserTempFolder();
    // Only looked at, never written: the app's own start makes the folder there.
    const stats = lstatSync(realpathSync.native(temp));
    expect(stats.isDirectory()).toBe(true);
    expect(stats.uid).toBe(process.getuid?.());
  });
});
