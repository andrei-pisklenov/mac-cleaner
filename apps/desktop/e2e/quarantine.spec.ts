import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';

import type { Locator, Page } from '@playwright/test';

import { expect, test } from './app.ts';
import { exists, inHome, ITEMS, writeLegacyRun } from './fixtureHome.ts';
import { dialog, moveOldAppProject, openSection, scan, startSafeQuarantine } from './ui.ts';

/** Moves these Safe items to quarantine through the Safe list, as one cleanup run. */
async function quarantine(window: Page, displayPaths: readonly string[]): Promise<void> {
  const box = await startSafeQuarantine(window, displayPaths);
  await box.getByTestId('confirm-clean').click();
  await expect(box.getByRole('heading')).toHaveText(`${String(displayPaths.length)} ${displayPaths.length === 1 ? 'item' : 'items'} moved to quarantine`);
  await box.getByRole('button', { name: 'Done' }).click();
}

/** Moves the two Safe caches to quarantine in one run. */
async function quarantineBoth(window: Page): Promise<void> {
  await quarantine(window, [ITEMS.npm, ITEMS.pip]);
}

/** The run cards on the Quarantine page, newest first, and the button that opens one. */
const runs = (window: Page): Locator => window.getByTestId('quarantine-run');
const toggle = (run: Locator): Locator => run.getByTestId('quarantine-run-toggle');

/** Every file name under `folder`, at any depth. */
async function namesUnder(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { recursive: true });
  return entries.map((entry) => path.basename(entry));
}

test('Quarantine: restore one item, delete the other for good', async ({ window, home }) => {
  await quarantineBoth(window);
  expect(exists(home, ITEMS.npm)).toBe(false);
  expect(exists(home, ITEMS.pip)).toBe(false);

  await openSection(window, 'Quarantine');
  // The run starts closed; opening it shows its two items.
  await expect(runs(window)).toHaveCount(1);
  await expect(toggle(runs(window))).toHaveAttribute('aria-expanded', 'false');
  await expect(window.getByTestId('quarantine-item')).toHaveCount(0);
  await toggle(runs(window)).click();
  await expect(toggle(runs(window))).toHaveAttribute('aria-expanded', 'true');
  const items = window.getByTestId('quarantine-item');
  await expect(items).toHaveCount(2);
  // Nothing is ticked at first; Select all ticks and clears every item.
  await expect(window.getByTestId('quarantine-item').and(window.locator(':checked'))).toHaveCount(0);
  await window.getByRole('checkbox', { name: /^Select all · \d+ items?$/ }).check();
  await expect(window.locator('[data-testid="quarantine-item"]:checked')).toHaveCount(2);
  await window.getByRole('checkbox', { name: /^Select all · \d+ items?$/ }).uncheck();
  await expect(window.locator('[data-testid="quarantine-item"]:checked')).toHaveCount(0);

  // Restore pip's cache from the footer.
  await window.getByRole('checkbox', { name: 'Select pip cache' }).check();
  await expect(window.locator('footer.abar')).toContainText('1 item selected');
  await window.getByTestId('restore-selected').click();
  await expect(window.getByTestId('quarantine-note')).toHaveText('1 item restored');
  expect(exists(home, ITEMS.pip), 'pip cache is back').toBe(true);
  const pipRow = window.locator('[data-testid="quarantine-run"] li').filter({ hasText: 'pip cache' });
  await expect(pipRow.locator('.chip')).toHaveText('Restored');

  // Delete the npm cache for good: only the typed word unlocks it.
  await window.getByRole('checkbox', { name: 'Select npm cache' }).check();
  await window.getByTestId('purge-selected').click();
  const box = dialog(window);
  await expect(box.getByRole('heading')).toHaveText('Delete 1 item for good?');
  await expect(box.locator('.mini-list li')).toHaveCount(1);
  await expect(box.locator('.mini-list li')).toContainText('npm cache');
  await expect(box.getByTestId('confirm-purge')).toBeDisabled();
  await box.getByTestId('purge-typed').fill('yes');
  await expect(box.getByTestId('confirm-purge')).toBeDisabled();
  await box.getByTestId('purge-typed').fill('delete');
  await box.getByTestId('confirm-purge').click();
  await expect(box.getByRole('heading')).toHaveText('1 item deleted for good');
  await box.getByTestId('purge-done').click();
  await expect(box).toHaveCount(0);

  // The run stayed open through both reloads; nothing in it can be ticked any more.
  await expect(toggle(runs(window))).toHaveAttribute('aria-expanded', 'true');
  const npmRow = window.locator('[data-testid="quarantine-run"] li').filter({ hasText: 'npm cache' });
  await expect(npmRow.locator('.chip')).toHaveText('Deleted');
  await expect(window.getByTestId('quarantine-item')).toHaveCount(0);
  expect(exists(home, ITEMS.npm), 'the npm cache did not come back').toBe(false);
  // Nothing of it is left in the app's quarantine either (its folder holds the index-v5 entry).
  const left = await namesUnder(path.join(home, 'Library', 'Application Support', 'MacCleaner'));
  expect(left).not.toContain('index-v5');
});

