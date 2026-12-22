// Smoke checks for "Never suggest this" and the Large folders view, fixture home only. They run
// in the page between the list checks and the removal checks, and leave no exclusion behind.
import path from 'node:path';

import { APP_USER_DATA_FOLDER, readExclusions } from '@mac-cleaner/core';
import { app } from 'electron';
import type { BrowserWindow } from 'electron';

import { PAGE_HELPERS } from './pageChecks.ts';
import { logChecks } from './verdict.ts';

/** Hides items in the window and through the bridge; returns with three exclusions set. */
const EXCLUDE = (home: string): string => `(async () => {
  ${PAGE_HELPERS}
  // In the window: hide the npm cache from its details, see the notice, undo it.
  nav('Safe to remove');
  await until(() => rowWith('~/.npm/_cacache') !== undefined);
  rowWith('~/.npm/_cacache').click();
  await until(() => document.querySelector('[data-testid="exclude-item"]') !== null);
  document.querySelector('[data-testid="exclude-item"]').click();
  const noticeShown = await until(() => document.querySelector('[data-testid="hidden-notice"]') !== null);
  const goneFromList = await until(() => rowWith('~/.npm/_cacache') === undefined);
  const hiddenNote = document.querySelector('[data-testid="hidden-note"]') !== null;
  document.querySelector('[data-testid="hidden-undo"]').click();
  const backAfterUndo = await until(() => rowWith('~/.npm/_cacache') !== undefined);

  // Through the bridge: one item, one project (group), one rule.
  const scan = await window.macCleaner.scan();
  const npm = scan.report.findings.find((f) => f.displayPath === '~/.npm/_cacache');
  const group = scan.report.findings.find((f) => f.group && f.group.id.endsWith('#workspace/old-app')).group.id;
  const dmg = scan.report.findings.find((f) => f.displayPath === '~/Downloads/Old-Installer.dmg');
  await window.macCleaner.addExclusion({ kind: 'finding', id: npm.id });
  await window.macCleaner.addExclusion({ kind: 'group', id: group });
  const change = await window.macCleaner.addExclusion({ kind: 'rule', id: dmg.ruleId });
  const shown = change.report.findings.map((f) => f.displayPath);
  const removeHidden = await window.macCleaner.remove({ findingIds: [npm.id], mode: 'quarantine' });
  let unknownRefused = false;
  try {
    await window.macCleaner.addExclusion({ kind: 'finding', id: 'no-such-finding' });
  } catch {
    unknownRefused = true;
  }
  let badRefused = false;
  try {
    await window.macCleaner.addExclusion({ kind: 'everything', id: npm.id });
  } catch {
    badRefused = true;
  }
  return {
    noticeShown, goneFromList, hiddenNote, backAfterUndo, unknownRefused, badRefused,
    hiddenCounts: change.report.hidden.map((h) => h.list + ':' + h.items).sort().join(','),
    stillShown: shown.includes('~/.npm/_cacache') || shown.includes('~/workspace/old-app/node_modules') || shown.includes('~/Downloads/Old-Installer.dmg'),
    exclusions: change.exclusions.length,
    removedHidden: removeHidden.items.filter((i) => i.status !== 'skipped' && i.status !== 'failed').length,
    revealHidden: await window.macCleaner.revealFinding(npm.id),
    leaksAbsolutePath: JSON.stringify(change).includes(${JSON.stringify(home)}),
  };
})()`;

/** Settings lists them with undo; all are undone there, so none are left. */
const SHOW_SETTINGS = `(async () => {
  ${PAGE_HELPERS}
  nav('Settings');
  const listed = await until(() => document.querySelectorAll('[data-testid="unexclude"]').length === 3);
  document.querySelector('[data-testid="exclusions"]')?.scrollIntoView();
  return listed;
})()`;

