// How this start of the app runs: as the app, or as a smoke or end-to-end test. Decided once from
// the environment, before anything reads or writes; index.ts wires the services from the result.
// No Electron here, so every combination is unit-tested (runMode.test.ts).
import { lstatSync, mkdtempSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';

import { APP_USER_DATA_FOLDER, ensureDataFolderSync, isStrictlyInside } from '@mac-cleaner/core';

/**
 * The test switches, read at start before the app is ready (activation policy, single-instance
 * lock). MAC_CLEANER_E2E=1 (Playwright, see e2e/) is a smoke run without the scripted checks.
 */
/** The command line's sentence (apps/cli/src/cli.ts), so both say the same. */
export const ROOT_REFUSAL = 'Do not run Mac Cleaner as root (sudo). It cleans your own home folder as your own user.';

/**
 * Why this start is refused before anything else happens, or null. The app never runs as root
 * (constitution, Technology and Security Constraints): it would accept root-owned items in the
 * home folder, and its settings, quarantine and log would become files the user cannot write.
 */
export function rootRefusal(uid: number | undefined): string | null {
  return uid === 0 ? ROOT_REFUSAL : null;
}

export function testSwitches(env: Readonly<Record<string, string | undefined>>): { test: boolean; e2e: boolean } {
  const e2e = env['MAC_CLEANER_E2E'] === '1';
  return { test: env['MAC_CLEANER_SMOKE'] === '1' || e2e, e2e };
}

export interface RunMode {
  /**
   * `app`: the real app on the real home. `fixture`: a smoke or end-to-end test on a checked fake
   * home. `smoke-real-home`: a smoke run on the real home (screenshots), only from source.
   */
  kind: 'app' | 'fixture' | 'smoke-real-home';
  /** The folder scanned as the home folder. */
  home: string;
  /**
   * A test run: hidden window, no Dock icon, no single-instance lock. It never opens Finder, the
   * browser or System Settings, and never shows a native dialog (index.ts, window.ts).
   */
  test: boolean;
  /** Playwright drives the window; the scripted smoke checks do not run. */
  e2e: boolean;
  /** The app may change files and settings: false only for a smoke run on the real home. */
  canWrite: boolean;
  /** A fake home: the system probe asks nothing about this Mac outside it. */
  isolated: boolean;
  /**
   * With `isolated`: the probe may run a tool found inside the fake home (the end-to-end tests
   * plant a stand-in uv there). Only from source: the packaged app may hold Full Disk Access, and
   * anyone can put a program into a temporary folder, so its fixture runs start none.
   */
  homeTools: boolean;
  /** The scripted smoke checks (scripts/smoke.mjs); null for the app and the end-to-end tests. */
  smoke: SmokeOptions | null;
  /**
   * `fixture` only: the fixture home's device and inode when it was checked, so the steps that
   * remove or purge can confirm it is still that folder (fixtureUnchanged).
   */
  fixtureIdentity?: FolderIdentity;
}

/** What scripts/smoke.mjs asks of a smoke run, read here with the rest of the environment. */
export interface SmokeOptions {
  /**
   * MAC_CLEANER_SMOKE_EXPECT: a `~` path the scan must find. It turns on the checks that remove,
   * restore and purge, so it is accepted only with a fixture home.
   */
  expectFinding: string | undefined;
  /**
   * MAC_CLEANER_SMOKE_SCREENSHOTS: an absolute folder for screenshots of the hidden window. Only
   * from source: the packaged app never writes files into a folder that another program names.
   */
  screenshotDir: string | undefined;
}

/** A folder by what it is (device and inode), however its path is spelled. */
export interface FolderIdentity {
  dev: number;
  ino: number;
}

/** Reads a folder's identity, or null when it cannot be read. */
export type IdentityOf = (folder: string) => FolderIdentity | null;

/** The identity `stat` reports (links followed), or null. index.ts passes this to resolveRunMode. */
export function folderIdentity(folder: string): FolderIdentity | null {
  try {
    const stats = statSync(folder);
    return { dev: stats.dev, ino: stats.ino };
  } catch {
    return null;
  }
}

export interface RunModeInput {
  env: Readonly<Record<string, string | undefined>>;
  isPackaged: boolean;
  /** The real home folder, links resolved. */
  realHome: string;
  /**
   * In a test run with MAC_CLEANER_SMOKE_HOME set: that folder and the system temporary folder,
   * links resolved. Not read otherwise, so a normal start never depends on TMPDIR.
   */
  fixture: { realPath: string; realTmp: string; identityOf: IdentityOf } | undefined;
}

/**
 * The temporary folder a fixture home must lie in. The packaged app may hold Full Disk Access and
 * can be started with nothing but environment variables, so it takes the per-user temporary folder
 * macOS defines (`perUser`, from getconf), never TMPDIR or MAC_CHROMIUM_TMPDIR; a run from source
 * keeps the environment's (`fromEnvironment`, os.tmpdir()), which the test tools use.
 */
export function fixtureTempFolder(isPackaged: boolean, fromEnvironment: () => string, perUser: () => string): string {
  return isPackaged ? perUser() : fromEnvironment();
}

/** The folder itself and every folder above it, up to /. */
function selfAndAbove(folder: string): string[] {
  const list = [folder];
  for (let current = folder; path.dirname(current) !== current;) {
    current = path.dirname(current);
    list.push(current);
  }
  return list;
}

function sameFolder(a: FolderIdentity | null, b: FolderIdentity): boolean {
  return a !== null && a.dev === b.dev && a.ino === b.ino;
}

/**
 * Checks the fixture home of a smoke run (MAC_CLEANER_SMOKE_HOME, with links resolved) and returns
 * it. It must lie strictly inside the temporary folder (fixtureTempFolder: in a packaged build the
 * per-user one macOS defines), and it must not be the real home folder, hold it or lie inside it.
 * The last check matters because a run from source takes the temporary folder from TMPDIR, which
 * the same environment sets. Both are made on the folders themselves (device and inode of the
 * fixture, the temporary folder, the real home and every folder above each), because one
 * folder has more than one spelling: `/System/Volumes/Data/Users/<name>` is the real home, and on
 * a case-insensitive disk so is any other case of it (specs/20261221-122204-data-files-no-links/).
 * A fixture spelled through /System/Volumes is refused outright. Only a smoke run on such a fixture
 * may remove anything or purge quarantine.
 */
export function checkFixtureHome(
  realFixture: string,
  realTmp: string,
  realHome: string,
  identityOf: IdentityOf,
): string {
  if (realFixture === '/System/Volumes' || realFixture.startsWith('/System/Volumes/')) {
    throw new Error('MAC_CLEANER_SMOKE_HOME must not be spelled through /System/Volumes');
  }
  if (realFixture === realHome || isStrictlyInside(realHome, realFixture) || isStrictlyInside(realFixture, realHome)) {
    throw new Error('MAC_CLEANER_SMOKE_HOME must not be, hold or lie inside the real home folder');
  }
  const fixture = identityOf(realFixture);
  const home = identityOf(realHome);
  const tmp = identityOf(realTmp);
  if (fixture === null || home === null || tmp === null) {
    throw new Error('MAC_CLEANER_SMOKE_HOME, the temporary folder or the real home folder could not be checked');
  }
  // Inside the temporary folder, judged by identity: one of the folders above the fixture is it.
  if (!selfAndAbove(path.dirname(realFixture)).some((folder) => sameFolder(identityOf(folder), tmp))) {
    throw new Error('MAC_CLEANER_SMOKE_HOME must be inside the temporary folder');
  }
  if (selfAndAbove(realFixture).some((folder) => sameFolder(identityOf(folder), home))
    || selfAndAbove(realHome).some((folder) => sameFolder(identityOf(folder), fixture))) {
    throw new Error('MAC_CLEANER_SMOKE_HOME must not be, hold or lie inside the real home folder (another spelling of it)');
  }
  return realFixture;
}

/**
 * The run mode, or an Error whose message says why this combination is refused; the app then
 * exits. A fixture home counts only in a test run, so it can never redirect a real scan.
 */
export function resolveRunMode(input: RunModeInput): RunMode {
  const { test, e2e } = testSwitches(input.env);
  if (!test) {
    return { kind: 'app', home: input.realHome, test: false, e2e: false, canWrite: true, isolated: false, homeTools: false, smoke: null };
  }
  const home = input.fixture === undefined
    ? undefined
    : checkFixtureHome(input.fixture.realPath, input.fixture.realTmp, input.realHome, input.fixture.identityOf);
  // End-to-end tests click removal buttons: they run only on a checked fixture home, never the real
  // one, and only from source (a packaged app would stay running hidden, with no Dock icon).
  if (e2e && (home === undefined || input.isPackaged)) {
    throw new Error('MAC_CLEANER_E2E needs a fixture home (MAC_CLEANER_SMOKE_HOME in the temporary folder) and an app run from source');
  }
  // The packaged app may hold Full Disk Access. Started with nothing but environment variables (as
  // `open --env` can), a smoke run of the real home would be a hidden scan that prints its findings
  // and saves screenshots for whoever started it, so the packaged app tests only a fixture home.
  if (home === undefined && input.isPackaged) {
    throw new Error('MAC_CLEANER_SMOKE in the packaged app needs a fixture home (MAC_CLEANER_SMOKE_HOME in the temporary folder)');
  }
  const smoke = e2e ? null : smokeOptions(input.env, input.isPackaged, home !== undefined);
  if (home === undefined) {
    return { kind: 'smoke-real-home', home: input.realHome, test: true, e2e: false, canWrite: false, isolated: false, homeTools: false, smoke };
  }
  const fixtureIdentity = input.fixture?.identityOf(home) ?? null;
  if (fixtureIdentity === null) {
    throw new Error('MAC_CLEANER_SMOKE_HOME could not be checked');
  }
  return { kind: 'fixture', home, test: true, e2e, canWrite: true, isolated: true, homeTools: !input.isPackaged, smoke, fixtureIdentity };
}

/** The smoke run's own variables, checked; throws when they do not fit this run. */
function smokeOptions(env: RunModeInput['env'], isPackaged: boolean, fixtureHome: boolean): SmokeOptions {
  const expectFinding = env['MAC_CLEANER_SMOKE_EXPECT'];
  const screenshotDir = env['MAC_CLEANER_SMOKE_SCREENSHOTS'];
  if (expectFinding !== undefined && !fixtureHome) {
    throw new Error('MAC_CLEANER_SMOKE_EXPECT needs a fixture home (MAC_CLEANER_SMOKE_HOME)');
  }
  if (screenshotDir !== undefined && (isPackaged || !path.isAbsolute(screenshotDir))) {
    throw new Error('MAC_CLEANER_SMOKE_SCREENSHOTS needs an absolute folder and an app run from source');
  }
  return { expectFinding, screenshotDir };
}

/**
 * The app's settings folder: core's APP_USER_DATA_FOLDER in the scanned home, so the app, the
 * command line (which reads the exclusions there) and the deny-list name the same folder by
 * construction, whatever Electron's app name is. Read only in a smoke run on the real home.
 */
export function settingsFolder(mode: RunMode): string {
  return path.join(mode.home, APP_USER_DATA_FOLDER);
}

/**
 * Where Electron keeps its own data in this run (userData and sessionData: Chromium's caches,
 * local storage, cookies). The app keeps it in its settings folder, as Electron would by default,
 * and so does a test run on a fixture home: nothing in a test may write outside its fake home
 * (constitution, Principle VI). A smoke run on the real home must not write into the real app's
 * folder, and may run next to the open app, so it gets a new folder from `newTempFolder`, left to
 * the system to clean up. index.ts sets it before the app is ready, when Chromium starts using it.
 */
export function electronDataFolder(mode: RunMode, newTempFolder: () => string): string {
  return mode.kind === 'smoke-real-home' ? newTempFolder() : settingsFolder(mode);
}

/**
 * Why Electron's data folder may not be used, or null. The settings folder must be a plain folder
 * of the user's, reached without any link, before Chromium writes there
 * (specs/20261221-122204-data-files-no-links/, FR-008); it is created when missing, one level at a
 * time. A smoke run on the real home uses a new temporary folder instead, which is not checked.
 */
export function electronDataRefusal(mode: RunMode, folder: string): string | null {
  if (mode.kind === 'smoke-real-home') {
    return null;
  }
  try {
    ensureDataFolderSync(folder);
    return null;
  } catch (error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }
}

/**
 * Where Chromium keeps its session data in this run (cookies, storage, caches of the default
 * session; the window itself uses an in-memory session, window.ts). Not the settings folder, so
 * Chromium creates almost nothing by path in the folder another program could plant links in
 * (specs/20261221-122204-data-files-no-links/, FR-012): a new folder for every start, made by
 * `inTemp` for the app (in the per-user temporary folder macOS defines) and by `inUserData` for a
 * test run (inside the fixture home's settings folder, so nothing in a test leaves its fake home,
 * constitution VI). A smoke run on the real home already has a new temporary folder (`userData`).
 * The folder is left to macOS's clean-up of the temporary folder: deleting it at quit would walk a
 * folder another program can change, the risk the purge's checked walk exists for.
 */
export function sessionDataFolder(
  mode: RunMode,
  userData: string,
  make: { inTemp: () => string; inUserData: () => string },
): string {
  switch (mode.kind) {
    case 'smoke-real-home':
      return userData;
    case 'fixture':
      return make.inUserData();
    case 'app':
      return make.inTemp();
  }
}

/**
 * False when the fixture home is no longer the folder that was checked at start (another program
 * swapped it, for example for a link to the real home). The smoke run checks it right before it
 * removes or purges anything, and the purge at start before it runs. Always true outside a fixture
 * run (specs/20261221-122204-data-files-no-links/, FR-013).
 */
export function fixtureUnchanged(mode: RunMode, identityOf: IdentityOf): boolean {
  if (mode.kind !== 'fixture') {
    return true;
  }
  const now = identityOf(mode.home);
  return mode.fixtureIdentity !== undefined && now !== null && sameFolder(now, mode.fixtureIdentity);
}

/**
 * The app's new folder for Chromium's session data (sessionDataFolder's `inTemp`): made with
 * mkdtemp in `tempFolder` (the per-user temporary folder macOS defines; mode 0700, a random name),
 * checked to be a plain folder of the user's, and handed to Chromium by what it is,
 * `/.vol/<device>/<inode>`. Chromium accepts that name and writes into the folder through it, so
 * another program that renames the new folder and puts a link in its place does not redirect
 * Chromium (tried with Electron 45: through the path, all 18 entries went where the link pointed;
 * through /.vol, all stayed in the folder). FR-012, review R2.
 */
export function newSessionFolderIn(tempFolder: string, uid: number = process.getuid?.() ?? -1): string {
  const folder = mkdtempSync(path.join(realpathSync.native(tempFolder), 'mac-cleaner-session-'));
  const stats = lstatSync(folder);
  if (stats.isSymbolicLink() || !stats.isDirectory() || stats.uid !== uid) {
    throw new Error(`${folder} is not a new plain folder of yours, so Chromium gets none`);
  }
  return `/.vol/${String(stats.dev)}/${String(stats.ino)}`;
}
