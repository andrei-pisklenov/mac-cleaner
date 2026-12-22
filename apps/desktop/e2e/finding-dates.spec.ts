import { utimes } from 'node:fs/promises';
import path from 'node:path';

import type { Locator, Page } from '@playwright/test';

import { expect, savedSettings, test, withApp } from './app.ts';
import { ITEMS } from './fixtureHome.ts';
import { largeRow, openSection, row, scan } from './ui.ts';

const ago = new Intl.RelativeTimeFormat('en', { numeric: 'always' });
const DAY = 24 * 60 * 60 * 1000;

/** The paths of the rows of the open list, top to bottom. */
async function rowPaths(window: Page): Promise<string[]> {
  return window.locator('section.list .row-wrap .row-path').allTextContents();
}

function updated(rowLocator: Locator): Locator {
  return rowLocator.getByTestId('row-updated');
}

test('rows show Created and Updated, order by them, and one click switches every date for good', async ({ home }) => {
  await withApp(home, async (window) => {
    await scan(window);
    await openSection(window, 'Needs review');

    // The installer was made and changed 60 days ago; the inactive project 400 days ago.
    const installer = row(window, ITEMS.installer);
    await expect(updated(installer)).toHaveText(ago.format(-2, 'month'));
    await expect(installer.getByTestId('row-created')).toHaveText(ago.format(-2, 'month'));
    await expect(updated(row(window, ITEMS.oldTool))).toHaveText(ago.format(-1, 'year'));

    // Largest first by default; Updated orders the oldest change first, a second click the newest.
    await expect(window.getByTestId('sort-size')).toHaveAttribute('data-sort', 'descending');
    await window.getByTestId('sort-updated').click();
    await expect(window.getByTestId('sort-updated')).toHaveAttribute('data-sort', 'ascending');
    let paths = await rowPaths(window);
    expect(paths.indexOf(ITEMS.oldTool)).toBeLessThan(paths.indexOf(ITEMS.installer));
    await window.getByTestId('sort-updated').click();
    await expect(window.getByTestId('sort-updated')).toHaveAttribute('data-sort', 'descending');
    paths = await rowPaths(window);
    expect(paths.indexOf(ITEMS.installer)).toBeLessThan(paths.indexOf(ITEMS.oldTool));
    // Back to oldest first, so the installer is not the row selected by default.
    await window.getByTestId('sort-updated').click();

    // A click on a date switches every date to the absolute form and does not select the row.
    await updated(installer).getByTestId('item-date').click();
    await expect(updated(installer)).not.toContainText('ago');
    await expect(updated(installer)).toContainText(/\d{4}/);
    await expect(installer.locator('button.row')).not.toHaveAttribute('aria-current', 'true');
    await expect(updated(row(window, ITEMS.oldTool))).toContainText(/\d{4}/);
    await expect(window.getByTestId('detail-updated')).toContainText(/\d{4}/);
    await expect.poll(() => savedSettings(home)).toMatchObject({ dateForm: 'absolute' });

    // The other lists follow.
    await openSection(window, 'Safe to remove');
    await expect(updated(row(window, ITEMS.npm))).toContainText(/\d{4}/);
  });

  // A new start shows the same form, and every list starts largest first again.
  await withApp(home, async (window) => {
    await scan(window);
    await openSection(window, 'Needs review');
    await expect(updated(row(window, ITEMS.installer))).toContainText(/\d{4}/);
    await expect(window.getByTestId('sort-size')).toHaveAttribute('data-sort', 'descending');
    await updated(row(window, ITEMS.installer)).getByTestId('item-date').click();
    await expect(updated(row(window, ITEMS.installer))).toHaveText(ago.format(-2, 'month'));
    await expect.poll(() => savedSettings(home)).toMatchObject({ dateForm: 'relative' });
  });
});

test('Large folders shows the dates of each folder and orders by them', async ({ window, home }) => {
  // old-app keeps the fixture's 400 days; old-tool changed 10 days ago, so the two sort apart.
  const recent = new Date(Date.now() - 10 * DAY);
  for (const relative of ['node_modules/rightpad/index.js', 'node_modules/rightpad', 'node_modules', 'package.json', 'package-lock.json', '']) {
    await utimes(path.join(home, 'workspace', 'old-tool', relative), recent, recent);
  }
  await openSection(window, 'Large folders');
  await window.getByTestId('large-measure').click();
  const workspace = window.locator('section.list .row-wrap').filter({ has: largeRow(window, 'workspace') });
  await expect(workspace.getByTestId('row-updated')).toContainText(/ago|today/, { timeout: 30_000 });
  await expect(workspace.getByTestId('row-created')).toContainText(/ago|today/);

  // Inside workspace, Updated orders the oldest change first, a second click the newest.
  await largeRow(window, 'workspace').click();
  await expect(largeRow(window, 'old-tool')).toBeVisible();
  const titles = (): Promise<string[]> => window.getByTestId('large-row').locator('.row-title').allTextContents();
  await window.getByTestId('sort-updated').click();
  await expect(window.getByTestId('sort-updated')).toHaveAttribute('data-sort', 'ascending');
  let names = await titles();
  expect(names.indexOf('old-app')).toBeGreaterThanOrEqual(0);
  expect(names.indexOf('old-app')).toBeLessThan(names.indexOf('old-tool'));
  await window.getByTestId('sort-updated').click();
  await expect(window.getByTestId('sort-updated')).toHaveAttribute('data-sort', 'descending');
  names = await titles();
  expect(names.indexOf('old-tool')).toBeLessThan(names.indexOf('old-app'));
  await expect(window.getByTestId('detail-created')).toContainText(/ago|today/);
});
