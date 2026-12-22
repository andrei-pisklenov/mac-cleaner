import { spawn } from 'node:child_process';
import path from 'node:path';

import { expect, test } from './app.ts';
import { exists, ITEMS } from './fixtureHome.ts';
import { groupRow, moveOldAppProject, OLD_APP_PROJECT, scan } from './ui.ts';

const IN_USE = 'A program has files or its working folder in this project; quit it first';

for (const [mode, where] of [['trash', 'the Trash'], ['quarantine', 'quarantine']] as const) {
  test(`a Needs review project moved to ${where} leaves the list and the selection`, async ({ window, home }) => {
    await scan(window);
    const box = await moveOldAppProject(window, mode);
    await expect(box.getByRole('heading')).toHaveText(`1 item (2 folders) moved to ${where}`);
    expect(exists(home, `${ITEMS.oldApp}/node_modules`)).toBe(false);
    expect(exists(home, `${ITEMS.oldApp}/packages/lib/node_modules`)).toBe(false);
    await box.getByRole('button', { name: 'Done' }).click();
    await expect(window.getByRole('checkbox', { name: OLD_APP_PROJECT })).toHaveCount(0);
    await expect(window.locator('footer.abar')).toContainText('0 items selected');
  });
}

test('a Needs review project a program uses is skipped: nothing moved, it stays unticked with the reason', async ({ window, home }) => {
  await scan(window);
  // A program that starts after the scan with its working folder in the project.
  const program = spawn('/bin/sleep', ['120'], { cwd: path.join(home, 'workspace', 'old-app'), stdio: 'ignore' });
  try {
    const box = await moveOldAppProject(window, 'trash');
    await expect(box.locator('#removal-title')).toHaveText('Nothing was moved to the Trash');
    await expect(box).toContainText('Skipped · 2 · they stay in the list');
    await expect(box).toContainText(IN_USE);
    expect(exists(home, `${ITEMS.oldApp}/node_modules`)).toBe(true);
    await box.getByRole('button', { name: 'Done' }).click();

    const groupBox = window.getByRole('checkbox', { name: OLD_APP_PROJECT });
    await expect(groupBox).not.toBeChecked();
    await expect(window.locator('footer.abar')).toContainText('0 items selected');
    await expect(groupRow(window, 'node_modules of old-app').getByTestId('skip-note')).toHaveText(`Skipped: ${IN_USE}`);
  } finally {
    program.kill();
  }
});
