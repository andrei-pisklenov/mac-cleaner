import { statfs } from 'node:fs/promises';

import { expect, test } from './app.ts';

// A fake home never reads the space macOS can make free (no osascript), so the sidebar shows the
// one-line form. The two-line form ("N available of M", "X free · Y purgeable") is covered by the
// unit tests of diskLines (src/renderer/src/model/disk.test.ts), and so is the Time Machine
// snapshot hint under it.
test('the sidebar shows the fake home volume as "N free of M", with no purgeable line', async ({ window, home }) => {
  const stats = await statfs(home);
  const totalGb = (stats.blocks * stats.bsize) / 1e9;
  const line = window.getByTestId('disk-space');
  await expect(line).toHaveText(/^\d+(\.\d)? (bytes|KB|MB|GB|TB) free of \d+(\.\d)? (GB|TB)$/);
  await expect(line).toHaveAttribute('title', /Space no file uses now/);
  // The total is the volume's own, in decimal units as Finder shows them.
  const shown = /free of (?<value>[\d.]+) (?<unit>GB|TB)$/.exec((await line.textContent()) ?? '')?.groups;
  const shownGb = Number(shown?.['value']) * (shown?.['unit'] === 'TB' ? 1000 : 1);
  expect(Math.abs(shownGb - totalGb)).toBeLessThan(totalGb >= 1000 ? 50 : 1);
  await expect(window.getByTestId('disk-detail')).toHaveCount(0);
  // No Time Machine snapshot hint either: a fake home never asks tmutil.
  await expect(window.getByTestId('disk-snapshots')).toHaveCount(0);
  await expect(window.locator('.disk-purgeable')).toHaveCount(0);
});
