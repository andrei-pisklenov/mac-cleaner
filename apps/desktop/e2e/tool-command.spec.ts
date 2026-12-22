import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { expect, test } from './app.ts';
import { exists, inHome } from './fixtureHome.ts';
import { dialog, openSection, scan } from './ui.ts';

const CACHE = '~/.cache/uv';

/**
 * A stand-in uv in the fake home (`~/.local/bin/uv`, where the uv rule looks first; the tests'
 * probe runs no tool outside the fake home). It answers `uv cache dir` with the fake home's cache
 * and succeeds on `uv cache clean` without deleting anything.
 */
async function addFakeUv(home: string): Promise<void> {
  await mkdir(inHome(home, '~/.local/bin'), { recursive: true });
  await writeFile(inHome(home, '~/.local/bin/uv'), `#!/bin/sh
if [ "$1 $2" = "cache dir" ]; then echo "$HOME/.cache/uv"; exit 0; fi
if [ "$1 $2" = "cache clean" ]; then exit 0; fi
exit 2
`, { mode: 0o755 });
  await mkdir(path.join(inHome(home, CACHE), 'wheels'), { recursive: true });
  await writeFile(path.join(inHome(home, CACHE), 'wheels', 'package.whl'), 'x'.repeat(3000));
}

test('A tool command runs on its own, only after the "cannot be undone" tick', async ({ window, home }) => {
  await addFakeUv(home);
  await scan(window);
  await openSection(window, 'Safe to remove');
  const uvRow = window.locator('section.list .row-wrap').filter({ has: window.getByText('uv cache', { exact: true }) });
  // Never ticked with the other items: it has no checkbox.
  await expect(uvRow.getByRole('checkbox')).toHaveCount(0);
  await uvRow.locator('button.row').click();
  await window.getByTestId('run-command').click();

  const box = dialog(window);
  await expect(box.getByRole('heading')).toHaveText('Run uv cache clean?');
  await expect(box.getByTestId('command-warning')).toContainText('Deleted for good by the tool.');
  const run = box.getByTestId('confirm-clean');
  await expect(run).toBeDisabled();
  await box.getByTestId('confirm-final').check();
  await run.click();

  await expect(box.getByRole('heading')).toHaveText('1 item deleted');
  await expect(box).toContainText('measured before and after');
  // The stand-in deletes nothing; the real uv would empty its cache.
  expect(exists(home, CACHE)).toBe(true);
  await box.getByRole('button', { name: 'Done' }).click();
  await expect(uvRow).toHaveCount(0);
});
