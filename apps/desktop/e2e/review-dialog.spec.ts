import { expect, test } from './app.ts';
import { exists, ITEMS } from './fixtureHome.ts';
import { dialog, groupRow, openSection, row, scan } from './ui.ts';

test('Needs review items: tick every warning at once, type delete, move to quarantine', async ({ window, home }) => {
  await scan(window);
  await openSection(window, 'Needs review');
  await row(window, ITEMS.installer).getByRole('checkbox').check();
  await row(window, ITEMS.oldTool).getByRole('checkbox').check();
  await groupRow(window, 'node_modules of old-app').getByRole('checkbox').check();
  await expect(window.locator('footer.abar')).toContainText('3 items selected');

  await window.getByTestId('remove-review-quarantine').click();
  const box = dialog(window);
  // Step 1: each warning once, the rows it covers under it; Continue once a row is ticked.
  await expect(box).toContainText('Step 1 of 2');
  await expect(box.getByRole('heading')).toHaveText('Move 3 items to quarantine?');
  const groups = box.locator('.warn-group');
  await expect(groups).toHaveCount(2);
  const rows = box.locator('.ack-item:not(.ack-group-all)');
  await expect(rows).toHaveCount(3);
  await expect(box).toContainText('0 of 3 ticked');
  const continueButton = box.getByRole('button', { name: 'Continue' });
  await expect(continueButton).toBeDisabled();

  // The two node_modules rows share the rule's warning: shown once, one tick for both.
  const modules = groups.filter({ hasText: 'node_modules of old-app' });
  await expect(modules.locator('.warn-group-text')).toHaveCount(1);
  await expect(modules.locator('.ack-item:not(.ack-group-all)')).toHaveCount(2);
  // Each box is named by the words it shows (WCAG 2.5.3), the group box then by its warning.
  await modules.getByRole('checkbox', { name: /^All \d+ under this warning: / }).check();
  await expect(box.getByTestId('ack-count')).toHaveText('2 of 3 ticked · 1 is left out');
  await expect(box.getByRole('checkbox', { name: 'I understand: node_modules of old-app' })).toBeChecked();
  await expect(continueButton).toBeEnabled();

  // Rows start closed: the path shows only when a row is opened, and opening ticks nothing.
  const installer = box.locator('details.ack-row').filter({ hasText: 'Old-Installer.dmg' });
  await expect(installer.locator('.ack-detail')).toBeHidden();
  await installer.locator('summary').click();
  await expect(installer.locator('.ack-detail')).toContainText(ITEMS.installer);
  await expect(box.getByRole('checkbox', { name: 'I understand: Old-Installer.dmg' })).not.toBeChecked();

  await box.getByRole('checkbox', { name: /^Tick all \d+: I have read every warning$/ }).check();
  await expect(box.getByTestId('ack-count')).toHaveText('3 of 3 ticked');
  await expect(box.getByRole('heading')).toHaveText('Move 3 items to quarantine?');
  await expect(rows.locator('input[type="checkbox"]:checked')).toHaveCount(3);
  await continueButton.click();

  // Step 2: only the word "delete", in lowercase, unlocks the button.
  await expect(box).toContainText('Step 2 of 2');
  await expect(box.getByRole('heading')).toHaveText('Move 3 items to quarantine?');
  const move = box.getByRole('button', { name: 'Move 3 items to quarantine' });
  const typed = box.getByPlaceholder('delete');
  await expect(move).toBeDisabled();
  await typed.fill('Delete');
  await expect(box).toContainText('Type the word delete in lowercase, nothing else.');
  await expect(move).toBeDisabled();
  await typed.fill('delete');
  await expect(move).toBeEnabled();
  await move.click();

  await expect(box.getByRole('heading')).toHaveText(/^3 items .*moved to quarantine$/);
  for (const item of [
    ITEMS.installer,
    ITEMS.oldTool,
    `${ITEMS.oldApp}/node_modules`,
    `${ITEMS.oldApp}/packages/lib/node_modules`,
  ]) {
    expect(exists(home, item), `${item} left its place`).toBe(false);
  }
  expect(exists(home, `${ITEMS.oldApp}/package.json`), 'the project itself stays').toBe(true);
  await box.getByRole('button', { name: 'Done' }).click();
  await expect(row(window, ITEMS.installer)).toHaveCount(0);
});

