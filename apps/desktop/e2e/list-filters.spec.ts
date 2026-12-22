// The age and size filter of Safe to remove and Needs review (spec 20261219-215110-list-filters).
// The lists may also hold machine-wide items of this Mac, so the tests look only at the fake
// home's own rows, and at counts only where a filter hides everything.
import { utimes } from 'node:fs/promises';
import path from 'node:path';

import type { Page } from '@playwright/test';

import { expect, test } from './app.ts';
import { exists, ITEMS } from './fixtureHome.ts';
import { dialog, groupRow, largeRow, openSection, row, scan, tickOnly } from './ui.ts';

const DAY = 24 * 60 * 60 * 1000;

/** Makes the pip cache 100 days old, so Safe to remove has an old item (pip) and a new one (npm). */
async function agePip(home: string): Promise<void> {
  const old = new Date(Date.now() - 100 * DAY);
  for (const relative of ['Library/Caches/pip/http-v2/entry', 'Library/Caches/pip/http-v2', 'Library/Caches/pip']) {
    await utimes(path.join(home, relative), old, old);
  }
}

async function ownDays(window: Page, days: string): Promise<void> {
  await window.getByTestId('filter-age').selectOption('own');
  await window.getByTestId('filter-age-days').fill(days);
  await window.getByTestId('filter-age-days').press('Enter');
}

async function ownSize(window: Page, value: string, unit: 'MB' | 'GB'): Promise<void> {
  await window.getByTestId('filter-size').selectOption('own');
  await window.getByTestId('filter-size-unit').selectOption({ label: unit });
  await window.getByTestId('filter-size-value').fill(value);
  await window.getByTestId('filter-size-value').press('Enter');
}

test('Needs review shows only what was not updated for a while, by preset or own days', async ({ window }) => {
  await scan(window);
  await openSection(window, 'Needs review');
  const installer = row(window, ITEMS.installer); // 60 days old
  const oldTool = row(window, ITEMS.oldTool); // 400 days old
  const oldApp = groupRow(window, 'node_modules of old-app'); // a group, 400 days old
  await expect(installer).toBeVisible();
  await expect(window.getByTestId('filter-note')).toHaveCount(0);

  await window.getByTestId('filter-age').selectOption({ label: '3 months' });
  await expect(installer).toHaveCount(0);
  await expect(oldTool).toBeVisible();
  await expect(oldApp).toBeVisible();
  await expect(window.getByTestId('filter-note')).toContainText(/^Filter shows \d+ of \d+ items/);

  await window.getByTestId('filter-age').selectOption({ label: '2 months' });
  await expect(installer).toBeVisible();

  await ownDays(window, '100');
  await expect(installer).toHaveCount(0);
  await expect(oldTool).toBeVisible();
  // Text that is not a whole number leaves the last valid value in force, and the field shows it.
  const days = window.getByTestId('filter-age-days');
  await days.fill('');
  await days.press('Enter');
  await expect(days).toHaveValue('100');
  await expect(installer).toHaveCount(0);
  // A number applies on Enter or when the field loses focus, not while it is typed.
  await days.fill('50');
  await expect(installer).toHaveCount(0);
  await days.press('Enter');
  await expect(installer).toBeVisible();
  await days.fill('100');
  await expect(installer).toBeVisible();
  await days.blur();
  await expect(installer).toHaveCount(0);
  // Select all under a filter ticks only the rows it shows (nothing is removed here: Select all
  // may also tick machine-wide items of this Mac).
  // The box is named by the words beside it (WCAG 2.5.3).
  await expect(window.getByTestId('select-all')).toHaveAccessibleName(/^Select all · \d+ items?$/);
  await window.getByTestId('select-all').check();
  await expect(oldTool.getByRole('checkbox')).toBeChecked();
  await window.getByTestId('filter-clear').click();
  await expect(installer).toBeVisible();
  await expect(installer.getByRole('checkbox')).not.toBeChecked();
  await window.getByTestId('select-all').uncheck();
  await expect(window.getByTestId('filter-age')).toHaveValue('any');
  await expect(window.getByTestId('filter-note')).toHaveCount(0);
});

test('a size filter keeps the big items, and both filters apply together', async ({ window }) => {
  await scan(window);
  await openSection(window, 'Needs review');
  const installer = row(window, ITEMS.installer); // 20 KB, 60 days old
  const oldTool = row(window, ITEMS.oldTool); // a few KB, 400 days old

  // 0.015 MB = 15,000 bytes: the installer passes, the small projects do not.
  await ownSize(window, '0.015', 'MB');
  await expect(installer).toBeVisible();
  await expect(oldTool).toHaveCount(0);
  await expect(groupRow(window, 'node_modules of old-app')).toHaveCount(0);

  // Not updated for 3 months as well: the installer is too new.
  await window.getByTestId('filter-age').selectOption({ label: '3 months' });
  await expect(installer).toHaveCount(0);

  await window.getByTestId('filter-age').selectOption({ label: 'Any' });
  await window.getByTestId('filter-size').selectOption({ label: '1 GB' });
  await expect(installer).toHaveCount(0);
  await expect(window.getByTestId('filter-size-value')).toHaveCount(0);
});

