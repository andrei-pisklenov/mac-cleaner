// The smoke test's scripts that run inside the page (executeJavaScript) and the shapes of their
// results. They use only the public bridge (window.macCleaner) and the rendered page.
import type { AppInfo } from '../../shared/api.ts';

/**
 * Helpers every page script starts with: `sleep`, `until` (polls a test, false after `ms`), `nav`
 * (opens a sidebar page by its label), `rowWith` (the first list row whose text contains `text`)
 * and `typeInto` (types into an input).
 */
export const PAGE_HELPERS = `
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (test, ms = 10000) => {
    const started = Date.now();
    while (!test()) {
      if (Date.now() - started > ms) return false;
      await sleep(50);
    }
    return true;
  };
  const nav = (label) => [...document.querySelectorAll('nav.side button')].find((b) => b.textContent.includes(label))?.click();
  const rowWith = (text) => [...document.querySelectorAll('button.row')].find((b) => b.textContent.includes(text));
  // Sets an input's value the way typing does, so React sees the change.
  const typeInto = (input, text) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
`;

/** Runs inside the page: waits for the app to render, then uses only the public bridge. */
export function bridgeChecks(home: string): string {
  return `(async () => {${PAGE_HELPERS}
  if (!(await until(() => document.querySelector('[data-testid="app-ready"]') !== null))) {
    throw new Error('Renderer did not render');
  }
  const progress = [];
  const stop = window.macCleaner.onScanProgress((p) => progress.push(p));
  const result = await window.macCleaner.scan();
  stop();
  return {
    title: document.title,
    nodeInWindow: typeof window.require !== 'undefined' || typeof window.process !== 'undefined',
    info: await window.macCleaner.info(),
    scanStatus: result.status,
    findings: result.status === 'done' ? result.report.findings.map((f) => f.displayPath ?? f.title) : [],
    customFindings: result.status === 'done' ? result.report.findings.filter((f) => f.custom).map((f) => f.displayPath ?? f.title) : [],
    apps: result.status === 'done' ? result.report.apps.map((a) => a.name) : [],
    groups: result.status === 'done'
      ? [...new Set(result.report.findings.filter((f) => f.group).map((f) => f.group.id))]
      : [],
    // Every item of the fake home has both dates (Created, Updated).
    undatedItems: result.status === 'done'
      ? result.report.findings.filter((f) => (f.displayPath ?? '').startsWith('~/') && (f.created === null || f.newestChange === null)).map((f) => f.displayPath)
      : [],
    leaksAbsolutePath: JSON.stringify(result).includes(${JSON.stringify(home)}),
    progressEvents: progress.length,
    revealUnknown: await window.macCleaner.revealFinding('no-such-finding'),
    openForeignUrl: await window.macCleaner.openSource('https://example.com/not-a-rule-source'),
  };
})()`;
}

/**
 * Runs inside the page, only with the fixture home: remove the fixture's npm cache through the
 * bridge, check quarantine and history, refuse a purge without "delete", restore it.
 */
