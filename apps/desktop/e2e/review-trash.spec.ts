import { readdir } from 'node:fs/promises';

import { expect, test } from './app.ts';
import { exists, inHome, ITEMS } from './fixtureHome.ts';
import { dialog, openSection, row, scan } from './ui.ts';

test('Needs review items to the Trash: both steps warn what is given up', async ({ window, home }) => {
  await scan(window);
  await openSection(window, 'Needs review');
  await row(window, ITEMS.installer).getByRole('checkbox').check();
  await window.getByTestId('remove-review-trash').click();

  const box = dialog(window);
  await expect(box).toContainText('Step 1 of 2');
  await expect(box.getByRole('heading')).toHaveText('Move 1 item to the Trash?');
  const warning = box.getByTestId('review-trash-warning');
  await expect(warning).toContainText('Mac Cleaner cannot follow them into the Trash.');
  await expect(warning).toContainText('Move to Quarantine keeps them restorable for 30 days.');
  await box.getByRole('checkbox', { name: 'I understand: Old-Installer.dmg' }).check();
  await box.getByRole('button', { name: 'Continue' }).click();

  await expect(box).toContainText('Step 2 of 2');
  await expect(warning).toContainText('Mac Cleaner cannot follow them into the Trash.');
  await expect(warning).toContainText('Move to Quarantine keeps them restorable for 30 days.');
  await box.getByPlaceholder('delete').fill('delete');
  await box.getByRole('button', { name: 'Move 1 item to the Trash' }).click();

  await expect(box.getByRole('heading')).toHaveText('1 item moved to the Trash');
  expect(exists(home, ITEMS.installer), 'the installer left its place').toBe(false);
  // The app's stand-in Trash in the fake home (Finder's own is never used by the tests).
  const trashed = await readdir(inHome(home, '~/.Trash'));
  expect(trashed.some((name) => name.startsWith('Old-Installer.dmg')), 'the installer is in the fake Trash').toBe(true);
  await box.getByRole('button', { name: 'Done' }).click();
  await expect(row(window, ITEMS.installer)).toHaveCount(0);
});