test('Needs review items: only the ticked items move, the rest stay selected in the list', async ({ window, home }) => {
  await scan(window);
  await openSection(window, 'Needs review');
  await row(window, ITEMS.installer).getByRole('checkbox').check();
  await row(window, ITEMS.oldTool).getByRole('checkbox').check();
  await window.getByTestId('remove-review-trash').click();

  const box = dialog(window);
  await expect(box.getByRole('heading')).toHaveText('Move 2 items to the Trash?');
  const continueButton = box.getByRole('button', { name: 'Continue' });
  await expect(continueButton).toBeDisabled();
  await box.getByRole('checkbox', { name: 'I understand: Old-Installer.dmg' }).check();
  // The heading and size follow the ticked item; the footer says one stays out.
  await expect(box.getByRole('heading')).toHaveText('Move 1 item to the Trash?');
  await expect(box.getByTestId('ack-count')).toHaveText('1 of 2 ticked · 1 is left out');
  await continueButton.click();

  await expect(box).toContainText('Step 2 of 2');
  await expect(box.getByRole('heading')).toHaveText('Move 1 item to the Trash?');
  // Back clears the typed word: a changed set of items needs it typed again.
  await box.getByPlaceholder('delete').fill('delete');
  await box.getByRole('button', { name: 'Back' }).click();
  await box.getByRole('checkbox', { name: 'I understand: node_modules of old-tool' }).check();
  await expect(box.getByTestId('ack-count')).toHaveText('2 of 2 ticked');
  await continueButton.click();
  await expect(box.getByRole('heading')).toHaveText('Move 2 items to the Trash?');
  await expect(box.getByPlaceholder('delete')).toHaveValue('');
  await expect(box.getByRole('button', { name: 'Move 2 items to the Trash' })).toBeDisabled();
  await box.getByRole('button', { name: 'Back' }).click();
  await box.getByRole('checkbox', { name: 'I understand: node_modules of old-tool' }).uncheck();
  await expect(box.getByTestId('ack-count')).toHaveText('1 of 2 ticked · 1 is left out');
  await continueButton.click();
  await box.getByPlaceholder('delete').fill('delete');
  await box.getByRole('button', { name: 'Move 1 item to the Trash' }).click();

  await expect(box.getByRole('heading')).toHaveText('1 item moved to the Trash');
  expect(exists(home, ITEMS.installer), 'the ticked installer left its place').toBe(false);
  expect(exists(home, ITEMS.oldTool), 'the unticked folder stays').toBe(true);
  await box.getByRole('button', { name: 'Done' }).click();
  await expect(row(window, ITEMS.installer)).toHaveCount(0);
  await expect(row(window, ITEMS.oldTool).getByRole('checkbox')).toBeChecked();
  await expect(window.locator('footer.abar')).toContainText('1 item selected');
});

test('Needs review items: Undo after moving only the ticked item puts back that item alone', async ({ window, home }) => {
  await scan(window);
  await openSection(window, 'Needs review');
  await row(window, ITEMS.installer).getByRole('checkbox').check();
  await row(window, ITEMS.oldTool).getByRole('checkbox').check();
  await window.getByTestId('remove-review-quarantine').click();

  const box = dialog(window);
  await box.getByRole('checkbox', { name: 'I understand: Old-Installer.dmg' }).check();
  await expect(box.getByTestId('ack-count')).toHaveText('1 of 2 ticked · 1 is left out');
  await box.getByRole('button', { name: 'Continue' }).click();
  await box.getByPlaceholder('delete').fill('delete');
  await box.getByRole('button', { name: 'Move 1 item to quarantine' }).click();

  await expect(box.getByRole('heading')).toHaveText('1 item moved to quarantine');
  expect(exists(home, ITEMS.installer), 'the ticked installer left its place').toBe(false);
  expect(exists(home, ITEMS.oldTool), 'the unticked folder stays').toBe(true);
  await expect(row(window, ITEMS.installer)).toHaveCount(0);

  await box.getByRole('button', { name: 'Undo' }).click();
  // Downloads is a folder macOS protects: Undo asks first, with the exact place (restore-protected-places FR-012).
  await expect(box.getByTestId('protected-restore-list')).toContainText(ITEMS.installer);
  await box.getByTestId('protected-restore-confirm').click();
  await expect(box.getByRole('heading')).toHaveText('1 item restored');
  expect(exists(home, ITEMS.installer), 'the installer is back').toBe(true);
  expect(exists(home, ITEMS.oldTool), 'the left-out folder was never touched').toBe(true);
  await box.getByRole('button', { name: 'Done' }).click();
  await expect(box).toHaveCount(0);

  // The restored item is back in the list, unticked; the left-out one is still selected.
  await expect(row(window, ITEMS.installer)).toBeVisible();
  await expect(row(window, ITEMS.installer).getByRole('checkbox')).not.toBeChecked();
  await expect(row(window, ITEMS.oldTool).getByRole('checkbox')).toBeChecked();
  await expect(window.locator('footer.abar')).toContainText('1 item selected');
});
