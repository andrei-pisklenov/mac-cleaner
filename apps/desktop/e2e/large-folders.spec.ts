import { expect, test } from './app.ts';
import { largeRow, openSection, scan } from './ui.ts';

test('Large folders measures the home folder and links a folder to its finding', async ({ window }) => {
  await scan(window);
  await openSection(window, 'Large folders');
  await window.getByTestId('large-measure').click();

  await expect(largeRow(window, 'workspace')).toBeVisible({ timeout: 30_000 });
  await expect(largeRow(window, 'Library')).toBeVisible();

  await largeRow(window, 'workspace').click();
  await expect(window.getByRole('navigation', { name: 'Path' })).toContainText('workspace');
  await largeRow(window, 'old-app').click();
  await expect(window.getByRole('navigation', { name: 'Path' })).toContainText('old-app');
  const link = window.getByTestId('large-finding');
  await expect(link).toBeVisible();
  await link.click();
  await expect(window.locator('main h1').first()).toHaveText('Needs review');

  // Back in Large folders, the trail leads home again.
  await openSection(window, 'Large folders');
  await window.getByRole('navigation', { name: 'Path' }).getByRole('button', { name: 'Home' }).click();
  await expect(largeRow(window, 'workspace')).toBeVisible();
});
