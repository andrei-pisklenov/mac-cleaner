// Items from places macOS privacy protection guards (an iPhone backup, an app's sandbox
// container): the window says that in quarantine other programs can read them
// (specs/20261221-121023-protected-place-warning/).
import { lstat, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { expect, test } from './app.ts';
import { addIosBackups, exists, inHome, ITEMS, OLD_BACKUP } from './fixtureHome.ts';
import { dialog, openSection, row, scan } from './ui.ts';

const ONE = 'While in Quarantine, other programs on this Mac can read it (macOS protects it only in its own place). '
  + 'Delete it for good when you are sure.';

test('Moving an iPhone backup to quarantine: both steps say other programs can read it there; the Trash does not', async ({ window, home }) => {
  await addIosBackups(home);
  await scan(window);
  await openSection(window, 'Needs review');

  // Move to Trash keeps a protection: no note.
  await row(window, OLD_BACKUP.displayPath).getByRole('checkbox').check();
  await window.getByTestId('remove-review-trash').click();
  const box = dialog(window);
  await expect(box).toContainText('Step 1 of 2');
  await expect(box.getByTestId('review-trash-warning')).toBeVisible();
  await expect(box.getByTestId('protected-note')).toHaveCount(0);
  await box.getByRole('button', { name: 'Cancel' }).click();

  // An installer from Downloads alone: no note.
  await row(window, OLD_BACKUP.displayPath).getByRole('checkbox').uncheck();
  await row(window, ITEMS.installer).getByRole('checkbox').check();
  await window.getByTestId('remove-review-quarantine').click();
  await expect(box).toContainText('Step 1 of 2');
  await expect(box.getByTestId('protected-note')).toHaveCount(0);
  await box.getByRole('button', { name: 'Cancel' }).click();

  // The backup and the installer: the note follows the items the heading counts (all while none
  // is ticked, then only the ticked ones).
  await row(window, OLD_BACKUP.displayPath).getByRole('checkbox').check();
  await window.getByTestId('remove-review-quarantine').click();
  await expect(box.getByRole('heading')).toHaveText('Move 2 items to quarantine?');
  const note = box.getByTestId('protected-note');
  await expect(note).toContainText(`${OLD_BACKUP.title} comes from a place macOS protects.`);
  await box.getByRole('checkbox', { name: 'I understand: Old-Installer.dmg' }).check();
  await expect(box.getByRole('heading')).toHaveText('Move 1 item to quarantine?');
  await expect(note).toHaveCount(0);
  await box.getByRole('checkbox', { name: `I understand: ${OLD_BACKUP.title}` }).check();
  await expect(note).toContainText(`${OLD_BACKUP.title} comes from a place macOS protects.`);
  await box.getByRole('button', { name: 'Cancel' }).click();

  // The backup to quarantine: the note on both steps, naming it; no tick of its own.
  await row(window, ITEMS.installer).getByRole('checkbox').uncheck();
  await window.getByTestId('remove-review-quarantine').click();
  await expect(box).toContainText('Step 1 of 2');
  await expect(note).toHaveText(`${OLD_BACKUP.title} comes from a place macOS protects. ${ONE}`);
  await expect(note.getByRole('checkbox')).toHaveCount(0);
  await box.getByRole('checkbox', { name: `I understand: ${OLD_BACKUP.title}` }).check();
  await box.getByRole('button', { name: 'Continue' }).click();
  await expect(box).toContainText('Step 2 of 2');
  await expect(note).toHaveText(`${OLD_BACKUP.title} comes from a place macOS protects. ${ONE}`);
  await box.getByPlaceholder('delete').fill('delete');
  await box.getByRole('button', { name: 'Move 1 item to quarantine' }).click();
  await expect(box.getByRole('heading')).toHaveText('1 item moved to quarantine', { timeout: 30_000 });
  expect(exists(home, OLD_BACKUP.displayPath), 'the backup left its place').toBe(false);
  await box.getByRole('button', { name: 'Done' }).click();

  // The Quarantine page: the run says so while closed; the item says so once open; gone after Restore.
  await openSection(window, 'Quarantine');
  const run = window.getByTestId('quarantine-run');
  await expect(run.getByTestId('protected-run')).toHaveText('Holds an item from a place macOS protects: other programs on this Mac '
    + 'can read it here. Delete it for good when you are sure.');
  await expect(run.getByTestId('protected-item')).toHaveCount(0);
  await run.getByTestId('quarantine-run-toggle').click();
  await expect(run.getByTestId('protected-item')).toHaveText('Other programs on this Mac can read it here; macOS protects it only in its own place.');
  await window.getByTestId('quarantine-item').check();
  await window.getByTestId('restore-selected').click();
  // Back into a folder macOS protects: the app asks first, with the exact place (restore-protected-places FR-012).
  await expect(dialog(window).getByTestId('protected-restore-list')).toContainText(OLD_BACKUP.displayPath);
  await dialog(window).getByTestId('protected-restore-confirm').click();
  await expect(window.getByTestId('quarantine-note')).toHaveText('1 item restored');
  expect(exists(home, OLD_BACKUP.displayPath), 'the backup is back').toBe(true);
  await expect(window.getByTestId('protected-run')).toHaveCount(0);
  await expect(window.getByTestId('protected-item')).toHaveCount(0);
});

test('Remove app with its sandbox container ticked says other programs can read it in quarantine', async ({ window, home }) => {
  const container = '~/Library/Containers/org.mac-cleaner-fixture.Fixture';
  await mkdir(inHome(home, `${container}/Data`), { recursive: true });
  await writeFile(inHome(home, `${container}/Data/state.db`), 'x'.repeat(2000));
  await scan(window);
  await openSection(window, 'Apps and folders');
  await window.locator('section.list button.row').filter({ has: window.getByText('Fixture', { exact: true }) }).click();
  await window.getByTestId('remove-app').click();

  const box = dialog(window);
  await expect(box).toContainText('Step 1 of 2');
  const tick = box.getByRole('checkbox', { name: `Remove ${container}` });
  await expect(tick).toBeChecked();
  await expect(box.getByTestId('protected-app-note')).toHaveText(`Its sandbox container comes from a place macOS protects. ${ONE}`);
  await tick.uncheck();
  await expect(box.getByTestId('protected-app-note')).toHaveCount(0);
  await box.getByRole('button', { name: 'Cancel' }).click();
  expect(exists(home, container), 'nothing moved').toBe(true);
});

/**
 * A run recorded before this version (no mark stored), with one item and a group of two folders
 * from app containers, all still in quarantine. The run's retention ends far in the future.
 */
async function writeContainerRun(home: string): Promise<void> {
  const run = path.join(home, 'Library', 'Application Support', 'MacCleaner', 'Quarantine', '20261201-120000Z-containers');
  const group = { id: 'app-leftovers/containers#grouped', title: 'Containers of com.example.grouped', displayPath: '~/Library/Containers' };
  const places = [
    { n: 1, relative: 'Library/Containers/com.example.gone', title: 'Sandbox container of com.example.gone' },
    { n: 2, relative: 'Library/Containers/com.example.grouped.a', title: 'Sandbox container of com.example.grouped.a', group },
    { n: 3, relative: 'Library/Containers/com.example.grouped.b', title: 'Sandbox container of com.example.grouped.b', group },
  ];
  const items = [];
  for (const place of places) {
    const stored = path.join(run, 'items', String(place.n));
    await mkdir(stored, { recursive: true });
    await writeFile(path.join(stored, 'data.bin'), 'x'.repeat(1000));
    const stats = await lstat(stored);
    items.push({
      n: place.n,
      findingId: `app-leftovers/containers:${place.relative}`,
      ruleId: 'app-leftovers/containers',
      ruleVersion: 2,
      list: 'review',
      title: place.title,
      originalPath: path.join(home, place.relative),
      kind: 'folder',
      bytes: 4096,
      device: stats.dev,
      inode: stats.ino,
      state: 'moved',
      origin: 'removal',
      movedAt: '2026-12-01T12:00:00.000Z',
      ...(place.group === undefined ? {} : { group: place.group }),
    });
  }
  const manifest = {
    version: 1,
    runId: '20261201-120000Z-containers',
    createdAt: '2026-12-01T12:00:00.000Z',
    purgeAfter: '2099-01-01T00:00:00.000Z',
    mode: 'quarantine',
    items,
  };
  await writeFile(path.join(run, 'manifest.json'), JSON.stringify(manifest, null, 2), { mode: 0o600 });
}

test('The Quarantine page marks items from app containers in a run recorded before the mark, a group\'s folders too', async ({ window, home }) => {
  await writeContainerRun(home);
  await openSection(window, 'Quarantine');
  const run = window.getByTestId('quarantine-run');
  await expect(run.getByTestId('protected-run')).toHaveText('Holds 3 items from places macOS protects: other programs on this Mac '
    + 'can read them here. Delete them for good when you are sure.');
  await run.getByTestId('quarantine-run-toggle').click();
  await expect(run.getByTestId('protected-item').filter({ visible: true })).toHaveCount(1);
  await run.locator('details summary').click();
  await expect(run.getByTestId('protected-item').filter({ visible: true })).toHaveCount(3);
});