test('a removal takes only the items the filter shows; hidden items are unticked, also after a scan', async ({ window, home }) => {
  await agePip(home);
  await scan(window);
  await openSection(window, 'Safe to remove');
  await tickOnly(window, [ITEMS.npm, ITEMS.pip]);
  await expect(window.locator('footer.abar')).toContainText('2 items selected');

  // The npm cache changed today: 2 months hides it and unticks it.
  await window.getByTestId('filter-age').selectOption({ label: '2 months' });
  await expect(row(window, ITEMS.npm)).toHaveCount(0);
  await expect(row(window, ITEMS.pip).getByRole('checkbox')).toBeChecked();
  await expect(window.locator('footer.abar')).toContainText('1 item selected');

  await window.getByTestId('remove-safe-quarantine').click();
  const box = dialog(window);
  await expect(box.getByRole('heading')).toHaveText('Move 1 item to quarantine?');
  await expect(box.locator('.mini-list li')).toHaveCount(1);
  await expect(box.locator('.mini-list li')).toContainText('pip cache');
  await box.getByTestId('confirm-clean').click();
  await expect(box.getByRole('heading')).toHaveText('1 item moved to quarantine');
  await box.getByRole('button', { name: 'Done' }).click();
  expect(exists(home, ITEMS.pip), 'the shown pip cache moved').toBe(false);
  expect(exists(home, ITEMS.npm), 'the hidden npm cache stays').toBe(true);

  // Clearing the filter ticks nothing: the npm cache is back, unticked.
  await window.getByTestId('filter-clear').click();
  await expect(row(window, ITEMS.npm).getByRole('checkbox')).not.toBeChecked();

  // A new scan ticks every Safe item, but not what the filter, which stays, hides.
  await window.getByTestId('filter-age').selectOption({ label: '2 months' });
  await scan(window);
  await openSection(window, 'Safe to remove');
  await expect(window.getByTestId('filter-age')).toHaveValue('60');
  await expect(row(window, ITEMS.npm)).toHaveCount(0);
  await window.getByTestId('filter-age').selectOption({ label: 'Any' });
  await expect(row(window, ITEMS.npm).getByRole('checkbox')).not.toBeChecked();
});

test('Large folders opening an item the filter hides clears that list\'s filter', async ({ window }) => {
  await scan(window);
  await openSection(window, 'Needs review');
  await window.getByTestId('filter-age').selectOption({ label: '3 months' });
  await ownSize(window, '0.015', 'MB');
  const oldApp = groupRow(window, 'node_modules of old-app');
  await expect(oldApp).toHaveCount(0);

  await openSection(window, 'Large folders');
  await window.getByTestId('large-measure').click();
  await largeRow(window, 'workspace').click({ timeout: 30_000 });
  await largeRow(window, 'old-app').click();
  await window.getByTestId('large-finding').click();

  await expect(window.locator('main h1').first()).toHaveText('Needs review');
  await expect(window.getByTestId('filter-age')).toHaveValue('any');
  await expect(window.getByTestId('filter-size')).toHaveValue('any');
  await expect(oldApp.locator('button.row')).toHaveAttribute('aria-current', 'true');
});

test('each list keeps its own filter, and a filter nothing passes says so', async ({ window }) => {
  await scan(window);
  await openSection(window, 'Safe to remove');
  await ownSize(window, '100000', 'GB');
  const note = window.getByTestId('filter-note');
  await expect(note).toHaveAttribute('data-empty', 'true');
  await expect(note).toContainText(/^No item matches the filter \(\d+ items? hidden\)/);
  await expect(window.locator('section.list .row-wrap')).toHaveCount(0);
  await expect(window.getByTestId('select-all')).toHaveCount(0);
  await expect(window.locator('footer.abar')).toContainText('0 items selected');

  await openSection(window, 'Needs review');
  await expect(window.getByTestId('filter-size')).toHaveValue('any');
  await expect(row(window, ITEMS.installer)).toBeVisible();

  await openSection(window, 'Safe to remove');
  await expect(window.getByTestId('filter-size')).toHaveValue('own');
  await expect(window.getByTestId('filter-size-value')).toHaveValue('100000');
  await expect(note).toHaveAttribute('data-empty', 'true');
  await window.getByTestId('filter-clear').click();
  await expect(note).toHaveCount(0);
  await expect(row(window, ITEMS.npm)).toBeVisible();

  // System has no filter.
  await openSection(window, 'System');
  await expect(window.getByTestId('filter-age')).toHaveCount(0);
});
