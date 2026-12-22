// Smoke test, run with MAC_CLEANER_SMOKE=1 (see scripts/smoke.mjs); index.ts loads this file only
// then. The window stays hidden and the app has no Dock icon. On a fixture home it checks the
// bridge, removal, quarantine, exclusions, Large folders, statistics and the System list; with
// MAC_CLEANER_SMOKE_SCREENSHOTS it also saves screenshots of the hidden window for a visual check.
import { mkdir } from 'node:fs/promises';

import { app } from 'electron';
import type { BrowserWindow } from 'electron';

import { runExclusionAndLargeFolderChecks } from './exclusions.ts';
import {
  bridgeChecks,
  HELD_SPACE_CHECKS,
  LIST_UI_CHECKS,
  QUARANTINE_UI_FINISH,
  QUARANTINE_UI_OPEN,
  REMOVAL_CHECKS,
  SYSTEM_UI_CHECKS,
} from './pageChecks.ts';
import type { HeldSpaceSmoke, ListUiSmoke, QuarantineUiSmoke, RemovalSmoke, SmokeResult, SystemUiSmoke } from './pageChecks.ts';
import { captureQuarantineScreens, captureScreens, captureStatsScreens, screenshot, waitFor } from './screens.ts';
import { logChecks } from './verdict.ts';

