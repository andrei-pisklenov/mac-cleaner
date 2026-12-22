import { chmodSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test } from './app.ts';
import { exists, ITEMS } from './fixtureHome.ts';
import { dialog, openSection, row, scan, startSafeQuarantine, tickOnly } from './ui.ts';

test('moves one Safe item to quarantine, and Undo puts it back', async ({ window, home }) => {
  const box = await startSafeQuarantine(window, [ITEMS.pip]);
  await expect(window.locator('footer.abar')).toContainText('1 item selected');
  await expect(box.getByRole('heading')).toHaveText('Move 1 item to quarantine?');
  await expect(box.locator('.mini-list li')).toHaveCount(1);
  await expect(box.locator('.mini-list li')).toContainText('pip cache');
  await expect(box).toContainText('You can restore them for 30 days');

  await box.getByTestId('confirm-clean').click();
  await expect(box.getByRole('heading')).toHaveText('1 item moved to quarantine');
  expect(exists(home, ITEMS.pip), 'pip cache left its place').toBe(false);
  expect(exists(home, ITEMS.npm), 'the unticked npm cache stays').toBe(true);
  await expect(row(window, ITEMS.pip)).toHaveCount(0);

  await box.getByRole('button', { name: 'Undo' }).click();
  await expect(box.getByRole('heading')).toHaveText('1 item restored');
  expect(exists(home, ITEMS.pip), 'pip cache is back').toBe(true);
  await box.getByRole('button', { name: 'Done' }).click();
  await expect(box).toHaveCount(0);
  await expect(row(window, ITEMS.pip)).toBeVisible();
});

test('Cancel in the confirmation removes nothing', async ({ window, home }) => {
  await scan(window);
  await openSection(window, 'Safe to remove');
  // A half-ticked list (the scan ticked every Safe item): tickOnly still starts from no tick.
  await row(window, ITEMS.npm).getByRole('checkbox').uncheck();
  await expect.poll(() => window.getByTestId('select-all').evaluate((box: HTMLInputElement) => box.indeterminate)).toBe(true);
  await tickOnly(window, [ITEMS.pip, ITEMS.npm]);
  await window.getByTestId('remove-safe-permanent').click();
  const box = dialog(window);
  await expect(box.getByRole('heading')).toHaveText('Delete 2 items for good?');
  // Deleting for good needs the "cannot be undone" tick first.
  await expect(box.getByTestId('confirm-clean')).toBeDisabled();
  await box.getByTestId('confirm-final').check();
  await expect(box.getByTestId('confirm-clean')).toBeEnabled();
  await box.getByRole('button', { name: 'Cancel' }).click();
  await expect(box).toHaveCount(0);
  expect(exists(home, ITEMS.pip)).toBe(true);
  expect(exists(home, ITEMS.npm)).toBe(true);
});

test('an item deleted for good only in part is listed apart, and its row says to scan again', async ({ window, home }) => {
  // A part the delete can remove, so it stops after deleting something (restore-protected-places FR-007).
  mkdirSync(path.join(home, '.npm/_cacache/content-v2'), { recursive: true });
  writeFileSync(path.join(home, '.npm/_cacache/content-v2/blob'), 'deletable');
  await scan(window);
  await openSection(window, 'Safe to remove');
  await tickOnly(window, [ITEMS.npm]);
  // A folder inside it that its files cannot be deleted from: the move to quarantine works, the
  // purge right after it stops halfway.
  chmodSync(path.join(home, '.npm/_cacache/index-v5'), 0o500);
  try {
    await window.getByTestId('remove-safe-permanent').click();
    const box = dialog(window);
    await box.getByTestId('confirm-final').check();
    await box.getByTestId('confirm-clean').click();
    await expect(box.locator('#removal-title')).toHaveText('The removal did not finish', { timeout: 30_000 });
    await expect(box.getByTestId('failed-items'))
      .toContainText('Did not finish, part of it may be gone; scan again · 1 · it stays in the list');
    await expect(box.getByTestId('failed-items')).toContainText('Partly deleted; the rest stays in Quarantine');
    await expect(box).not.toContainText('Skipped ·');
    await box.getByRole('button', { name: 'Done' }).click();

    await expect(row(window, ITEMS.npm).getByRole('checkbox')).not.toBeChecked();
    const note = row(window, ITEMS.npm).getByTestId('skip-note');
    await expect(note).toHaveAttribute('data-failed', 'true');
    await expect(note).toHaveText(/^Did not finish, part of it may be gone; scan again · Partly deleted; /u);
  } finally {
    // The rest lies in the fake home's quarantine now: let the test's cleanup delete it.
    const locked = readdirSync(home, { recursive: true, encoding: 'utf8' }).filter((p) => path.basename(p) === 'index-v5');
    for (const relative of locked) {
      chmodSync(path.join(home, relative), 0o700);
    }
  }
});

test('an item whose delete for good deleted nothing stays in quarantine, and Undo puts it back (restore-protected-places FR-008)', async ({ window, home }) => {
  await scan(window);
  await openSection(window, 'Safe to remove');
  await tickOnly(window, [ITEMS.npm]);
  // Its only folder's file cannot be deleted: the delete removes nothing at all.
  chmodSync(path.join(home, '.npm/_cacache/index-v5'), 0o500);
  try {
    await window.getByTestId('remove-safe-permanent').click();
    const box = dialog(window);
    await box.getByTestId('confirm-final').check();
    await box.getByTestId('confirm-clean').click();
    await expect(box.getByRole('heading')).toHaveText('1 item moved to quarantine', { timeout: 30_000 });
    await expect(box).not.toContainText('Partly deleted');
    await box.getByRole('button', { name: 'Undo' }).click();
    await expect(box.getByRole('heading')).toHaveText('1 item restored');
    expect(exists(home, ITEMS.npm), 'the npm cache is back').toBe(true);
  } finally {
    const locked = readdirSync(home, { recursive: true, encoding: 'utf8' }).filter((p) => path.basename(p) === 'index-v5');
    for (const relative of locked) {
      chmodSync(path.join(home, relative), 0o700);
    }
  }
});

test('after a removal the Overview card counts what the sidebar counts', async ({ window }) => {
  const box = await startSafeQuarantine(window, [ITEMS.npm, ITEMS.pip]);
  await box.getByTestId('confirm-clean').click();
  await expect(box.getByRole('heading')).toHaveText('2 items moved to quarantine');
  await box.getByRole('button', { name: 'Done' }).click();

  // The sidebar drops removed items at once; the Overview card says the same, not the scan's total.
  await openSection(window, 'Overview');
  const badge = await window.locator('nav.side').getByRole('button', { name: /^Safe to remove/ }).locator('.badge').textContent();
  expect(badge).not.toBeNull();
  const card = window.locator('.link-card').filter({ hasText: 'Safe to remove' });
  await expect(card.locator('.big-number')).toHaveText(badge ?? '');
});