export const REMOVAL_CHECKS = `(async () => {${PAGE_HELPERS}
  const done = (r) => r.items.filter((i) => i.status !== 'skipped' && i.status !== 'failed').map((i) => i.status).join(',');
  let scan = await window.macCleaner.scan();
  const find = (p) => scan.report.findings.find((f) => f.displayPath === p);
  // 1. A Safe item to quarantine, a refused purge, a restore.
  const removed = await window.macCleaner.remove({ findingIds: [find('~/.npm/_cacache').id], mode: 'quarantine' });
  const quarantine = await window.macCleaner.quarantine();
  const runId = removed.runId;
  const refusedPurge = await window.macCleaner.purge([{ runId, items: [1] }], 'yes');
  const badSelection = await window.macCleaner.purge([{ runId, items: [] }], 'delete');
  const restored = await window.macCleaner.restore(runId);
  const history = await window.macCleaner.history();
  const badRequest = await window.macCleaner.remove({ findingIds: 'not a list', mode: 'quarantine' });
  // 2. Delete for good: the button decides; only Safe items, never Needs review ones.
  scan = await window.macCleaner.scan();
  const npmId = find('~/.npm/_cacache').id;
  const dmgId = find('~/Downloads/Old-Installer.dmg').id;
  const reviewUnconfirmed = await window.macCleaner.remove({ findingIds: [dmgId], mode: 'quarantine' });
  const unknownPermanent = await window.macCleaner.remove({ findingIds: ['safe:nope'], mode: 'permanent', irreversible: true });
  const permanentUnticked = await window.macCleaner.remove({ findingIds: [npmId], mode: 'permanent' });
  const safeConfirmedQuarantine = await window.macCleaner.remove({ findingIds: [npmId], mode: 'quarantine' });
  await window.macCleaner.restore(safeConfirmedQuarantine.runId);
  scan = await window.macCleaner.scan();
  const reviewConfirmed = await window.macCleaner.remove({
    findingIds: [dmgId], mode: 'permanent', irreversible: true, confirmation: { typed: 'delete', acknowledged: [dmgId] },
  });
  const safePermanent = await window.macCleaner.remove({ findingIds: [find('~/.npm/_cacache').id], mode: 'permanent', irreversible: true });
  // A tool command never rides along with other items.
  const commandBundled = await window.macCleaner.remove({ findingIds: [dmgId, 'safe:nope'], mode: 'permanent', runCommands: ['safe:nope'] });
  // 3. Move to Trash (the smoke test's stand-in Trash inside the fake home).
  scan = await window.macCleaner.scan();
  const safeTrash = await window.macCleaner.remove({ findingIds: [find('~/Library/Caches/pip').id], mode: 'trash' });
  const reviewTrash = await window.macCleaner.remove({
    findingIds: [dmgId], mode: 'trash', confirmation: { typed: 'delete', acknowledged: [dmgId] },
  });
  // 4. A whole app (Fixture.app in the fake home's Applications, to the stand-in Trash).
  const fixtureApp = scan.report.apps.find((a) => a.name === 'Fixture');
  const appUnconfirmed = await window.macCleaner.removeApp({ appId: fixtureApp.id, parts: [], typed: 'yes', acknowledged: true });
  const appRemoved = await window.macCleaner.removeApp({ appId: fixtureApp.id, parts: [], typed: 'delete', acknowledged: true });
  // 5. Statistics: the permanent npm item is freed; nothing is held (the quarantined item was restored);
  // pip, the installer and Fixture.app went to the Trash; the two restores count for nothing.
  const finalQuarantine = await window.macCleaner.quarantine();
  const stats = await window.macCleaner.stats();
  const bytesOf = (r, status) => r.items.filter((i) => i.status === status).reduce((s, i) => s + i.bytes, 0);
  [...document.querySelectorAll('button')].find((b) => b.textContent.includes('History'))?.click();
  await until(() => document.querySelector('.stats-band') !== null, 5000);
  // 6. After the statistics: a project's two node_modules folders (one group) to quarantine, seen as one group, restored together.
  const groupIds = scan.report.findings.filter((f) => f.group && f.group.id.endsWith('#workspace/old-app')).map((f) => f.id);
  const groupRemoved = await window.macCleaner.remove({
    findingIds: groupIds, mode: 'quarantine', confirmation: { typed: 'delete', acknowledged: groupIds },
  });
  const groupRun = (await window.macCleaner.quarantine()).runs.find((r) => r.runId === groupRemoved.runId);
  const groupHistory = (await window.macCleaner.history()).filter((e) => e.runId === groupRemoved.runId && e.group);
  const groupRestored = groupRun ? await window.macCleaner.restore(groupRun.runId, groupRun.items.map((i) => i.n)) : null;
  const everything = JSON.stringify([quarantine, finalQuarantine, await window.macCleaner.history(), stats,
    groupRemoved, removed, restored, reviewUnconfirmed, unknownPermanent, reviewConfirmed, safePermanent, commandBundled, safeTrash, reviewTrash,
    appUnconfirmed, appRemoved]);
  return {
    removedStatus: done(removed),
    heldBytes: quarantine.heldBytes,
    leaksAbsolutePath: everything.includes('/Users/') || everything.includes('/private/') || everything.includes('/var/folders/'),
    purgeRefused: refusedPurge.purged === 0 && badSelection.purged === 0 && badSelection.skipped[0] === 'The request was not valid',
    restored: restored.restored,
    historyEvents: history.map((e) => e.event).reverse().join(','),
    badRequestRefused: badRequest.aborted !== null,
    reviewUnconfirmed: done(reviewUnconfirmed),
    unknownPermanent: done(unknownPermanent),
    safeConfirmedQuarantine: done(safeConfirmedQuarantine),
    reviewConfirmed: done(reviewConfirmed),
    safePermanent: done(safePermanent),
    commandBundled: commandBundled.aborted ?? 'not refused',
    permanentUnticked: permanentUnticked.aborted ?? 'not refused',
    safeTrash: done(safeTrash),
    reviewTrash: done(reviewTrash),
    appUnconfirmed: appUnconfirmed.app,
    appRemoved: appRemoved.app + (appRemoved.aborted ? ': ' + appRemoved.aborted : ''),
    statsFreedOk: stats.freed.allTime.items === 1 && stats.freed.allTime.bytes === bytesOf(safePermanent, 'deleted')
      && stats.freed.allTime.bytes > 0 && stats.freed.thisMonth.bytes === stats.freed.allTime.bytes,
    statsHeldOk: stats.held.items === 0 && stats.held.bytes === finalQuarantine.heldBytes,
    statsTrashOk: stats.trash.allTime.items === 3 && stats.trash.thisMonth.items === 3
      && stats.trash.allTime.bytes > bytesOf(safeTrash, 'trashed') + bytesOf(reviewTrash, 'trashed'),
    statsRestored: stats.restored.items,
    statsByList: stats.byList.map((l) => l.list).join(','),
    statsBandShown: document.querySelector('.stats-band') !== null,
    // Moved, recorded with the group in Quarantine and History, restored: "2/2/2/2".
    group: [done(groupRemoved).split(',').filter((x) => x === 'moved').length,
      groupRun ? groupRun.items.filter((i) => i.group && i.group.title === 'node_modules of old-app').length : 0,
      groupHistory.length, groupRestored ? groupRestored.restored : 0].join('/'),
  };
})()`;