test('Quarantine: Escape closes the purge dialog and deletes nothing', async ({ window, home }) => {
  await quarantineBoth(window);
  await openSection(window, 'Quarantine');
  // Select all reaches the items of a closed run.
  await window.getByRole('checkbox', { name: /^Select all · \d+ items?$/ }).check();
  await expect(toggle(runs(window))).toHaveAttribute('aria-expanded', 'false');
  await window.getByTestId('purge-selected').click();
  const box = dialog(window);
  await expect(box.getByRole('heading')).toHaveText('Delete 2 items for good?');
  await window.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
  await expect(window.getByTestId('purge-selected')).toBeFocused();
  // Both still wait in quarantine and can be restored.
  await window.getByTestId('restore-selected').click();
  await expect(window.getByTestId('quarantine-note')).toHaveText('2 items restored');
  expect(exists(home, ITEMS.npm)).toBe(true);
  expect(exists(home, ITEMS.pip)).toBe(true);
});

test('Quarantine: runs start closed, open one by one and act while closed', async ({ window, home }) => {
  // Two cleanups: npm first, pip second, so pip's run is listed first.
  await quarantine(window, [ITEMS.npm]);
  await quarantine(window, [ITEMS.pip]);
  await openSection(window, 'Quarantine');
  await expect(runs(window)).toHaveCount(2);
  const [pipRun, npmRun] = [runs(window).nth(0), runs(window).nth(1)];
  await expect(toggle(pipRun)).toContainText('1 item');
  await expect(toggle(pipRun)).toContainText('held');
  await expect(toggle(pipRun)).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle(npmRun)).toHaveAttribute('aria-expanded', 'false');
  await expect(window.getByTestId('quarantine-item')).toHaveCount(0);

  // The keyboard opens and closes a run; the other stays closed.
  await toggle(pipRun).focus();
  await window.keyboard.press('Enter');
  await expect(toggle(pipRun)).toHaveAttribute('aria-expanded', 'true');
  await expect(pipRun.getByRole('checkbox', { name: 'Select pip cache' })).toBeVisible();
  await expect(toggle(npmRun)).toHaveAttribute('aria-expanded', 'false');
  await window.keyboard.press('Space');
  await expect(toggle(pipRun)).toHaveAttribute('aria-expanded', 'false');
  await expect(window.getByTestId('quarantine-item')).toHaveCount(0);

  // A closed run's tick box ticks its items without opening it.
  await toggle(pipRun).click();
  await npmRun.getByRole('checkbox', { name: /^Select the items of the cleanup of / }).check();
  await expect(toggle(npmRun)).toHaveAttribute('aria-expanded', 'false');
  await expect(window.locator('footer.abar')).toContainText('1 item selected');
  await window.getByTestId('restore-selected').click();
  await expect(window.getByTestId('quarantine-note')).toHaveText('1 item restored');
  expect(exists(home, ITEMS.npm), 'npm cache is back').toBe(true);
  // After the reload the opened run is still open and the other still closed.
  await expect(toggle(pipRun)).toHaveAttribute('aria-expanded', 'true');
  await expect(toggle(npmRun)).toHaveAttribute('aria-expanded', 'false');

  // Leaving the page and coming back closes every run again.
  await openSection(window, 'History');
  await openSection(window, 'Quarantine');
  await expect(runs(window)).toHaveCount(2);
  await expect(window.getByTestId('quarantine-run-toggle').and(window.locator('[aria-expanded="true"]'))).toHaveCount(0);
  await expect(window.getByTestId('quarantine-item')).toHaveCount(0);
});

