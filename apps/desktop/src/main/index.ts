// The main process: decides the run mode, builds the services and connects them to the window.
// Each area's IPC handlers are in ipc/, the window in window.ts.
import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  createMacSystemProbe,
  ensureDataFolderSync,
  processScanRunner,
  realPathSync,
  RULES,
  setDeleteProcess,
  setLogSource,
  setDisplayLocale,
} from '@mac-cleaner/core';
import { app, dialog, ipcMain, session } from 'electron';

import { registerAppScheme, serveAppScheme } from './appProtocol.ts';
import { changeNotifier } from './changeNotifier.ts';
import { spawnUtilityDeleteProcess } from './deleteProcess.ts';
import { desktopFor } from './desktop.ts';
import { availableBytesReader, diskSpaceReader } from './diskSpace.ts';
import { checkFullDiskAccess } from './fullDiskAccess.ts';
import { heldSpaceReader, trashMeter } from './heldSpace.ts';
import { registerAppIpc } from './ipc/app.ts';
import { registerExclusionIpc } from './ipc/exclusions.ts';
import { registerHistoryIpc } from './ipc/history.ts';
import { registerLargeFoldersIpc } from './ipc/largeFolders.ts';
import { registerRemovalIpc } from './ipc/removal.ts';
import { registerScanIpc } from './ipc/scan.ts';
import { registerSettingsIpc } from './ipc/settings.ts';
import { broadcastDiskSpace, broadcastHeldSpace, registerSpaceIpc } from './ipc/space.ts';
import { trustedHandle } from './ipc/trust.ts';
import { LargeFoldersService } from './largeFoldersService.ts';
import { displayLocale, testRegion } from './locale.ts';
import { spawnUtilityMeasureWorker, workerAnswers } from './measureProcess.ts';
import { RemovalService } from './removalService.ts';
import { spawnUtilityScanProcess } from './scanProcess.ts';
import { ScanService } from './scanService.ts';
import { SettingsStore } from './settings.ts';
import {
  electronDataFolder,
  electronDataRefusal,
  fixtureTempFolder,
  fixtureUnchanged,
  folderIdentity,
  newSessionFolderIn,
  resolveRunMode,
  rootRefusal,
  sessionDataFolder,
  settingsFolder,
  testSwitches,
} from './runMode.ts';
import type { RunMode } from './runMode.ts';
import { withSmokeCustomRule } from './smoke/customRule.ts';
import { trasherFor } from './trash.ts';
import { darwinUserTempFolder } from './userTempFolder.ts';
import { WalkCountStore } from './walkCountStore.ts';
import {
  appPage,
  createWindow,
  holdWhileRemoving,
  rendererFolder,
  setDevDockIcon,
  setPackagedMenu,
  showWindowOnReopen,
  WINDOW_PARTITION,
} from './window.ts';

// Never as root, and before anything else: from here on, Electron and the app write files.
// app.exit ends the process at once; no line below runs.
const asRoot = rootRefusal(process.getuid?.());
if (asRoot !== null) {
  console.error(asRoot);
  try {
    dialog.showErrorBox('Mac Cleaner', asRoot);
  } finally {
    app.exit(4);
  }
}

// Every action log line says it came from the app (History tells it apart from the command line).
setLogSource('app');
// A purge deletes through a utility process: the packaged app cannot fork itself as Node, which is
// core's default (specs/20261220-225901-purge-never-follows-links/).
setDeleteProcess(spawnUtilityDeleteProcess);

const switches = testSwitches(process.env);
if (switches.test && process.platform === 'darwin') {
  // No Dock icon and no activation: a smoke test must never take focus from the user.
  app.setActivationPolicy('prohibited');
}

/**
 * The run mode from the environment (runMode.ts), or null after saying why it is refused. Decided
 * before the app is ready, because Electron's own data folder depends on it.
 */
function runMode(): RunMode | null {
  try {
    const fixture = process.env['MAC_CLEANER_SMOKE_HOME'];
    return resolveRunMode({
      env: process.env,
      isPackaged: app.isPackaged,
      realHome: realPathSync(app.getPath('home')),
      // Read only for a test run with a fixture home: a normal start never depends on TMPDIR.
      fixture: switches.test && fixture !== undefined
        ? {
            realPath: realPathSync(fixture),
            // Packaged: the per-user temporary folder macOS defines, not TMPDIR (runMode.ts).
            realTmp: realPathSync(fixtureTempFolder(app.isPackaged, tmpdir, darwinUserTempFolder)),
            identityOf: folderIdentity,
          }
        : undefined,
    });
  } catch (error: unknown) {
    console.error(error instanceof Error ? error.message : String(error));
    return null;
  }
}