/**
 * Runs inside the page after REMOVAL_CHECKS, fixture home only: two inactive projects' node_modules
 * go to quarantine, then Quarantine is used like a user would: nothing is ticked at first, the
 * master checkbox ticks and clears all, one ticked item is deleted for good with progress shown,
 * and the other is restored from the footer. Every run starts closed; the script opens them to
 * reach the items, and the opened runs stay open when the purge reloads the list.
 */
const QUARANTINE_UI_HELPERS = `${PAGE_HELPERS}
  const boxes = () => [...document.querySelectorAll('[data-testid="quarantine-item"]')];
  const ticked = () => boxes().filter((b) => b.checked).length;
  const toggles = () => [...document.querySelectorAll('[data-testid="quarantine-run-toggle"]')];
  const openAll = async () => {
    for (const t of toggles()) {
      if (t.getAttribute('aria-expanded') === 'false') t.click();
    }
    await sleep(50);
  };
`;

/** Stage 1: up to the purge dialog with "delete" typed, so a screenshot can show it. */
export const QUARANTINE_UI_OPEN = `(async () => {${QUARANTINE_UI_HELPERS}
  const scan = await window.macCleaner.scan();
  const ids = scan.report.findings
    .filter((f) => f.displayPath === '~/workspace/old-app/node_modules' || f.displayPath === '~/workspace/old-tool/node_modules')
    .map((f) => f.id);
  const events = [];
  const heldPushes = [];
  const stopHeld = window.macCleaner.onHeldSpace((h) => { heldPushes.push(h); });
  const stopRemoveEvents = window.macCleaner.onRemovalProgress((p) => { events.push(p); });
  const moved = await window.macCleaner.remove({ findingIds: ids, mode: 'quarantine', confirmation: { typed: 'delete', acknowledged: ids } });
  stopRemoveEvents();
  // The sidebar's quarantine line follows the removal on its own and opens the Quarantine page.
  [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Overview'))?.click();
  const heldLine = () => document.querySelector('[data-testid="held-quarantine"]');
  const heldShown = await until(() => heldLine() !== null);
  stopHeld();
  const heldLineText = heldLine()?.textContent ?? '';
  heldLine()?.click();
  const heldLineOpened = await until(() => toggles().length >= 1, 5000);
  if (!heldLineOpened) {
    [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Quarantine'))?.click();
    await until(() => toggles().length >= 1);
  }
  // Every run starts closed: no item tick box shows until a run is opened.
  const closedAtStart = toggles().length >= 1 && boxes().length === 0
    && toggles().every((t) => t.getAttribute('aria-expanded') === 'false');
  await openAll();
  await until(() => boxes().length >= 2);
  const openedShowItems = boxes().length >= 2
    && toggles().every((t) => t.getAttribute('aria-expanded') === 'true');
  const tickedAtStart = ticked();
  const all = document.querySelector('[data-testid="select-all"]');
  all.click();
  await sleep(50);
  const tickedByAll = ticked();
  all.click();
  await sleep(50);
  const tickedAfterClear = ticked();
  const run = [...document.querySelectorAll('[data-testid="quarantine-run"]')]
    .find((r) => r.querySelectorAll('[data-testid="quarantine-item"]').length === 2);
  const [first, second] = run.querySelectorAll('[data-testid="quarantine-item"]');
  first.click();
  await sleep(50);
  const masterMixed = all.indeterminate;
  const secondUnticked = second !== undefined && !second.checked;
  window.__quarantineSmoke = {
    runId: moved.runId,
    movedCount: moved.items.filter((i) => i.status === 'moved').length,
    closedAtStart,
    openedShowItems,
    tickedAtStart,
    tickedByAll,
    tickedAfterClear,
    masterMixed,
    secondUnticked,
    events,
    heldShown,
    heldLineText,
    heldLineOpened,
    heldPushed: heldPushes.some((h) => h.quarantineBytes > 0),
  };
  // The dialog's keyboard handling: the app behind is inert, focus is inside, Escape closes it and
  // focus returns to the button that opened it. Then it opens again for the checks below.
  const purgeButton = document.querySelector('[data-testid="purge-selected"]');
  const dialog = () => document.querySelector('[role="dialog"]');
  const rootInert = () => document.getElementById('root').inert === true;
  purgeButton.focus();
  purgeButton.click();
  await until(() => document.querySelector('[data-testid="purge-typed"]') !== null);
  const focus = [];
  if (rootInert()) focus.push('inert');
  if (dialog()?.contains(document.activeElement)) focus.push('focus');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await until(() => dialog() === null);
  if (dialog() === null && !rootInert()) focus.push('escape');
  if (document.activeElement === purgeButton) focus.push('return');
  window.__quarantineSmoke.dialogFocus = focus.join(',');
  purgeButton.click();
  await until(() => document.querySelector('[data-testid="purge-typed"]') !== null);
  typeInto(document.querySelector('[data-testid="purge-typed"]'), 'delete');
  await sleep(50);
  return true;
})()`;