export async function runSmokeTest(
  win: BrowserWindow,
  home: string,
  options: {
    /** True only for a checked fixture home in the temporary folder (see checkFixtureHome). */
    fixtureHome: boolean;
    expectFinding: string | undefined;
    screenshotDir: string | undefined;
    /** Answers from the measuring utility processes so far: the scan must have used them. */
    workerAnswers: () => number;
    /** False when the fixture home is no longer the folder checked at start (runMode.ts). */
    fixtureUnchanged: () => boolean;
  },
): Promise<void> {
  // The checks that remove, restore and purge run only on the fixture home, never on a real one,
  // whatever else is set (runMode.ts refuses MAC_CLEANER_SMOKE_EXPECT without one already).
  const fixtureChecks = options.fixtureHome && options.expectFinding !== undefined;
  // A screenshot run scans the real home folder twice (one to five minutes each).
  const timeout = setTimeout(() => {
    console.error('SMOKE FAIL timeout');
    app.exit(1);
  }, options.screenshotDir === undefined ? 240_000 : 900_000);
  try {
    if (win.webContents.isLoading()) {
      await new Promise<void>((resolve) => {
        win.webContents.once('did-finish-load', () => {
          resolve();
        });
      });
    }
    const result = await win.webContents.executeJavaScript(bridgeChecks(home)) as SmokeResult;
    // The fixture's items, checked only on a fixture home (a real home has its own).
    const expected = options.expectFinding;
    const onFixture = (check: () => boolean): boolean => expected === undefined || check();
    const ok = logChecks('', {
      title: result.title === 'Mac Cleaner',
      noNodeInWindow: !result.nodeInWindow,
      node24: Number(result.info.node.split('.')[0]) >= 24,
      scanDone: result.scanStatus === 'done',
      expectedFinding: onFixture(() => expected !== undefined && result.findings.includes(expected)),
      fixtureApp: onFixture(() => result.apps.includes('Fixture')),
      nodeModules: onFixture(() => result.findings.includes('~/workspace/old-app/node_modules')),
      workspaceNodeModules: onFixture(() => result.findings.includes('~/workspace/old-app/packages/lib/node_modules')),
      projectGroup: onFixture(() => result.groups.includes('project-artifacts/node-modules#workspace/old-app')),
      pythonVenv: onFixture(() => result.findings.includes('~/workspace/old-py/.venv')),
      // The fixture custom rule's item, marked custom, and no other custom item (customRule.ts).
      customFinding: onFixture(() => JSON.stringify(result.customFindings) === JSON.stringify(['~/.mac-cleaner-custom-fixture'])),
      noAbsolutePath: !result.leaksAbsolutePath,
      everyItemDated: onFixture(() => result.undatedItems.length === 0),
      progress: result.progressEvents > 0,
      revealUnknownRefused: !result.revealUnknown,
      foreignUrlRefused: !result.openForeignUrl,
      measuredInWorkers: options.workerAnswers() > 0,
    }, { ...result, workerAnswers: options.workerAnswers() });
    let removalOk = true;
    if (ok && fixtureChecks) {
      if (options.screenshotDir !== undefined) {
        // The Safe list before any scan through the UI: it offers one.
        await mkdir(options.screenshotDir, { recursive: true });
        win.setContentSize(1240, 820);
        await win.webContents.executeJavaScript(
          `[...document.querySelectorAll('.side button')].find((b) => b.textContent.includes('Safe to remove'))?.click()`,
        );
        await waitFor(win, '[data-testid="list-scan-button"]', 5000);
        await screenshot(win, options.screenshotDir, 'safe-list-empty');
      }
      const list = await win.webContents.executeJavaScript(LIST_UI_CHECKS) as ListUiSmoke;
      const listOk = logChecks('LIST UI', {
        emptyOffersScan: list.emptyOffersScan,
        appsOffersScan: list.appsOffersScan,
        toolbarBefore: list.toolbarBefore === 'Scan this Mac',
        progressSeen: list.progressSeen,
        stopSeen: list.stopSeen,
        onSafeList: list.onSafeList,
        toolbarAfter: list.toolbarAfter === 'Scan again',
        rows: list.rows >= 2,
        tickedAtStart: list.tickedAtStart === list.rows,
        tickedAfterClear: list.tickedAfterClear === 0,
        tickedAgain: list.tickedAgain === list.rows,
        sectionFolds: list.sectionFolds,
      }, list);
      const heldBefore = await win.webContents.executeJavaScript(HELD_SPACE_CHECKS) as HeldSpaceSmoke;
      const heldBeforeOk = logChecks('HELD SPACE BEFORE', {
        trashEmpty: heldBefore.trashItems === 0,
        quarantineEmpty: heldBefore.quarantineBytes === 0,
        noTrashLine: heldBefore.trashLine === '',
        noQuarantineLine: heldBefore.quarantineLine === '',
        openTrashRefused: !heldBefore.openTrash,
      }, heldBefore);
      if (options.screenshotDir !== undefined) {
        await mkdir(options.screenshotDir, { recursive: true });
        win.setContentSize(1240, 820);
        await screenshot(win, options.screenshotDir, 'safe-list');
      }
      // "Never suggest this" and Large folders, before the removal checks change the fixture.
      const exclusionsOk = await runExclusionAndLargeFolderChecks(win, home, async (name) => {
        if (options.screenshotDir !== undefined) {
          await screenshot(win, options.screenshotDir, name);
        }
      });
      // Fixture home only (fixtureChecks): never remove anything during a screenshot run of the real
      // home, nor once the fixture home is no longer the folder checked at start.
      if (!logChecks('FIXTURE BEFORE REMOVAL', { fixtureUnchanged: options.fixtureUnchanged() }, {})) {
        throw new Error('The fixture home changed since it was checked: no removal');
      }
      const removal = await win.webContents.executeJavaScript(REMOVAL_CHECKS) as RemovalSmoke;
      removalOk = logChecks('REMOVAL', {
        removedStatus: removal.removedStatus === 'moved',
        heldBytes: removal.heldBytes > 0,
        noAbsolutePath: !removal.leaksAbsolutePath,
        purgeRefused: removal.purgeRefused,
        restored: removal.restored === 1,
        // The exclusion checks before it logged one refused request ("skip") for a hidden item;
        // the two refused purges (no typed word, a selection that is not valid) are "abort" lines.
        historyEvents: removal.historyEvents === 'skip,request,quarantine,abort,abort,restore',
        badRequestRefused: removal.badRequestRefused,
        reviewUnconfirmed: removal.reviewUnconfirmed === '',
        unknownPermanent: removal.unknownPermanent === '',
        safeConfirmedQuarantine: removal.safeConfirmedQuarantine === 'moved',
        reviewConfirmed: removal.reviewConfirmed === '',
        safePermanent: removal.safePermanent === 'deleted',
        commandBundled: removal.commandBundled === 'A tool command runs only on its own',
        permanentUnticked: removal.permanentUnticked === 'Deleting for good needs the "cannot be undone" confirmation',
        safeTrash: removal.safeTrash === 'trashed',
        reviewTrash: removal.reviewTrash === 'trashed',
        appUnconfirmed: removal.appUnconfirmed === 'kept',
        appRemoved: removal.appRemoved === 'trashed',
        statsFreed: removal.statsFreedOk,
        statsHeld: removal.statsHeldOk,
        statsRestored: removal.statsRestored === 2,
        statsByList: removal.statsByList === 'safe',
        statsTrash: removal.statsTrashOk,
        statsBandShown: removal.statsBandShown,
        listUi: listOk,
        heldSpaceBefore: heldBeforeOk,
        exclusions: exclusionsOk,
        group: removal.group === '2/2/2/2',
      }, removal);
      if (removalOk) {
        const held = await win.webContents.executeJavaScript(HELD_SPACE_CHECKS) as HeldSpaceSmoke;
        removalOk = logChecks('HELD SPACE AFTER', {
          trashItems: held.trashItems === 3,
          trashBytes: held.trashBytes > 0,
          trashLine: held.trashLine.startsWith('In the Trash'),
          trashTitle: held.trashTitle.startsWith('3 items in your Trash.'),
          quarantineEmpty: held.quarantineBytes === 0,
          noQuarantineLine: held.quarantineLine === '',
          openTrashRefused: !held.openTrash,
          noAbsolutePath: !held.leaksAbsolutePath,
        }, held);
      }
      if (removalOk && !logChecks('FIXTURE BEFORE PURGE', { fixtureUnchanged: options.fixtureUnchanged() }, {})) {
        throw new Error('The fixture home changed since it was checked: no purge');
      }
      if (removalOk) {
        await win.webContents.executeJavaScript(QUARANTINE_UI_OPEN);
        if (options.screenshotDir !== undefined) {
          await captureQuarantineScreens(win, options.screenshotDir);
        }
        const q = await win.webContents.executeJavaScript(QUARANTINE_UI_FINISH) as QuarantineUiSmoke;
        removalOk = logChecks('QUARANTINE UI', {
          movedCount: q.movedCount === 2,
          closedAtStart: q.closedAtStart,
          openedShowItems: q.openedShowItems,
          openAfterPurge: q.openAfterPurge,
          tickedAtStart: q.tickedAtStart === 0,
          tickedByAll: q.tickedByAll >= 2,
          tickedAfterClear: q.tickedAfterClear === 0,
          masterMixed: q.masterMixed,
          secondUnticked: q.secondUnticked,
          dialogFocus: q.dialogFocus === 'inert,focus,escape,return',
          progressShown: q.progressShown,
          progressPhases: q.progressPhases === 'checking,moving,deleting',
          progressNoPath: !q.progressLeaksPath,
          diskAfterPurge: q.diskAfterPurge,
          sidebarDisk: q.sidebarDisk.includes(' free of '),
          purgeTitle: q.purgeTitle === '1 item deleted for good',
          statesAfterPurge: q.statesAfterPurge === 'moved,purged',
          statesAfterRestore: q.statesAfterRestore === 'purged,restored',
          heldShown: q.heldShown,
          heldLineText: q.heldLineText.startsWith('In quarantine'),
          heldLineOpened: q.heldLineOpened,
          heldPushed: q.heldPushed,
          heldGone: q.heldGone,
        }, q);
      }
      // Last, because the refused removal it asks for adds a line to History.
      const system = await win.webContents.executeJavaScript(SYSTEM_UI_CHECKS) as SystemUiSmoke;
      const systemOk = logChecks('SYSTEM UI', {
        rows: system.rows.includes('Old logs in /private/var/log · 2 files'),
        noCheckboxes: system.checkboxes === 0,
        noFooter: system.footer === 0,
        heading: system.heading === 'System',
        displayPath: system.displayPath === '~/SystemRoot/private/var/log/system.log.0.gz',
        reportOnly: system.removal === 'report',
        removalRefused: system.refused === 'skipped: It is shown only; you remove it yourself',
      }, system);
      removalOk = removalOk && systemOk;
    }
    if (ok && removalOk && options.screenshotDir !== undefined) {
      // With the fixture home, only the statistics are worth a picture; the real home gets them all.
      const themes = fixtureChecks
        ? await captureStatsScreens(win, options.screenshotDir)
        : await captureScreens(win, options.screenshotDir);
      console.log(`SMOKE screenshots (${themes.join(', ')}) saved to ${options.screenshotDir}`);
    }
    clearTimeout(timeout);
    app.exit(ok && removalOk ? 0 : 1);
  } catch (error: unknown) {
    console.error('SMOKE FAIL', error);
    app.exit(1);
  }
}
