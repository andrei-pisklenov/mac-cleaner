// Collapsible sections of the findings lists (spec 20261219-222529-list-collapsible-sections).
// The lists may also hold machine-wide items of this Mac, so the tests look at the fake home's
// own rows and match counts by pattern.
import { spawn } from 'node:child_process';
import path from 'node:path';

import type { Locator, Page } from '@playwright/test';

import { expect, test } from './app.ts';
import { ITEMS } from './fixtureHome.ts';
import { dialog, groupRow, largeRow, openSection, row, scan, tickOnly } from './ui.ts';

const OLD_APP = 'node_modules of old-app';
/** A section header's size, as formatBytes writes it. */
const SIZE = String.raw`[\d.,]+ [KMGT]?B`;

/** The row titled `title` (a waiting row shows why it waits instead of its path). */
function titled(window: Page, title: string): Locator {
  return window.locator('section.list .row-wrap').filter({ has: window.locator('.row-title').getByText(title, { exact: true }) });
}

test('a section folds by click or key; ticks in a closed section stay, are counted and are listed by the removal', async ({ window, home }) => {
  // A program with its working folder in old-tool while the scan runs: old-tool waits until it quits.
  const program = spawn('/bin/sleep', ['120'], { cwd: path.join(home, 'workspace', 'old-tool'), stdio: 'ignore' });
  try {
    await scan(window);
    await openSection(window, 'Needs review');
    const waits = window.getByTestId('section-waiting');
    const ready = window.getByTestId('section-ready');
    await expect(waits).toHaveText(/^Waits until an app quits · \d+ items? · /);
    await expect(waits).toHaveAttribute('aria-expanded', 'true');
    await expect(titled(window, 'node_modules of old-tool')).toBeVisible();

    // An open section's rows are a group named by its header, which the toggle points at.
    await expect(window.getByRole('group', { name: /^Waits until an app quits · / })).toBeVisible();
    await expect(waits).toHaveAttribute('aria-controls', 'review-section-waiting');

    // Closed: its rows go, the header stays; the other section is untouched.
    await waits.click();
    await expect(waits).toHaveAttribute('aria-expanded', 'false');
    await expect(waits).not.toHaveAttribute('aria-controls');
    await expect(titled(window, 'node_modules of old-tool')).toHaveCount(0);
    await expect(waits).toHaveText(/^Waits until an app quits · \d+ items? · /);
    await expect(row(window, ITEMS.installer)).toBeVisible();
    // Enter opens it again.
    await waits.focus();
    await window.keyboard.press('Enter');
    await expect(waits).toHaveAttribute('aria-expanded', 'true');
    await expect(titled(window, 'node_modules of old-tool')).toBeVisible();

    // Ticks in the closed first section: kept, counted in its header and the footer.
    await tickOnly(window, [ITEMS.installer]);
    await groupRow(window, OLD_APP).getByRole('checkbox').check();
    await expect(window.locator('footer.abar')).toContainText('2 items selected');
    await expect(ready).toHaveText(new RegExp(`^You can choose · \\d+ items · ${SIZE}$`));
    await ready.click();
    await expect(ready).toHaveAttribute('aria-expanded', 'false');
    await expect(row(window, ITEMS.installer)).toHaveCount(0);
    await expect(ready).toHaveText(new RegExp(`^You can choose · \\d+ items · ${SIZE} · 2 selected$`));
    await expect(window.locator('footer.abar')).toContainText('2 items selected');

    // Each list folds on its own, and the fold outlives a page change.
    await openSection(window, 'Safe to remove');
    await expect(window.getByTestId('section-ready')).toHaveAttribute('aria-expanded', 'true');
    await openSection(window, 'Needs review');
    await expect(ready).toHaveAttribute('aria-expanded', 'false');
    await expect(ready).toHaveText(/ · 2 selected$/);

    // The removal takes both and lists both, though neither row shows.
    await window.getByTestId('remove-review-trash').click();
    const box = dialog(window);
    await expect(box.getByRole('heading', { level: 2 })).toContainText('2 items');
    // One "I understand" box per item, each named by its title.
    await expect(box.getByRole('checkbox', { name: /^I understand: / })).toHaveCount(2);
    await expect(box.getByRole('checkbox', { name: `I understand: ${OLD_APP}` })).toBeVisible();
    await window.keyboard.press('Escape');
    await expect(box).toHaveCount(0);

    // Opened, the ticks themselves show and the header has no count.
    await ready.click();
    await expect(ready).toHaveText(new RegExp(`^You can choose · \\d+ items · ${SIZE}$`));
    await expect(row(window, ITEMS.installer).getByRole('checkbox')).toBeChecked();
  } finally {
    program.kill();
  }
});

test('a closed section stays closed after a new scan and counts the Safe items the scan ticks', async ({ window }) => {
  await scan(window);
  await openSection(window, 'Safe to remove');
  const ready = window.getByTestId('section-ready');
  await expect(row(window, ITEMS.npm).getByRole('checkbox')).toBeChecked();
  await window.getByTestId('select-all').uncheck();
  await ready.click();
  await expect(ready).toHaveAttribute('aria-expanded', 'false');
  await expect(ready).toHaveText(new RegExp(`^Ready · \\d+ items · ${SIZE}$`));
  await expect(window.locator('footer.abar')).toContainText('0 items selected');

  // A new scan ticks every Safe item again; the closed header says so.
  await window.getByTestId('list-scan-again').click();
  await expect(ready).toHaveText(new RegExp(`^Ready · \\d+ items · ${SIZE} · \\d+ selected$`), { timeout: 60_000 });
  await expect(ready).toHaveAttribute('aria-expanded', 'false');
  await expect(row(window, ITEMS.npm)).toHaveCount(0);
  await expect(window.locator('footer.abar')).not.toContainText('0 items selected');

  // The items the scan ticked in the closed section are listed by the confirmation.
  await window.getByTestId('remove-safe-quarantine').click();
  const box = dialog(window);
  await expect(box.locator('.mini-list')).toContainText('npm cache');
  await expect(box.locator('.mini-list')).toContainText('pip cache');
  await window.keyboard.press('Escape');
  await expect(box).toHaveCount(0);

  // The details show no row of a closed section.
  await expect(window.locator('.insp').filter({ hasText: ITEMS.npm })).toHaveCount(0);
});

test('Large folders opening an item in a closed section opens that section', async ({ window }) => {
  await scan(window);
  await openSection(window, 'Needs review');
  const ready = window.getByTestId('section-ready');
  await ready.click();
  await expect(groupRow(window, OLD_APP)).toHaveCount(0);

  await openSection(window, 'Large folders');
  await window.getByTestId('large-measure').click();
  await expect(largeRow(window, 'workspace')).toBeVisible({ timeout: 30_000 });
  await largeRow(window, 'workspace').click();
  await largeRow(window, 'old-app').click();
  await window.getByTestId('large-finding').click();
  await expect(window.locator('main h1').first()).toHaveText('Needs review');
  await expect(ready).toHaveAttribute('aria-expanded', 'true');
  await expect(groupRow(window, OLD_APP)).toBeVisible();
});