/** Stage 2: confirm the purge, then restore the other item from the footer. */
export const QUARANTINE_UI_FINISH = `(async () => {${QUARANTINE_UI_HELPERS}
  const earlier = window.__quarantineSmoke;
  // The working step can be brief on a tiny fixture: watch for the progress bar to appear at all.
  let progressShown = false;
  const observer = new MutationObserver(() => {
    progressShown ||= document.querySelector('[role="progressbar"]') !== null;
  });
  observer.observe(document.body, { childList: true, subtree: true });
  const stopPurgeEvents = window.macCleaner.onRemovalProgress((p) => { earlier.events.push(p); });
  // Fresh disk numbers must follow the purge without reopening the app: one read right away and a
  // late one. The fixture is tiny and the temp volume busy, so only the pushes are checked, not
  // that free space grew. First let the late read of the earlier removal pass.
  await sleep(2500);
  const diskPushes = [];
  const stopDisk = window.macCleaner.onDiskSpace((d) => { diskPushes.push(d); });
  document.querySelector('[data-testid="confirm-purge"]').click();
  await until(() => document.querySelector('[data-testid="purge-done"]') !== null);
  observer.disconnect();
  stopPurgeEvents();
  await until(() => diskPushes.length >= 2, 8000);
  stopDisk();
  const sidebarDisk = document.querySelector('[data-testid="disk-space"]')?.textContent ?? '';
  const purgeTitle = document.querySelector('#purge-title')?.textContent ?? '';
  document.querySelector('[data-testid="purge-done"]').click();
  await sleep(300);
  const afterPurge = (await window.macCleaner.quarantine()).runs.find((r) => r.runId === earlier.runId);
  // The other item: tick it, Restore from the footer. Its run is still open after the reload.
  const leftRun = () => [...document.querySelectorAll('[data-testid="quarantine-run"]')]
    .find((r) => r.textContent.includes('old-'));
  const openAfterPurge = await until(() => leftRun()?.querySelector('[data-testid="quarantine-item"]') != null, 5000)
    && leftRun().querySelector('[data-testid="quarantine-run-toggle"]').getAttribute('aria-expanded') === 'true';
  const left = leftRun()?.querySelector('[data-testid="quarantine-item"]');
  left?.click();
  await sleep(50);
  document.querySelector('[data-testid="restore-selected"]').click();
  await until(() => document.querySelector('.banner.info')?.textContent.includes('restored'));
  const afterRestore = (await window.macCleaner.quarantine()).runs.find((r) => r.runId === earlier.runId);
  return {
    movedCount: earlier.movedCount,
    closedAtStart: earlier.closedAtStart,
    openedShowItems: earlier.openedShowItems,
    openAfterPurge,
    tickedAtStart: earlier.tickedAtStart,
    tickedByAll: earlier.tickedByAll,
    tickedAfterClear: earlier.tickedAfterClear,
    masterMixed: earlier.masterMixed,
    secondUnticked: earlier.secondUnticked,
    dialogFocus: earlier.dialogFocus,
    progressShown,
    progressPhases: [...new Set(earlier.events.map((e) => e.phase))].join(','),
    progressLeaksPath: JSON.stringify(earlier.events).includes('/Users/') || JSON.stringify(earlier.events).includes('/private/'),
    diskAfterPurge: diskPushes.length === 2
      && diskPushes.every((d) => Object.keys(d).sort().join(',') === 'freeBytes,totalBytes'
        && Number.isFinite(d.freeBytes) && d.totalBytes > 0 && d.freeBytes <= d.totalBytes),
    sidebarDisk,
    purgeTitle,
    statesAfterPurge: afterPurge.items.map((i) => i.state).sort().join(','),
    statesAfterRestore: afterRestore.items.map((i) => i.state).sort().join(','),
    heldShown: earlier.heldShown,
    heldLineText: earlier.heldLineText,
    heldLineOpened: earlier.heldLineOpened,
    heldPushed: earlier.heldPushed,
    // One item purged, the other restored: nothing is held, so the line goes away again.
    heldGone: await until(() => document.querySelector('[data-testid="held-quarantine"]') === null),
  };
})()`;