test('Quarantine: a closed run says how many of its items are ticked', async ({ window, home }) => {
  await quarantineBoth(window);
  await openSection(window, 'Quarantine');
  const run = runs(window);
  const title = toggle(run).locator('.card-title');
  // Nothing ticked: no count.
  await expect(title).not.toContainText('selected');

  // The run's tick box ticks both; the closed row counts them as the footer does.
  await run.getByRole('checkbox', { name: /^Select the items of the cleanup of / }).check();
  await expect(title).toHaveText(/ · 2 items · 2 selected$/);
  await expect(window.locator('footer.abar')).toContainText('2 items selected');

  // An open run shows the ticks themselves, not the count.
  await toggle(run).click();
  await expect(title).toHaveText(/ · 2 items$/);
  await run.getByRole('checkbox', { name: 'Select pip cache' }).uncheck();
  await toggle(run).click();
  await expect(title).toHaveText(/ · 2 items · 1 selected$/);
  await expect(toggle(run)).toHaveAccessibleName(/ · 1 selected/);

  // Restoring the ticked item clears its tick; the count goes with it.
  await window.getByTestId('restore-selected').click();
  await expect(window.getByTestId('quarantine-note')).toHaveText('1 item restored');
  expect(exists(home, ITEMS.npm), 'npm cache is back').toBe(true);
  await expect(title).toHaveText(/ · 2 items$/);
});

test('Quarantine: a project\'s folders count as one selected item on a closed run', async ({ window }) => {
  // Move the old-app project (two node_modules folders, one row) to quarantine from Needs review.
  await scan(window);
  await (await moveOldAppProject(window, 'quarantine')).getByRole('button', { name: 'Done' }).click();

  await openSection(window, 'Quarantine');
  const run = runs(window);
  await run.getByRole('checkbox', { name: /^Select the items of the cleanup of / }).check();
  await expect(toggle(run).locator('.card-title')).toHaveText(/ · 1 item · 1 selected$/);
  await expect(window.locator('footer.abar')).toContainText('1 item selected');

  // Deleting it for good counts it as one item too, before and after.
  await window.getByTestId('purge-selected').click();
  const purge = dialog(window);
  await expect(purge.getByRole('heading')).toHaveText('Delete 1 item for good?');
  await purge.getByTestId('purge-typed').fill('delete');
  await purge.getByTestId('confirm-purge').click();
  await expect(purge.getByRole('heading')).toHaveText('1 item (2 folders and files) deleted for good');
  await purge.getByTestId('purge-done').click();
});

test('Quarantine: a click on an item\'s row ticks its box; a drag across its text does not', async ({ window }) => {
  await quarantineBoth(window);
  await openSection(window, 'Quarantine');
  const run = runs(window);
  await toggle(run).click();
  const row = run.locator('li.pick').filter({ hasText: 'pip cache' });
  const box = run.getByRole('checkbox', { name: 'Select pip cache' });
  const footer = window.locator('footer.abar');

  // A click on the title ticks it, the footer counts it; a click on the size unticks it.
  await row.getByText('pip cache', { exact: true }).click();
  await expect(box).toBeChecked();
  await expect(footer).toContainText('1 item selected');
  await row.locator('.num').click();
  await expect(box).not.toBeChecked();
  await expect(footer).toContainText('0 items selected');

  // A click on the box itself toggles it once; Space on the box still works.
  await box.click();
  await expect(box).toBeChecked();
  await box.click();
  await expect(box).not.toBeChecked();
  await box.focus();
  await window.keyboard.press('Space');
  await expect(box).toBeChecked();
  await window.keyboard.press('Space');
  await expect(box).not.toBeChecked();

  // A drag across the path selects its text and leaves the box as it was.
  const pathText = row.locator('.mono');
  const area = await pathText.boundingBox();
  expect(area, 'the path is on screen').not.toBeNull();
  if (area !== null) {
    await window.mouse.move(area.x + 2, area.y + area.height / 2);
    await window.mouse.down();
    await window.mouse.move(area.x + area.width - 2, area.y + area.height / 2, { steps: 5 });
    await window.mouse.up();
  }
  expect(await window.evaluate(() => document.getSelection()?.toString() ?? ''), 'text is selected').not.toBe('');
  await expect(box).not.toBeChecked();
  await expect(toggle(run)).toHaveAttribute('aria-expanded', 'true');

  // The selection left by the drag does not swallow the next clicks, on another row or this one.
  const npmBox = run.getByRole('checkbox', { name: 'Select npm cache' });
  await run.locator('li.pick').filter({ hasText: 'npm cache' }).getByText('npm cache', { exact: true }).click();
  await expect(npmBox).toBeChecked();
  await row.getByText('pip cache', { exact: true }).click();
  await expect(box).toBeChecked();

  // The row shows the pointer while its box can be ticked.
  await expect(row.locator('.pick-row')).toHaveCSS('cursor', 'pointer');
});