const UNDO = `(async () => {
  ${PAGE_HELPERS}
  const listed = document.querySelectorAll('[data-testid="unexclude"]').length === 3;
  document.querySelector('[data-testid="unexclude"]').click();
  const oneUndone = await until(() => document.querySelectorAll('[data-testid="unexclude"]').length === 2);
  // The rest through the window too, so its lists and Large folders see them back.
  for (let left = 2; left > 0; left -= 1) {
    document.querySelector('[data-testid="unexclude"]').click();
    await until(() => document.querySelectorAll('[data-testid="unexclude"]').length === left - 1);
  }
  const scan = await window.macCleaner.scan();
  return {
    listed, oneUndone,
    left: (await window.macCleaner.exclusions()).length,
    npmBack: scan.report.findings.some((f) => f.displayPath === '~/.npm/_cacache'),
  };
})()`;

/** The Large folders view through the bridge, then in the window up to a finding link. */
const LARGE = (home: string): string => `(async () => {
  ${PAGE_HELPERS}
  const open = async (id) => {
    const r = await window.macCleaner.largeFolders(id, false);
    if (r.status !== 'done') throw new Error('large folders: ' + JSON.stringify(r));
    return r.view;
  };
  const first = await window.macCleaner.largeFolders(null, true);
  if (first.status !== 'done') return { status: first.status };
  const homeView = first.view;
  const child = (view, name) => view.children.find((c) => c.name === name);
  const workspace = await open(child(homeView, 'workspace').id);
  const oldApp = await open(child(workspace, 'old-app').id);
  const library = await open(child(homeView, 'Library').id);
  const pictures = await open(child(homeView, 'Pictures').id);
  const everything = JSON.stringify([homeView, workspace, oldApp, library, pictures]);
  // In the window: measure, open workspace › old-app, follow the link to the finding.
  nav('Large folders');
  await until(() => document.querySelector('[data-testid="large-measure"]') !== null);
  document.querySelector('[data-testid="large-measure"]').click();
  const rows = await until(() => rowWith('workspace') !== undefined, 20000);
  rowWith('workspace').click();
  await until(() => rowWith('old-app') !== undefined);
  rowWith('old-app').click();
  const linked = await until(() => document.querySelector('[data-testid="large-finding"]') !== null);
  return {
    status: 'done',
    names: homeView.children.map((c) => c.name).sort().join(','),
    sorted: homeView.children.every((c, i, all) => i === 0 || all[i - 1].bytes >= c.bytes),
    // Every measured folder has both dates; closed and synced ones, which are not measured, have none.
    dated: homeView.children.every((c) => (c.access === 'closed' || c.access === 'synced'
      ? c.created === null
      : c.created !== null && c.newestChange !== null)),
    trail: oldApp.trail.map((t) => t.name).join('/'),
    nodeModulesFinding: child(oldApp, 'node_modules')?.finding?.list ?? 'none',
    workspaceCovered: child(homeView, 'workspace').covered.items,
    mail: child(library, 'Mail')?.access ?? 'missing',
    photos: (child(pictures, 'Fixture.photoslibrary')?.access ?? 'missing') + ':' + String(child(pictures, 'Fixture.photoslibrary')?.bytes > 0),
    leaksAbsolutePath: everything.includes(${JSON.stringify(home)}),
    windowRows: rows,
    windowLinked: linked,
  };
})()`;

const FOLLOW_LINK = `(async () => {
  ${PAGE_HELPERS}
  document.querySelector('[data-testid="large-finding"]')?.click();
  await until(() => document.querySelector('.toolbar h1')?.textContent === 'Needs review');
  return document.querySelector('.toolbar h1')?.textContent ?? '';
})()`;

interface ExcludeSmoke {
  noticeShown: boolean;
  goneFromList: boolean;
  hiddenNote: boolean;
  backAfterUndo: boolean;
  unknownRefused: boolean;
  badRefused: boolean;
  hiddenCounts: string;
  stillShown: boolean;
  exclusions: number;
  removedHidden: number;
  revealHidden: boolean;
  leaksAbsolutePath: boolean;
}

interface UndoSmoke {
  listed: boolean;
  oneUndone: boolean;
  left: number;
  npmBack: boolean;
}

