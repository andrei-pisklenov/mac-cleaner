// Docker Desktop's disk: shown with its size while Docker is closed, in no total; Remove app leaves
// it unticked and warns while it is ticked (specs/20261223-160139-docker-space-explained/).
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { expect, test } from './app.ts';
import { exists, inHome } from './fixtureHome.ts';
import { dialog, openSection, row, scan } from './ui.ts';

const DISK = '~/Library/Containers/com.docker.docker';
const SETTINGS = '~/Library/Application Support/Docker Desktop';

/** A closed Docker Desktop: the app, its settings and a 3 MB disk file. */
async function addDocker(home: string): Promise<void> {
  const contents = inHome(home, '~/Applications/Docker.app/Contents');
  await mkdir(contents, { recursive: true });
  await writeFile(path.join(contents, 'Info.plist'), '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>'
  + '<key>CFBundleIdentifier</key><string>com.docker.docker</string></dict></plist>\n');
  await mkdir(inHome(home, `${DISK}/Data/vms/0/data`), { recursive: true });
  await writeFile(inHome(home, `${DISK}/Data/vms/0/data/Docker.raw`), 'x'.repeat(3_000_000));
  await mkdir(inHome(home, SETTINGS), { recursive: true });
  await writeFile(inHome(home, `${SETTINGS}/settings.json`), '{}');
}

test('Docker\'s disk shows in Needs review while Docker is closed, and in no total', async ({ window, home }) => {
  await addDocker(home);
  await scan(window);
  await openSection(window, 'Needs review');
  const item = row(window, DISK);
  await expect(item).toContainText('Docker\'s disk space');
  await expect(item).toContainText('Report only');
  await expect(item.locator('.row-size')).toHaveText('3.0 MB');
  await expect(item.getByRole('checkbox')).toHaveCount(0);
  // The only item of its section: the section's total leaves its size out.
  await expect(window.getByTestId('section-byTool')).toHaveText('Removed by its own tool · you run the command · 1 item');
  await expect(window.locator('footer.abar')).not.toContainText('MB');
  await expect(window.locator('nav.side').getByRole('button', { name: /^Needs review/ })).not.toContainText('MB');
  await item.locator('button.row').click();
  await expect(window.getByRole('complementary', { name: 'Details' })).toContainText('Do not delete this folder or its Docker.raw file by hand.');
});

test('Remove Docker leaves its disk unticked and in place, and warns while it is ticked', async ({ window, home }) => {
  await addDocker(home);
  await scan(window);
  await openSection(window, 'Apps and folders');
  await window.locator('section.list button.row').filter({ has: window.getByText('Docker', { exact: true }) }).click();
  await expect(window.getByTestId('part-holds')).toContainText('only copy of a database');
  await window.getByTestId('remove-app').click();

  const box = dialog(window);
  const disk = box.getByRole('checkbox', { name: `Remove ${DISK}` });
  await expect(disk).not.toBeChecked();
  await expect(box.getByRole('checkbox', { name: `Remove ${SETTINGS}` })).toBeChecked();
  await expect(box.getByTestId('holds-kept')).toBeVisible();
  await expect(box.getByTestId('holds-warning')).toHaveCount(0);
  await disk.check();
  await expect(box.getByTestId('holds-warning')).toContainText('only copy of a database or uploads. Back up what you need first.');
  await expect(box.getByTestId('protected-app-note')).toContainText('Its disk with images, containers and volumes comes from');
  await disk.uncheck();
  await expect(box.getByTestId('holds-warning')).toHaveCount(0);

  await box.getByRole('checkbox', { name: 'I understand' }).check();
  await box.getByRole('button', { name: 'Continue' }).click();
  await box.getByPlaceholder('delete').fill('delete');
  await box.getByTestId('confirm-remove-app').click();
  await expect(box.getByRole('heading')).toHaveText('Docker moved to the Trash');
  expect(exists(home, `${DISK}/Data/vms/0/data/Docker.raw`), 'the disk stays').toBe(true);
  expect(exists(home, SETTINGS), 'the settings went to quarantine').toBe(false);
});