/**
 * Fixture home only: the Trash and quarantine lines under "Your disk". Before the removals neither
 * shows (the fixture has no Trash and an empty quarantine). After them the stand-in Trash holds
 * pip, the installer and Fixture.app, so the Trash line shows; quarantine is empty again (its
 * items were restored), so its line does not. Opening the Trash in Finder is refused in a smoke
 * run, which must never take focus.
 */
export const HELD_SPACE_CHECKS = `(async () => {${PAGE_HELPERS}
  const line = (name) => document.querySelector('[data-testid="held-' + name + '"]');
  const held = await window.macCleaner.heldSpace();
  const trashShown = await until(() => line('trash') !== null, held.trash !== null && held.trash.items > 0 ? 10000 : 300);
  return {
    trashItems: held.trash === null ? -1 : held.trash.items,
    trashBytes: held.trash === null ? -1 : held.trash.bytes,
    quarantineBytes: held.quarantineBytes,
    trashLine: trashShown ? line('trash').textContent : '',
    trashTitle: trashShown ? line('trash').title : '',
    quarantineLine: line('quarantine')?.textContent ?? '',
    openTrash: await window.macCleaner.openTrash(),
    leaksAbsolutePath: JSON.stringify(held).includes('/Users/') || JSON.stringify(held).includes('/private/'),
  };
})()`;