/** The Large folders check; only `status` when the first measurement did not finish. */
interface LargeSmoke {
  status: string;
  names?: string;
  sorted?: boolean;
  /** Every measured folder has both dates; closed and synced ones have none. */
  dated?: boolean;
  trail?: string;
  nodeModulesFinding?: string;
  workspaceCovered?: number;
  mail?: string;
  photos?: string;
  leaksAbsolutePath?: boolean;
  windowRows?: boolean;
  windowLinked?: boolean;
  windowOpenedFinding?: string;
}

/** Runs the checks; true when all pass. Logs one line per part, like the other smoke checks. */
export async function runExclusionAndLargeFolderChecks(
  win: BrowserWindow,
  home: string,
  /** Saves a screenshot of the window, for a visual check (fixture screenshot runs). */
  shot: (name: string) => Promise<void>,
): Promise<boolean> {
  const excluded = await win.webContents.executeJavaScript(EXCLUDE(home)) as ExcludeSmoke;
  // The command line reads the same file: it sees the three exclusions the window set.
  const read = await readExclusions(home);
  const cliSees = read.ok ? read.exclusions.length : -1;
  // Settings and Electron's userData share the home's Mac Cleaner folder (runMode.ts); Chromium's
  // session data is a new folder of this start inside it. In this run that is the fixture home's,
  // so the test writes nothing into the real home's Application Support.
  const fixtureData = path.join(home, APP_USER_DATA_FOLDER);
  const sessionData = app.getPath('sessionData');
  const userDataOk = app.getPath('userData') === fixtureData
    && path.dirname(sessionData) === fixtureData && /^Session-[0-9a-f]{16}$/.test(path.basename(sessionData));
  const exclusionsOk = logChecks('EXCLUSIONS', {
    noticeShown: excluded.noticeShown,
    goneFromList: excluded.goneFromList,
    hiddenNote: excluded.hiddenNote,
    backAfterUndo: excluded.backAfterUndo,
    unknownRefused: excluded.unknownRefused,
    badRefused: excluded.badRefused,
    notStillShown: !excluded.stillShown,
    exclusions: excluded.exclusions === 3,
    hiddenCounts: excluded.hiddenCounts === 'review:3,safe:1',
    removedHidden: excluded.removedHidden === 0,
    revealHiddenRefused: !excluded.revealHidden,
    noAbsolutePath: !excluded.leaksAbsolutePath,
    cliSees: cliSees === 3,
    userData: userDataOk,
  }, { ...excluded, cliSees, userDataOk });
  await win.webContents.executeJavaScript(SHOW_SETTINGS);
  await shot('settings-never-suggested');
  const undone = await win.webContents.executeJavaScript(UNDO) as UndoSmoke;
  const undoOk = logChecks('EXCLUSIONS UNDO', {
    listed: undone.listed,
    oneUndone: undone.oneUndone,
    noneLeft: undone.left === 0,
    npmBack: undone.npmBack,
  }, undone);
  const large = await win.webContents.executeJavaScript(LARGE(home)) as LargeSmoke;
  await shot('large-folders');
  large.windowOpenedFinding = await win.webContents.executeJavaScript(FOLLOW_LINK) as string;
  const largeOk = logChecks('LARGE FOLDERS', {
    done: large.status === 'done',
    names: large.names !== undefined && large.names.includes('workspace') && large.names.includes('Library'),
    sorted: large.sorted === true,
    dated: large.dated === true,
    trail: large.trail === 'Home/workspace',
    nodeModulesFinding: large.nodeModulesFinding === 'review',
    workspaceCovered: (large.workspaceCovered ?? 0) >= 3,
    mailClosed: large.mail === 'closed',
    photosSizeOnly: large.photos === 'size-only:true',
    noAbsolutePath: large.leaksAbsolutePath === false,
    windowRows: large.windowRows === true,
    windowLinked: large.windowLinked === true,
    windowOpenedFinding: large.windowOpenedFinding === 'Needs review',
  }, large);
  return exclusionsOk && undoOk && largeOk;
}
