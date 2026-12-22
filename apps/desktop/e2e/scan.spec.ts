import { expect, test } from './app.ts';
import { ITEMS } from './fixtureHome.ts';
import { groupRow, openSection, row, scan } from './ui.ts';

test('scans the fake home and lists its Safe and Needs review items', async ({ window }) => {
  await scan(window);

  await openSection(window, 'Safe to remove');
  // Safe items that can be moved now start ticked.
  for (const item of [ITEMS.pip, ITEMS.npm]) {
    await expect(row(window, item)).toBeVisible();
    await expect(row(window, item).getByRole('checkbox')).toBeChecked();
  }

  await openSection(window, 'Needs review');
  // Nothing in Needs review starts ticked.
  await expect(row(window, ITEMS.installer).getByRole('checkbox')).not.toBeChecked();
  await expect(row(window, ITEMS.oldTool).getByRole('checkbox')).not.toBeChecked();
  // One project's two node_modules folders are one row.
  await expect(groupRow(window, 'node_modules of old-app').getByRole('checkbox', { name: /^Select node_modules of old-app, 2 / })).not.toBeChecked();
});

test('a findings tab starts the scan itself before the first one', async ({ window }) => {
  await openSection(window, 'Safe to remove');
  await expect(window.getByTestId('list-empty')).toContainText('No scan yet');
  await expect(window.getByTestId('list-scan-again')).toHaveText('Scan this Mac');
  // No removal buttons without a report.
  await expect(window.getByTestId('remove-safe-quarantine')).toHaveCount(0);
  await window.getByTestId('list-scan-button').click();
  await expect(window.getByTestId('scan-done')).toBeAttached({ timeout: 60_000 });
  await expect(window.getByTestId('list-empty')).toHaveCount(0);
  await expect(row(window, ITEMS.pip)).toBeVisible();
  await expect(window.getByTestId('list-scan-again')).toHaveText('Scan again');
  await expect(window.getByTestId('remove-safe-quarantine')).toBeVisible();
});

test('the built window runs under the strict Content Security Policy', async ({ window }) => {
  // Added at build time (electron.vite.config.ts); a template change that drops it fails here.
  const csp = window.locator('meta[http-equiv="Content-Security-Policy"]');
  await expect(csp).toHaveCount(1);
  await expect(csp).toHaveAttribute('content', /default-src 'none'/);
  await expect(csp).toHaveAttribute('content', /script-src 'self'(;|$)/);
  await expect(csp).toHaveAttribute('content', /connect-src 'none'/);
});
