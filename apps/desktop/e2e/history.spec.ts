import { expect, test } from './app.ts';
import { ITEMS } from './fixtureHome.ts';
import { openSection, startSafeQuarantine } from './ui.ts';

test('History lists the confirmation, the move and the restore, newest first', async ({ window }) => {
  await openSection(window, 'History');
  await expect(window.getByText('Nothing has been removed yet.')).toBeVisible();

  const box = await startSafeQuarantine(window, [ITEMS.pip]);
  await box.getByTestId('confirm-clean').click();
  await expect(box.getByRole('heading')).toHaveText('1 item moved to quarantine');
  await box.getByRole('button', { name: 'Undo' }).click();
  await expect(box.getByRole('heading')).toHaveText('1 item restored');
  await box.getByRole('button', { name: 'Done' }).click();

  await openSection(window, 'History');
  const entries = window.locator('ul.history > li');
  // Only the labels and the path are checked: the exact lines and the statistics may grow.
  const chips = entries.locator('.chip');
  await expect(chips.first()).toHaveText('Restored');
  await expect(chips.filter({ hasText: 'To quarantine' })).toHaveCount(1);
  await expect(chips.filter({ hasText: 'Confirmed' })).toHaveCount(1);
  await expect(entries.filter({ hasText: 'Restored' }).first()).toContainText('Caches/pip');
  await expect(window.locator('.stats-band')).toBeVisible();
});