const startMode = runMode();
if (startMode === null) {
  // Refused (runMode said why): end before Chromium starts, as for root. Chromium would otherwise
  // start on Electron's default data folder, which no check has looked at
  // (specs/20261221-122204-data-files-no-links/, FR-008). app.exit runs no line below.
  app.exit(1);
}
// Chromium writes its caches and storage to userData and sessionData from the moment the app is
// ready, so they are set first: a test run keeps them in its fixture home (runMode.ts).
const electronData = startMode === null
  ? null
  : electronDataFolder(startMode, () => mkdtempSync(path.join(tmpdir(), 'mac-cleaner-screenshots-')));

const dataRefusal = startMode === null || electronData === null ? null : electronDataRefusal(startMode, electronData);
if (dataRefusal !== null) {
  // Ends at once, before Chromium starts; app.exit runs no line below.
  console.error(dataRefusal);
  try {
    if (!switches.test) {
      dialog.showErrorBox('Mac Cleaner', dataRefusal);
    }
  } finally {
    app.exit(1);
  }
} else if (electronData !== null && startMode !== null) {
  app.setPath('userData', electronData);
  try {
    // A new folder for Chromium's session data at every start (runMode.ts, FR-012).
    app.setPath('sessionData', sessionDataFolder(startMode, electronData, {
      inTemp: () => newSessionFolderIn(darwinUserTempFolder()),
      inUserData: () => {
        const folder = path.join(electronData, `Session-${randomBytes(8).toString('hex')}`);
        ensureDataFolderSync(folder);
        return folder;
      },
    }));
  } catch (error: unknown) {
    console.error(error instanceof Error ? error.message : String(error));
    app.exit(1);
  }
}

// One copy at a time: two would work on the same quarantine, journal and settings. A second launch
// brings the first one's window forward and quits. A smoke run skips this, so it works next to a
// running app or another worktree's smoke run (its data lives in the fixture home).
// Nothing of this runs after a refused data folder (app.exit above has ended the start already).
const firstInstance = startMode !== null && dataRefusal === null && (switches.test || app.requestSingleInstanceLock());
if (firstInstance) {
  showWindowOnReopen();
} else if (startMode !== null && dataRefusal === null) {
  app.quit();
}

const handle = trustedHandle(ipcMain, appPage);
// The page's own scheme must be known before the app is ready; it is served once it is.
registerAppScheme();