/**
 * Fixture home only, before the removal checks: the Safe list, opened before any scan through the
 * UI, offers a scan; started there, it shows its progress and Stop on that list, and the list fills
 * in. Then its select-all checkbox (Safe items start ticked) clears and ticks every row; no Select
 * all or Select none button is left in the footer. Its Ready section closes and opens again.
 */
export const LIST_UI_CHECKS = `(async () => {${PAGE_HELPERS}
  const started = Date.now();
  // Apps and folders is its own page: it offers the scan too.
  nav('Apps and folders');
  // Wait for the page itself: with --fixture-screenshots the Safe list's scan button is already shown.
  await until(() => document.querySelector('h1')?.textContent === 'Apps and folders'
    && document.querySelector('[data-testid="list-scan-button"]') !== null, 5000);
  const appsOffersScan = document.querySelector('h1')?.textContent === 'Apps and folders'
    && document.querySelector('[data-testid="list-scan-button"]') !== null;
  nav('Safe to remove');
  while (document.querySelector('h1')?.textContent !== 'Safe to remove' && Date.now() - started < 5000) await sleep(50);
  const emptyText = document.querySelector('[data-testid="list-empty"]')?.textContent ?? '';
  const toolbarBefore = document.querySelector('[data-testid="list-scan-again"]')?.textContent ?? '';
  // The fixture scan is quick: watch for the progress card and Stop instead of polling for them.
  const seen = { progress: false, stop: false };
  const observer = new MutationObserver(() => {
    // On the Safe list itself, not the Overview.
    seen.progress ||= document.querySelector('[data-testid="scan-progress"]') !== null
      && document.querySelector('h1')?.textContent === 'Safe to remove';
    seen.stop ||= document.querySelector('[data-testid="scan-stop"]') !== null;
  });
  observer.observe(document.body, { childList: true, subtree: true });
  document.querySelector('[data-testid="list-scan-button"]')?.click();
  while (!document.querySelector('[data-testid="select-all"]') && Date.now() - started < 125000) await sleep(50);
  observer.disconnect();
  const all = document.querySelector('[data-testid="select-all"]');
  const rows = () => [...document.querySelectorAll('.row-wrap input[type="checkbox"]')];
  const tickedAtStart = rows().filter((b) => b.checked).length;
  all?.click();
  await sleep(50);
  const tickedAfterClear = rows().filter((b) => b.checked).length;
  all?.click();
  await sleep(50);
  const tickedAgain = rows().filter((b) => b.checked).length;
  // The Ready section folds: its rows go, its header says how many are ticked; it opens again.
  const section = document.querySelector('[data-testid="section-ready"]');
  const openAtStart = section?.getAttribute('aria-expanded') === 'true';
  section?.click();
  await until(() => rows().length === 0, 2000);
  const closedRows = rows().length;
  const closedHeader = section?.textContent ?? '';
  const closedState = section?.getAttribute('aria-expanded') ?? '';
  section?.click();
  await until(() => rows().length > 0, 2000);
  return {
    emptyOffersScan: emptyText.includes('Scan this Mac'),
    appsOffersScan,
    toolbarBefore,
    progressSeen: seen.progress,
    stopSeen: seen.stop,
    onSafeList: document.querySelector('section.list[aria-label="Safe to remove"]') !== null,
    toolbarAfter: document.querySelector('[data-testid="list-scan-again"]')?.textContent ?? '',
    rows: rows().length,
    tickedAtStart,
    tickedAfterClear,
    tickedAgain,
    sectionFolds: openAtStart && closedRows === 0 && closedState === 'false'
      && closedHeader.endsWith(\` · \${String(tickedAgain)} selected\`)
      && section?.getAttribute('aria-expanded') === 'true' && rows().length === tickedAgain,
  };
})()`;

/**
 * Fixture home only, after the other checks: the System list (read from the fixture system root)
 * shows the rotated log archives as one row, with no checkbox and no removal buttons, and the
 * main process refuses to remove one even when asked directly.
 */
