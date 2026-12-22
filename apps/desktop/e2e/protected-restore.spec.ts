// Restoring into a folder macOS protects asks first, with the exact place
// (specs/20261221-125240-restore-protected-places/ User Story 3, FR-012).
import { lstat, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { Locator, Page } from '@playwright/test';

import { expect, test } from './app.ts';
import { exists, inHome, ITEMS } from './fixtureHome.ts';
import { dialog, openSection, row, scan } from './ui.ts';

/** Moves the Downloads installer and old-tool's node_modules (both Needs review) to quarantine. */
async function quarantineBoth(window: Page): Promise<Locator> {
  await scan(window);
  await openSection(window, 'Needs review');
  await row(window, ITEMS.installer).getByRole('checkbox').check();
  await row(window, ITEMS.oldTool).getByRole('checkbox').check();
  await window.getByTestId('remove-review-quarantine').click();
  const box = dialog(window);
  await box.getByRole('checkbox', { name: /^Tick all \d+: I have read every warning$/ }).check();
  await box.getByRole('button', { name: 'Continue' }).click();
  await box.getByPlaceholder('delete').fill('delete');
  await box.getByRole('button', { name: 'Move 2 items to quarantine' }).click();
  await expect(box.getByRole('heading')).toHaveText('2 items moved to quarantine', { timeout: 30_000 });
  return box;
}

test('Quarantine: restoring into a protected folder asks first; Cancel, Restore the others only, Restore', async ({ window, home }) => {
  const box = await quarantineBoth(window);
  await box.getByRole('button', { name: 'Done' }).click();
  await openSection(window, 'Quarantine');
  await window.getByTestId('quarantine-run-toggle').click();
  const items = window.getByTestId('quarantine-item');
  await window.getByTestId('select-all').check();

  // The question lists only the installer, with its exact place; Cancel restores nothing.
  await window.getByTestId('restore-selected').click();
  const ask = dialog(window);
  await expect(ask.getByRole('heading')).toHaveText('Put 1 item back into a folder macOS protects?');
  await expect(ask).toContainText('Other programs cannot read this folder without your permission. Put it back only if you removed it yourself.');
  await expect(ask.getByTestId('protected-restore-list').locator('li')).toHaveCount(1);
  await expect(ask.getByTestId('protected-restore-list')).toContainText(ITEMS.installer);
  await ask.getByTestId('protected-restore-cancel').click();
  await expect(window.getByTestId('quarantine-note')).toContainText('in Quarantine: you cancelled');
  expect(exists(home, ITEMS.installer), 'the installer stays in quarantine').toBe(false);
  expect(exists(home, ITEMS.oldTool), 'node_modules stays in quarantine').toBe(false);

  // Restore the others only: node_modules goes back, the installer stays.
  await window.getByTestId('select-all').check();
  await window.getByTestId('restore-selected').click();
  await dialog(window).getByTestId('protected-restore-others').click();
  await expect(window.getByTestId('quarantine-note')).toContainText('Old-Installer.dmg: left in Quarantine, as you chose');
  expect(exists(home, ITEMS.oldTool), 'node_modules is back').toBe(true);
  expect(exists(home, ITEMS.installer), 'the installer is still in quarantine').toBe(false);

  // The installer alone: no "others" button; Restore puts it back.
  await items.first().check();
  await window.getByTestId('restore-selected').click();
  const again = dialog(window);
  await expect(again.getByTestId('protected-restore-others')).toHaveCount(0);
  await again.getByTestId('protected-restore-confirm').click();
  await expect(window.getByTestId('quarantine-note')).toHaveText('1 item restored');
  expect(exists(home, ITEMS.installer), 'the installer is back').toBe(true);
});

test('Undo after a removal asks before putting an item back into a protected folder', async ({ window, home }) => {
  const box = await quarantineBoth(window);
  await box.getByRole('button', { name: 'Undo' }).click();
  await expect(box.getByRole('heading')).toHaveText('Put 1 item back into a folder macOS protects?');
  await expect(box.getByTestId('protected-restore-list')).toContainText(ITEMS.installer);
  // Escape is Cancel: back to the result, nothing restored.
  await window.keyboard.press('Escape');
  await expect(box.getByRole('heading')).toHaveText('2 items moved to quarantine');
  expect(exists(home, ITEMS.installer)).toBe(false);
  await box.getByRole('button', { name: 'Undo' }).click();
  await box.getByTestId('protected-restore-confirm').click();
  await expect(box.getByRole('heading')).toHaveText('2 items restored');
  expect(exists(home, ITEMS.installer), 'the installer is back').toBe(true);
  expect(exists(home, ITEMS.oldTool), 'node_modules is back').toBe(true);
});

test('"Restore its data" after Remove app asks before putting the sandbox container back', async ({ window, home }) => {
  const container = '~/Library/Containers/org.mac-cleaner-fixture.Fixture';
  await mkdir(inHome(home, `${container}/Data`), { recursive: true });
  await writeFile(inHome(home, `${container}/Data/state.db`), 'x'.repeat(2000));
  await scan(window);
  await openSection(window, 'Apps and folders');
  await window.locator('section.list button.row').filter({ has: window.getByText('Fixture', { exact: true }) }).click();
  await window.getByTestId('remove-app').click();
  const box = dialog(window);
  await box.getByRole('checkbox', { name: 'I understand' }).check();
  await box.getByRole('button', { name: 'Continue' }).click();
  await box.getByPlaceholder('delete').fill('delete');
  await box.getByTestId('confirm-remove-app').click();
  await expect(box.getByRole('heading')).toHaveText('Fixture moved to the Trash', { timeout: 30_000 });
  expect(exists(home, container), 'the container went to quarantine').toBe(false);

  await box.getByRole('button', { name: 'Restore its data' }).click();
  await expect(box.getByRole('heading')).toHaveText(/^Put \d+ items? back into (a folder|folders) macOS protects\?$/);
  await expect(box.getByTestId('protected-restore-list')).toContainText(container);
  await box.getByTestId('protected-restore-confirm').click();
  await expect(box.getByRole('heading')).toHaveText('Data restored');
  expect(exists(home, container), 'the container is back').toBe(true);
});

test('The question shows the whole place, wrapped, with hidden characters written out (review NIT-3)', async ({ window, home }) => {
  // A run whose record (another program can write it) names a long place with a bidi override.
  const runId = '20261221-160000Z-bidi01';
  const run = path.join(home, 'Library', 'Application Support', 'MacCleaner', 'Quarantine', runId);
  const stored = path.join(run, 'items', '1');
  await mkdir(path.dirname(stored), { recursive: true });
  await writeFile(stored, 'x');
  const stats = await lstat(stored);
  const name = `${'a-very-long-folder-name-that-goes-on-'.repeat(4)}report\u202Efdp.exe`;
  await writeFile(path.join(run, 'manifest.json'), JSON.stringify({
    version: 1,
    runId,
    createdAt: '2026-12-21T16:00:00.000Z',
    purgeAfter: '2099-01-01T00:00:00.000Z',
    mode: 'quarantine',
    items: [{
      n: 1,
      findingId: 'downloads/installers:x',
      ruleId: 'downloads/installers',
      ruleVersion: 1,
      list: 'review',
      title: 'Installer',
      originalPath: path.join(home, 'Downloads', name),
      kind: 'file',
      bytes: 1,
      device: stats.dev,
      inode: stats.ino,
      state: 'moved',
      origin: 'removal',
    }],
  }), { mode: 0o600 });
  await openSection(window, 'Quarantine');
  await window.getByTestId('quarantine-run-toggle').click();
  await window.getByTestId('quarantine-item').check();
  await window.getByTestId('restore-selected').click();
  const shown = dialog(window).getByTestId('protected-restore-path');
  await expect(shown).toContainText('report⟨U+202E⟩fdp.exe');
  await expect(shown).toContainText('~/Downloads/a-very-long-folder-name');
  // Never cut: the whole text fits the line breaks, nothing scrolls sideways or ends in an ellipsis.
  expect(await shown.evaluate((e) => [getComputedStyle(e).whiteSpace, e.scrollWidth <= e.clientWidth])).toEqual(['normal', true]);
  await dialog(window).getByTestId('protected-restore-cancel').click();
});