void app.whenReady().then(async () => {
  if (!firstInstance) {
    return;
  }
  // Numbers and dates follow the Mac's region (locale.ts): here for the text the scanner writes
  // (facts, warnings), and in the window, which gets the same tag (createWindow). A test run may
  // name its region, so its expected text is the same on every Mac.
  const locale = displayLocale(testRegion(process.env, switches.test) ?? app.getLocaleCountryCode());
  setDisplayLocale(locale);
  setDevDockIcon();
  if (app.isPackaged) {
    setPackagedMenu();
  }
  // The app needs no camera, microphone, notifications or other web permissions.
  // The window's own session is in memory (window.ts): it writes no cookies, storage or caches.
  const windowSession = session.fromPartition(WINDOW_PARTITION);
  for (const each of [session.defaultSession, windowSession]) {
    each.setPermissionRequestHandler((_contents, _permission, callback) => {
      callback(false);
    });
  }
  serveAppScheme(rendererFolder, windowSession);
  // A refused run mode or data folder never gets here: firstInstance is false then.
  const mode = startMode;
  const { home } = mode;
  // The settings folder the command line and the deny-list know (runMode.ts).
  const userDataFolder = settingsFolder(mode);
  // A smoke run on the real home is read only: settings and removal refuse every change.
  const settings = new SettingsStore(userDataFolder, { readOnly: !mode.canWrite });
  await settings.load();
  // The permission check probes the real home folder, also in a test run (docs/architecture.md).
  const fullDiskAccess = (): ReturnType<typeof checkFullDiskAccess> => checkFullDiskAccess(app.getPath('home'));
  // With a fixture home, apps come from the fixture too, never from /Applications.
  const appFolders = mode.isolated ? { appFolders: [path.join(home, 'Applications')] } : {};
  // A test run never runs a real `brew uninstall`, and a fake home's scan reads no Caskroom of this
  // Mac. On a fake home both get none, so the Apps list's Homebrew label is what removal does; a
  // smoke run on the real home cannot remove anything and keeps the real Homebrew labels.
  const removalCaskrooms = mode.test ? { caskroomRoots: [] } : {};
  const scanCaskrooms = mode.isolated ? { caskroomRoots: [] } : {};
  const scanner = new ScanService({
    home,
    env: process.env,
    uid: process.getuid?.() ?? -1,
    ownPid: process.pid,
    checkFullDiskAccess: fullDiskAccess,
    // Scans run in a utility process (scanProcess.ts), and project folders are measured in several
    // more (measureProcess.ts), which only this process can start.
    runner: processScanRunner({
      spawn: spawnUtilityScanProcess,
      spawnMeasureWorker: spawnUtilityMeasureWorker,
      isolated: mode.isolated,
      homeTools: mode.homeTools,
    }),
    staleProjectDays: () => settings.value.staleProjectDays,
    staleWorktreeDays: () => settings.value.staleWorktreeDays,
    exclusions: () => settings.exclusions,
    // A fixture home's System list reads a fixture folder that stands for /, never the real
    // /Library, and the probe asks nothing else about this Mac: no real Docker, Time Machine,
    // processes or Spotlight.
    ...appFolders,
    ...scanCaskrooms,
    ...(mode.isolated ? { systemRoot: path.join(home, 'SystemRoot') } : {}),
    isolated: mode.isolated,
    homeTools: mode.homeTools,
    // A fixture home also gets a custom rule, so smoke and e2e see a Custom item (smoke/customRule.ts).
    ...(mode.isolated ? { rules: withSmokeCustomRule(RULES) } : {}),
  });
  // The count of the last home walk, for the next walk's time left; a smoke run on the real home keeps none.
  const largeFolders = new LargeFoldersService({
    home,
    scanner,
    ...(mode.canWrite ? { walkCounts: new WalkCountStore(userDataFolder) } : {}),
  });
  // Free space as statfs reads it, and on this Mac's real home also what macOS can make free
  // (purgeable space included) and the Time Machine local snapshot dates (a new probe each time:
  // the probe asks tmutil again on every call anyway). A fake home asks nothing beyond statfs.
  const readDisk = mode.isolated
    ? diskSpaceReader(home, null)
    : diskSpaceReader(home, availableBytesReader(home), () => createMacSystemProbe(home).localSnapshotDates());
  // Finder, the browser and System Settings; nothing in a test run, which never takes focus.
  const desktop = desktopFor(mode.test);
  registerAppIpc(handle, scanner, desktop, fullDiskAccess, readDisk);
  registerScanIpc(handle, scanner, desktop, () => largeFolders.busy);
  registerLargeFoldersIpc(handle, largeFolders, desktop);
  registerExclusionIpc(handle, scanner, settings);
  const removal = new RemovalService({
    home,
    uid: process.getuid?.() ?? -1,
    env: process.env,
    ownPid: process.pid,
    scanner,
    settings,
    trash: trasherFor(mode),
    ...removalCaskrooms,
    isolated: mode.isolated,
    homeTools: mode.homeTools,
    ...appFolders,
    readOnly: !mode.canWrite,
  });
  const disk = changeNotifier(readDisk, broadcastDiskSpace);
  // The Trash and quarantine lines under the disk numbers refresh at the same moments.
  const trash = trashMeter(home);
  const quarantineBytes = async (): Promise<number> => (await removal.quarantine()).heldBytes;
  // A long Trash walk does not hold back the quarantine number; its result follows in a new push.
  const readHeld = heldSpaceReader(trash.read, quarantineBytes, () => {
    held.changed();
  });
  const held = changeNotifier(readHeld, broadcastHeldSpace);
  const spaceChanged = (): void => {
    disk.changed();
    held.changed();
  };
  registerSpaceIpc(handle, readHeld, desktop, home);
  registerRemovalIpc(handle, removal, spaceChanged);
  registerSettingsIpc(handle, settings);
  registerHistoryIpc(handle, home, removal, scanner, mode.isolated);
  // Space freed outside the app (the Trash emptied in Finder) shows when the window comes back.
  app.on('browser-window-focus', spaceChanged);
  app.on('will-quit', () => {
    // Ends their processes at once, also while macOS holds up a read.
    scanner.cancel();
    largeFolders.cancel();
    disk.dispose();
    held.dispose();
    trash.dispose();
  });
  // Safe items whose quarantine time ended are deleted now; Review items wait for the user (a read
  // only smoke run deletes nothing). The window may have read the disk before this finished, so it
  // gets the new numbers.
  // A fixture home that is no longer the checked folder gets no purge (runMode.ts fixtureUnchanged).
  if (fixtureUnchanged(mode, folderIdentity)) {
    void removal.purgeExpired().then((purged) => {
      if (purged > 0) {
        spaceChanged();
      }
    }).catch((error: unknown) => {
      console.error('Purging expired quarantine items failed:', error);
    });
  } else {
    console.error('The fixture home changed since it was checked: nothing is purged');
  }
  const win = createWindow(mode.test, locale);
  holdWhileRemoving(win, removal, mode.test);
  if (mode.smoke !== null) {
    // Loaded only for a smoke run. Its code is a chunk of its own in the build; the app ships it
    // (CI tests the packaged app) but never loads it otherwise.
    const { runSmokeTest } = await import('./smoke/run.ts');
    void runSmokeTest(win, home, {
      fixtureHome: mode.kind === 'fixture',
      expectFinding: mode.smoke.expectFinding,
      screenshotDir: mode.smoke.screenshotDir,
      workerAnswers,
      fixtureUnchanged: () => fixtureUnchanged(mode, folderIdentity),
    });
  }
});

app.on('window-all-closed', () => {
  app.quit();
});
