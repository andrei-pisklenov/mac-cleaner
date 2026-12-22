import { expect, test } from './app.ts';
import { addCustomRuleFolder, exists, ITEMS } from './fixtureHome.ts';
import { dialog, openSection, row, scan } from './ui.ts';

// The app adds a fixture custom rule on a fixture home only (src/main/smoke/customRule.ts).
const CUSTOM_ITEM = ITEMS.custom;

test('an item of a custom rule shows as Custom in Needs review, and only there', async ({ window, home }) => {
  await addCustomRuleFolder(home);
  await scan(window);

  await openSection(window, 'Needs review');
  const custom = row(window, CUSTOM_ITEM);
  await expect(custom.getByTestId('custom-chip')).toHaveText('Custom');
  await expect(custom.getByTestId('custom-chip'))
    .toHaveAttribute('title', 'Custom rule: written on this Mac; not reviewed by the Mac Cleaner project');
  // Global items carry no Custom chip.
  await expect(window.getByTestId('custom-chip')).toHaveCount(1);

  await custom.getByRole('button').first().click();
  await expect(window.getByTestId('custom-origin')).toContainText('Written on this Mac; not reviewed by the Mac Cleaner project');

  await openSection(window, 'Safe to remove');
  await expect(window.getByTestId('custom-chip')).toHaveCount(0);
});

test('an item of a custom rule goes to quarantine through the review dialog, and comes back', async ({ window, home }) => {
  await addCustomRuleFolder(home);
  await scan(window);
  await openSection(window, 'Needs review');
  await row(window, CUSTOM_ITEM).getByRole('checkbox').check();
  await window.getByTestId('remove-review-quarantine').click();
  const box = dialog(window);
  // The rule's risk is one of the warnings to tick, as for any Needs review item.
  await expect(box).toContainText('None: this rule runs only on a test home.');
  // One item, one warning: its own "I understand" tick (no "Tick all" box).
  await expect(box.getByRole('checkbox', { name: /^Tick all \d+: / })).toHaveCount(0);
  await box.getByRole('checkbox', { name: /^I understand: / }).check();
  await box.getByRole('button', { name: 'Continue' }).click();
  await box.getByPlaceholder('delete').fill('delete');
  await box.getByRole('button', { name: 'Move 1 item to quarantine' }).click();
  await expect(box.getByRole('heading')).toHaveText(/^1 item .*moved to quarantine$/);
  expect(exists(home, CUSTOM_ITEM), 'the custom item left its place').toBe(false);
  await box.getByRole('button', { name: 'Done' }).click();

  await openSection(window, 'Quarantine');
  await window.getByTestId('quarantine-run-toggle').click();
  await window.getByRole('checkbox', { name: 'Select Fixture cache (custom rule)' }).check();
  await window.getByTestId('restore-selected').click();
  await expect(window.getByTestId('quarantine-note')).toHaveText('1 item restored');
  expect(exists(home, CUSTOM_ITEM), 'the custom item is back').toBe(true);
});