export const SYSTEM_UI_CHECKS = `(async () => {${PAGE_HELPERS}
  nav('System');
  await until(() => document.querySelector('section.list[aria-label="System"]') !== null, 5000);
  const list = document.querySelector('section.list[aria-label="System"]');
  const scan = await window.macCleaner.scan();
  const systemFindings = scan.status === 'done' ? scan.report.findings.filter((f) => f.list === 'system') : [];
  const log = systemFindings.find((f) => f.title === 'system.log.0.gz');
  const refused = log === undefined ? null : await window.macCleaner.remove({ findingIds: [log.id], mode: 'quarantine' });
  return {
    rows: [...(list?.querySelectorAll('.row-title') ?? [])].map((r) => r.textContent).join('|'),
    checkboxes: list?.querySelectorAll('input[type="checkbox"]').length ?? -1,
    footer: document.querySelectorAll('main .abar').length,
    heading: document.querySelector('main h1')?.textContent ?? '',
    displayPath: log?.displayPath ?? '',
    removal: log?.removal ?? '',
    refused: refused?.items.map((i) => i.status + ': ' + i.reason).join(',') ?? 'not asked',
  };
})()`;

export interface SystemUiSmoke {
  rows: string;
  checkboxes: number;
  footer: number;
  heading: string;
  displayPath: string;
  removal: string;
  refused: string;
}

export interface ListUiSmoke {
  emptyOffersScan: boolean;
  appsOffersScan: boolean;
  toolbarBefore: string;
  progressSeen: boolean;
  stopSeen: boolean;
  onSafeList: boolean;
  toolbarAfter: string;
  rows: number;
  tickedAtStart: number;
  tickedAfterClear: number;
  tickedAgain: number;
  /** The Ready section closes (no rows, "· N selected" in its header) and opens again. */
  sectionFolds: boolean;
}

export interface QuarantineUiSmoke {
  movedCount: number;
  /** Every run closed when the page opens, with no item tick boxes. */
  closedAtStart: boolean;
  /** Opening the runs shows their items. */
  openedShowItems: boolean;
  /** The opened runs are still open after the purge reloads the list. */
  openAfterPurge: boolean;
  tickedAtStart: number;
  tickedByAll: number;
  tickedAfterClear: number;
  masterMixed: boolean;
  secondUnticked: boolean;
  /** "inert,focus,escape,return" when the purge dialog's keyboard handling works. */
  dialogFocus: string;
  progressShown: boolean;
  progressPhases: string;
  progressLeaksPath: boolean;
  diskAfterPurge: boolean;
  sidebarDisk: string;
  purgeTitle: string;
  statesAfterPurge: string;
  statesAfterRestore: string;
  heldShown: boolean;
  heldLineText: string;
  heldLineOpened: boolean;
  heldPushed: boolean;
  heldGone: boolean;
}

export interface HeldSpaceSmoke {
  trashItems: number;
  trashBytes: number;
  quarantineBytes: number;
  trashLine: string;
  trashTitle: string;
  quarantineLine: string;
  openTrash: boolean;
  leaksAbsolutePath: boolean;
}

export interface RemovalSmoke {
  removedStatus: string;
  heldBytes: number;
  leaksAbsolutePath: boolean;
  purgeRefused: boolean;
  restored: number;
  historyEvents: string;
  badRequestRefused: boolean;
  reviewUnconfirmed: string;
  unknownPermanent: string;
  safeConfirmedQuarantine: string;
  reviewConfirmed: string;
  safePermanent: string;
  commandBundled: string;
  permanentUnticked: string;
  safeTrash: string;
  reviewTrash: string;
  appUnconfirmed: string;
  appRemoved: string;
  statsFreedOk: boolean;
  statsHeldOk: boolean;
  statsRestored: number;
  statsByList: string;
  statsTrashOk: boolean;
  statsBandShown: boolean;
  group: string;
}

export interface SmokeResult {
  title: string;
  nodeInWindow: boolean;
  info: AppInfo;
  scanStatus: string;
  findings: string[];
  /** Findings of custom rules: on a fixture home, the fixture custom rule's folder only. */
  customFindings: string[];
  /** Fake-home items without a Created or an Updated date: none expected. */
  undatedItems: string[];
  apps: string[];
  /** Group IDs of the findings (one project's node_modules folders are one group). */
  groups: string[];
  leaksAbsolutePath: boolean;
  progressEvents: number;
  revealUnknown: boolean;
  openForeignUrl: boolean;
}
