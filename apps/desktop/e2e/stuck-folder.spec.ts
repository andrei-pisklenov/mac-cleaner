// A file macOS never answers for: a named pipe nobody writes to, in the fake home. Opening it holds
// up a scan exactly as a folder whose provider or disk does not answer. The limits are the real ones
// (5 seconds until the window says so, 20 until it is skipped), so this test takes about half a minute.
import { execFileSync } from 'node:child_process';
import path from 'node:path';

import { expect, test } from './app.ts';
import { ITEMS } from './fixtureHome.ts';
import { openSection, row } from './ui.ts';

test('a scan says what it waits for, stops at once, and otherwise skips the folder', async ({ home, window }) => {
  execFileSync('/usr/bin/mkfifo', [path.join(home, '.npmrc')]);
  await openSection(window, 'Overview');

  await window.getByTestId('scan-button').click();
  await expect(window.getByTestId('scan-waiting')).toContainText('Waiting for macOS to answer for ~/.npmrc');
  const stopped = Date.now();
  await window.getByTestId('scan-stop').click();
  await expect(window.getByText('The scan was stopped. Nothing was changed.')).toBeVisible({ timeout: 2_000 });
  expect(Date.now() - stopped).toBeLessThan(2_000);

  await window.getByTestId('scan-button').click();
  await expect(window.getByTestId('scan-done')).toBeAttached({ timeout: 60_000 });
  await expect(window.locator('main')).toContainText('Skipped folder · ~/.npmrc: macOS did not answer within 20 seconds');
  await openSection(window, 'Safe to remove');
  await expect(row(window, ITEMS.pip)).toBeVisible();
  // The npm rule could not read its settings, so nothing of npm is offered.
  await expect(row(window, ITEMS.npm)).toHaveCount(0);

  // The app quits although a scan is held up: the test's end closes it, and would time out otherwise.
  await openSection(window, 'Overview');
  await window.getByTestId('scan-button').click();
  await expect(window.getByTestId('scan-waiting')).toBeVisible();
});