test('Quarantine: a click on a project folder\'s row ticks that folder; the project and the run stay open', async ({ window }) => {
  await scan(window);
  await (await moveOldAppProject(window, 'quarantine')).getByRole('button', { name: 'Done' }).click();

  await openSection(window, 'Quarantine');
  const run = runs(window);
  await toggle(run).click();
  const project = run.locator('li.bunch');
  await project.locator('summary').click();
  const details = project.locator('details');
  await expect(details).toHaveAttribute('open', '');
  const members = project.locator('.members li.pick');
  await expect(members).toHaveCount(2);
  const first = members.first();
  const firstBox = first.getByRole('checkbox');

  await first.locator('.grow').click();
  await expect(firstBox).toBeChecked();
  await expect(members.nth(1).getByRole('checkbox')).not.toBeChecked();
  // The project's box shows that some of its folders are ticked.
  const projectBox = project.getByRole('checkbox', { name: /^Select node_modules of old-app/ });
  await expect.poll(() => projectBox.evaluate((el: HTMLInputElement) => el.indeterminate)).toBe(true);
  await expect(details).toHaveAttribute('open', '');
  await expect(toggle(run)).toHaveAttribute('aria-expanded', 'true');

  await first.locator('.num').click();
  await expect(firstBox).not.toBeChecked();
  await expect(details).toHaveAttribute('open', '');
});

test('Quarantine: a "replaced on restore" entry is ticked only by its own box, and restore leaves what stands at its place', async ({ window, home }) => {
  // A run of today, and a run an older version left: npm's cache was restored, and what then stood
  // at its place waits in quarantine as a "replaced on restore" entry.
  await quarantine(window, [ITEMS.pip]);
  await writeLegacyRun(home, ITEMS.npm, 'npm cache');
  const npmBefore = await lstat(inHome(home, ITEMS.npm));
  await openSection(window, 'Quarantine');
  await expect(runs(window)).toHaveCount(2);
  const [pipRun, legacyRun] = [runs(window).nth(0), runs(window).nth(1)];
  await toggle(pipRun).click();
  await toggle(legacyRun).click();
  const replaced = legacyRun.getByRole('checkbox', { name: 'Select npm cache (replaced on restore)', exact: true });
  await expect(replaced).toBeVisible();

  // Select all ticks today's item and leaves the entry; its count leaves it out too.
  await expect(window.locator('.card-head label.check')).toContainText('Select all · 1 item');
  await window.getByRole('checkbox', { name: 'Select all · 1 item', exact: true }).check();
  await expect(pipRun.getByRole('checkbox', { name: 'Select pip cache', exact: true })).toBeChecked();
  await expect(replaced).not.toBeChecked();
  await expect(window.locator('footer.abar')).toContainText('1 item selected');
  await window.getByRole('checkbox', { name: 'Select all · 1 item', exact: true }).uncheck();
  // The older run has nothing a run tick could cover, so it has no run tick box.
  await expect(legacyRun.getByRole('checkbox', { name: /^Select the items of the cleanup of / })).toHaveCount(0);
  await expect(pipRun.getByRole('checkbox', { name: /^Select the items of the cleanup of / })).toHaveCount(1);

  // Its own box ticks it; Restore leaves npm's cache at its place and says why.
  await replaced.check();
  await expect(window.locator('footer.abar')).toContainText('1 item selected');
  await window.getByTestId('restore-selected').click();
  await expect(window.getByTestId('quarantine-note')).toHaveText(
    '0 items restored; Something now stands at its original place (~/.npm/_cacache); move it away, then restore again.',
  );
  const npmAfter = await lstat(inHome(home, ITEMS.npm));
  expect(npmAfter.ino, 'npm cache stayed where it was').toBe(npmBefore.ino);
  await expect(legacyRun.getByRole('checkbox', { name: 'Select npm cache (replaced on restore)', exact: true })).toBeVisible();
});
