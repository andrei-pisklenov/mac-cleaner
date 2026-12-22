import { mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { expect, test } from './app.ts';
import { exists, inHome } from './fixtureHome.ts';
import { dialog, openSection, scan } from './ui.ts';

const DATA = '~/Library/Application Support/org.example.sample';
const SHARED = '~/Library/Caches/JetBrains/Sample2026';
const CACHE = '~/Library/Caches/org.example.sample';

/**
 * Two builds of one IDE in the fake home's Applications: Sample.app keeps its own data folder (by
 * bundle ID) and shares a JetBrains-style cache folder with Sample Beta.app.
 */
async function addSampleApps(home: string): Promise<void> {
  for (const [name, id] of [['Sample', 'org.example.sample'], ['Sample Beta', 'org.example.sample-beta']] as const) {
    await addApp(path.join(home, 'Applications'), name, id);
  }
  await mkdir(inHome(home, DATA), { recursive: true });
  await writeFile(path.join(inHome(home, DATA), 'settings.json'), '{}');
  await mkdir(inHome(home, SHARED), { recursive: true });
  await writeFile(path.join(inHome(home, SHARED), 'index'), 'x'.repeat(2000));
}

/** One IDE-like app bundle `<name>.app` in `folder`, with this bundle ID. */
async function addApp(folder: string, name: string, id: string): Promise<void> {
  const contents = path.join(folder, `${name}.app`, 'Contents');
  await mkdir(path.join(contents, 'MacOS'), { recursive: true });
  await mkdir(path.join(contents, 'Resources'), { recursive: true });
  await writeFile(path.join(contents, 'MacOS', name), 'x'.repeat(1000));
  await writeFile(path.join(contents, 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>${id}</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
</dict></plist>
`);
  await writeFile(path.join(contents, 'Resources', 'product-info.json'), '{"dataDirectoryName":"Sample2026","buildNumber":"1.0"}');
}

test('Remove an app: two steps, the typed word, its data to quarantine, shared folders stay', async ({ window, home }) => {
  await addSampleApps(home);
  await scan(window);
  await openSection(window, 'Apps and folders');
  await window.locator('section.list button.row').filter({ has: window.getByText('Sample', { exact: true }) }).click();
  await expect(window.getByTestId('shared-parts')).toContainText(SHARED);
  await window.getByTestId('remove-app').click();

  // Step 1: the app, its own data folder ticked, the shared folder named as staying.
  const box = dialog(window);
  await expect(box).toContainText('Step 1 of 2');
  await expect(box.getByRole('heading')).toHaveText('Remove Sample?');
  await expect(box.getByRole('checkbox', { name: `Remove ${DATA}` })).toBeChecked();
  // The folders that stay are one closed line; opening it names the shared folder.
  const stays = box.getByTestId('shared-stays');
  await expect(stays.getByText(SHARED)).toBeHidden();
  await stays.locator('summary').click();
  await expect(stays.getByText(SHARED)).toBeVisible();
  const continueButton = box.getByRole('button', { name: 'Continue' });
  await expect(continueButton).toBeDisabled();
  await box.getByRole('checkbox', { name: 'I understand' }).check();
  await continueButton.click();

  // Step 2: only "delete" in lowercase unlocks the button.
  await expect(box).toContainText('Step 2 of 2');
  const remove = box.getByTestId('confirm-remove-app');
  await expect(remove).toBeDisabled();
  await box.getByPlaceholder('delete').fill('Delete');
  await expect(box).toContainText('Type the word delete in lowercase, nothing else.');
  await expect(remove).toBeDisabled();
  await box.getByPlaceholder('delete').fill('delete');
  await remove.click();

  await expect(box.getByRole('heading')).toHaveText('Sample moved to the Trash');
  expect(exists(home, '~/Applications/Sample.app'), 'the app left its place').toBe(false);
  expect((await readdir(inHome(home, '~/.Trash'))).some((name) => name.startsWith('Sample.app')), 'the app is in the fake Trash').toBe(true);
  expect(exists(home, DATA), 'its own data went to quarantine').toBe(false);
  expect(exists(home, SHARED), 'the shared folder stays').toBe(true);
  expect(exists(home, '~/Applications/Sample Beta.app'), 'the other build stays').toBe(true);
  await box.getByRole('button', { name: 'Done' }).click();
  await expect(box).toHaveCount(0);

  // The data folder waits in Quarantine, the only item of its run.
  await openSection(window, 'Quarantine');
  const run = window.getByTestId('quarantine-run');
  await expect(run).toHaveCount(1);
  await run.getByTestId('quarantine-run-toggle').click();
  await expect(run.locator('li.pick')).toHaveCount(1);
  await expect(run.locator('li.pick .mono')).toHaveText(DATA);
});

test('Remove app: a click on a data folder\'s row ticks or unticks it, the app\'s own row does nothing', async ({ window, home }) => {
  await addSampleApps(home);
  // A second data folder of Sample's own, so the dialog shows the "All data folders" row.
  await mkdir(inHome(home, CACHE), { recursive: true });
  await writeFile(path.join(inHome(home, CACHE), 'cache.db'), 'x'.repeat(3000));
  await scan(window);
  await openSection(window, 'Apps and folders');
  await window.locator('section.list button.row').filter({ has: window.getByText('Sample', { exact: true }) }).click();
  await window.getByTestId('remove-app').click();

  const box = dialog(window);
  const data = box.getByRole('checkbox', { name: `Remove ${DATA}` });
  const cache = box.getByRole('checkbox', { name: `Remove ${CACHE}` });
  const all = box.getByRole('checkbox', { name: /^All data folders · \d+$/ });
  const total = box.locator('p.num').first();
  await expect(data).toBeChecked();
  await expect(cache).toBeChecked();
  const before = await total.textContent();

  // A click on the folder's path unticks it and the total drops; another ticks it again.
  const cacheRow = box.locator('li.pick').filter({ hasText: CACHE });
  await cacheRow.locator('.row-path').click();
  await expect(cache).not.toBeChecked();
  await expect(data).toBeChecked();
  await expect(total).not.toHaveText(before ?? '');
  await cacheRow.locator('.num').click();
  await expect(cache).toBeChecked();
  await expect(total).toHaveText(before ?? '');

  // The "All data folders" row does what its box does.
  const allRow = box.locator('li.pick').filter({ hasText: 'All data folders' });
  await allRow.getByText('All data folders · 2').click();
  await expect(data).not.toBeChecked();
  await expect(cache).not.toBeChecked();
  await allRow.getByText('All data folders · 2').click();
  await expect(data).toBeChecked();
  await expect(cache).toBeChecked();
  await expect(all).toBeChecked();

  await expect(cacheRow.locator('.pick-row')).toHaveCSS('cursor', 'pointer');

  // The app's own row has no box: a click on it changes nothing.
  await box.getByText('The app', { exact: true }).click();
  await expect(data).toBeChecked();
  await expect(cache).toBeChecked();
  await expect(box).toContainText('Step 1 of 2');
});

test('Remove app: with another copy of the app, a click on a data folder\'s row changes nothing', async ({ window, home }) => {
  await addSampleApps(home);
  // A second copy of Sample.app (same bundle ID) elsewhere: its data folders stay, their boxes are disabled.
  await addApp(path.join(home, 'Applications', 'Old'), 'Sample', 'org.example.sample');
  await scan(window);
  await openSection(window, 'Apps and folders');
  await window.locator('section.list button.row').filter({ has: window.getByText('Sample', { exact: true }) }).first().click();
  await window.getByTestId('remove-app').click();

  const box = dialog(window);
  const data = box.getByRole('checkbox', { name: `Remove ${DATA}` });
  await expect(data).toBeDisabled();
  await expect(data).not.toBeChecked();
  const row = box.locator('li.pick').filter({ hasText: DATA });
  // force: Playwright waits for a label of a disabled box to become enabled; the click must change nothing.
  await row.locator('.row-path').click({ force: true });
  await expect(data).not.toBeChecked();
  await expect(row.locator('.pick-row')).not.toHaveCSS('cursor', 'pointer');
});
