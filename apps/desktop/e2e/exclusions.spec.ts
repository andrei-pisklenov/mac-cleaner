import { expect, test } from './app.ts';
import { exists, ITEMS } from './fixtureHome.ts';
import { groupRow, openSection, row, scan } from './ui.ts';

test('"Never suggest this" hides an item, Undo and Settings bring it back', async ({ window, home }) => {
  await scan(window);
  await openSection(window, 'Safe to remove');

  // Hide the npm cache from its details, then undo it from the notice.
  await row(window, ITEMS.npm).locator('button.row').click();
  await window.getByTestId('exclude-item').click();
  await expect(window.getByTestId('hidden-notice')).toContainText('It will not be suggested again.');
  await expect(row(window, ITEMS.npm)).toHaveCount(0);
  await expect(window.getByTestId('hidden-note')).toBeVisible();
  await window.getByTestId('hidden-undo').click();
  await expect(window.getByTestId('hidden-notice')).toHaveCount(0);
  await expect(row(window, ITEMS.npm)).toBeVisible();

  // Hide it again; Settings lists it and suggests it again.
  await row(window, ITEMS.npm).locator('button.row').click();
  await window.getByTestId('exclude-item').click();
  await expect(row(window, ITEMS.npm)).toHaveCount(0);
  await window.getByTestId('hidden-note').click();
  await expect(window.locator('main h1')).toHaveText('Settings');
  const card = window.getByTestId('exclusions');
  await expect(card.locator('ul.exclusions > li')).toHaveCount(1);
  await expect(card).toContainText('npm cache');
  await expect(card).toContainText(ITEMS.npm);
  await card.getByTestId('unexclude').click();
  await expect(card).toContainText('Nothing is hidden.');

  await openSection(window, 'Safe to remove');
  await expect(row(window, ITEMS.npm)).toBeVisible();
  // Hiding changes nothing on disk.
  expect(exists(home, ITEMS.npm)).toBe(true);
});

test('"Never suggest this project" hides both folders of a project', async ({ window }) => {
  await scan(window);
  await openSection(window, 'Needs review');
  const project = groupRow(window, 'node_modules of old-app');
  await project.locator('button.row').click();
  // A group's details name its members and how each one goes.
  const details = window.getByRole('complementary', { name: 'Details' });
  await expect(details).toContainText('Folders · each one is checked again and moved on its own');
  await expect(details).toContainText('Each folder goes on its own, with the buttons below the list');
  await expect(window.getByTestId('exclude-item')).toHaveText('Never suggest this project');
  await window.getByTestId('exclude-item').click();
  await expect(project).toHaveCount(0);
  await expect(row(window, ITEMS.oldTool)).toBeVisible();
  await window.getByTestId('hidden-undo').click();
  await expect(project).toHaveCount(1);
});

test('"Never suggest anything this rule finds" hides every item of the rule, and Undo brings them back', async ({ window }) => {
  await scan(window);
  await openSection(window, 'Needs review');
  const project = groupRow(window, 'node_modules of old-app');
  await row(window, ITEMS.oldTool).locator('button.row').click();
  await window.getByTestId('exclude-rule').click();
  await expect(window.getByTestId('hidden-notice')).toContainText('Nothing this rule finds will be suggested again.');
  // Both projects' node_modules come from the one rule; the installer comes from another.
  await expect(row(window, ITEMS.oldTool)).toHaveCount(0);
  await expect(project).toHaveCount(0);
  await expect(row(window, ITEMS.installer)).toBeVisible();
  await window.getByTestId('hidden-undo').click();
  await expect(row(window, ITEMS.oldTool)).toBeVisible();
  await expect(project).toHaveCount(1);
});
