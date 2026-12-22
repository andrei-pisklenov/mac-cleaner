// Steps a user takes in the window, shared by the specs. Tests tick only the fake home's own items
// by their path: the lists may also hold machine-wide items (Docker, running tools) of this Mac.
import type { Locator, Page } from '@playwright/test';

import { expect } from './app.ts';

/** Starts a scan on Overview and waits for its result. */
export async function scan(window: Page): Promise<void> {
  await openSection(window, 'Overview');
  await window.getByTestId('scan-button').click();
  await expect(window.getByTestId('scan-done')).toBeAttached({ timeout: 60_000 });
}

/** Opens a section from the sidebar and waits for its heading. */
export async function openSection(window: Page, name: string): Promise<void> {
  await window.locator('nav.side').getByRole('button', { name: new RegExp(`^${name}`) }).click();
  if (name !== 'Overview') {
    await expect(window.locator('main h1').first()).toHaveText(name);
  }
}

/** The list row whose path is exactly `displayPath`. */
export function row(window: Page, displayPath: string): Locator {
  return window.locator('section.list .row-wrap').filter({
    has: window.locator('.row-path').getByText(displayPath, { exact: true }),
  });
}

/** The row of a group (one project's folders) titled `title`, found by its checkbox's name. */
export function groupRow(window: Page, title: string): Locator {
  return window.locator('section.list .row-wrap').filter({
    has: window.getByRole('checkbox', { name: new RegExp(`^Select ${title}, `) }),
  });
}

/** The Large folders row (the button that opens the folder) named exactly `name`. */
export function largeRow(window: Page, name: string): Locator {
  return window.getByTestId('large-row').filter({ has: window.locator('.row-title').getByText(name, { exact: true }) });
}

/** The open dialog. */
export function dialog(window: Page): Locator {
  return window.getByRole('dialog');
}

/** The checkbox name of the old-app project's row: its two node_modules folders are one row. */
export const OLD_APP_PROJECT = /^Select node_modules of old-app, 2 /;

/**
 * Ticks the old-app project in Needs review and confirms the review dialog's two steps with this
 * button; returns the dialog on its result screen, still open.
 */
export async function moveOldAppProject(window: Page, mode: 'trash' | 'quarantine'): Promise<Locator> {
  await openSection(window, 'Needs review');
  await window.getByRole('checkbox', { name: OLD_APP_PROJECT }).check();
  await expect(window.locator('footer.abar')).toContainText('1 item selected');
  await window.getByTestId(`remove-review-${mode}`).click();
  const box = dialog(window);
  await box.getByRole('checkbox', { name: 'I understand: node_modules of old-app' }).check();
  await box.getByRole('button', { name: 'Continue' }).click();
  await box.getByPlaceholder('delete').fill('delete');
  await box.getByRole('button', { name: /^Move 1 item to / }).click();
  await expect(box.getByRole('button', { name: 'Done' })).toBeVisible({ timeout: 30_000 });
  return box;
}

/** Clears every tick in the open list, then ticks only the rows with these paths. */
export async function tickOnly(window: Page, displayPaths: readonly string[]): Promise<void> {
  const all = window.getByTestId('select-all');
  if (await all.evaluate((box: HTMLInputElement) => box.indeterminate)) {
    // A half-ticked box reads as unticked, so uncheck() would do nothing, and a click ticks all:
    // tick all first, then clear all.
    await all.check();
  }
  if (await all.isChecked()) {
    await all.uncheck();
  }
  await expect(window.locator('section.list .row-wrap input[type="checkbox"]:checked')).toHaveCount(0);
  for (const displayPath of displayPaths) {
    await row(window, displayPath).getByRole('checkbox').check();
  }
}

/**
 * Scans, ticks only these Safe items and presses Move to Quarantine; returns the confirmation
 * dialog, still open.
 */
export async function startSafeQuarantine(window: Page, displayPaths: readonly string[]): Promise<Locator> {
  await scan(window);
  await openSection(window, 'Safe to remove');
  await tickOnly(window, displayPaths);
  await window.getByTestId('remove-safe-quarantine').click();
  return dialog(window);
}
