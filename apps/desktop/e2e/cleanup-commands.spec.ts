// The Terminal commands that clean Docker and Ollama: every option with its explanation, copied one
// by one, never run (specs/20261228-145953-cleanup-commands/).
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { ElectronApplication, Page } from '@playwright/test';

import { expect, test } from './app.ts';
import { inHome } from './fixtureHome.ts';
import { openSection, row, scan } from './ui.ts';

const DISK = '~/Library/Containers/com.docker.docker';
const MODELS = '~/.ollama/models';

async function write(home: string, file: string, content: string): Promise<void> {
  await mkdir(path.dirname(inHome(home, file)), { recursive: true });
  await writeFile(inHome(home, file), content);
}

/** A closed Docker Desktop whose docker command names its own socket, and notes every call. */
async function addDocker(home: string): Promise<void> {
  await write(home, '~/Applications/Docker.app/Contents/Info.plist', '<?xml version="1.0" encoding="UTF-8"?>\n'
  + '<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.docker.docker</string></dict></plist>\n');
  await write(home, `${DISK}/Data/vms/0/data/Docker.raw`, 'x'.repeat(3_000_000));
  await write(home, '~/.docker/bin/docker', '#!/bin/sh\necho "$@" >> "$(dirname "$0")/calls"\n'
  + `[ "$1" = context ] && echo "unix://${home}/.docker/run/docker.sock" && exit 0\nexit 1\n`);
  await chmod(inHome(home, '~/.docker/bin/docker'), 0o755);
}

const digest = (n: number): string => n.toString(16).padStart(64, '0');

/** Two versions of one model that share a file, and one model of its own. */
async function addModels(home: string): Promise<void> {
  const model = async (name: string, files: number[]): Promise<void> => {
    const layers = files.map((n) => ({ digest: `sha256:${digest(n)}`, mediaType: 'application/vnd.ollama.image.model' }));
    await write(home, `${MODELS}/manifests/registry.ollama.ai/library/${name}`, JSON.stringify({ layers }));
  };
  await model('gemma3/4b', [1, 9]);
  await model('gemma3/12b', [2, 9]);
  await model('llama3.2/latest', [3]);
  for (const [n, size] of [[1, 2], [2, 5], [3, 3], [9, 1]] as const) {
    await write(home, `${MODELS}/blobs/sha256-${digest(n)}`, 'x'.repeat(size * 1_024_000));
  }
}

/** Keeps what the app copies in the test app, so the user's own clipboard stays as it is. */
async function catchCopies(app: ElectronApplication): Promise<() => Promise<string[]>> {
  await app.evaluate(({ clipboard }) => {
    const copies: string[] = [];
    (globalThis as { copies?: string[] }).copies = copies;
    clipboard.writeText = (text: string) => {
      copies.push(text);
      return Promise.resolve();
    };
  });
  return () => app.evaluate(() => (globalThis as { copies?: string[] }).copies ?? []);
}

async function openDetails(window: Page, item: string): Promise<ReturnType<Page['getByRole']>> {
  await scan(window);
  await openSection(window, 'Needs review');
  await expect(row(window, item)).toContainText('Commands in its details');
  await row(window, item).locator('button.row').click();
  return window.getByRole('complementary', { name: 'Details' });
}

test('Docker\'s disk shows every way to clean it, and copies one command at a time', async ({ window, home, app }) => {
  await addDocker(home);
  const copies = await catchCopies(app);
  const details = await openDetails(window, DISK);
  await expect(details.getByTestId('cleanup-note')).toContainText('Open Docker Desktop first.');
  await expect(details.getByRole('heading', { level: 4 }))
    .toHaveText(['Containers', 'Images', 'Volumes', 'Everything unused except volumes']);
  const options = details.getByTestId('cleanup-option');
  await expect(options).toHaveCount(11);

  const volume = options.filter({ hasText: 'docker volume rm VOLUME_NAME' });
  await expect(volume).toContainText('Replace VOLUME_NAME with the real name.');
  await expect(volume).toContainText('No, it deletes at once');
  await expect(volume).toContainText('Without a backup the data is gone for good.');
  await expect(options.filter({ hasText: 'docker volume prune -a' })).toContainText('Not advised');
  await expect(options.filter({ hasText: 'docker ps -a' })).toContainText('Deletes nothing.');

  await details.getByRole('button', { name: 'Copy: One volume' }).click();
  await expect(details.getByRole('button', { name: 'Copied: One volume' })).toBeVisible();
  await details.getByRole('button', { name: 'Copy: All stopped containers' }).click();
  await expect(details.getByRole('button', { name: /^Copied/ })).toHaveCount(1);
  expect(await copies()).toEqual(['docker volume rm VOLUME_NAME', 'docker container prune']);
  await expect(details).toContainText('Mac Cleaner never runs these commands.');

  // Copying asks Docker nothing: only the scan's own reading calls were made.
  const calls = (await readFile(inHome(home, '~/.docker/bin/calls'), 'utf8')).trim().split('\n');
  expect(calls.filter((call) => !/^context inspect |system df /.test(call))).toEqual([]);
});

test('each Ollama model has its own command and size', async ({ window, home, app }) => {
  await addModels(home);
  const copies = await catchCopies(app);
  const details = await openDetails(window, MODELS);
  const options = details.getByTestId('cleanup-option');
  await expect(options.locator('code')).toHaveText([
    'ollama rm gemma3:12b',
    'ollama rm gemma3:4b',
    'ollama rm llama3.2:latest',
    'ollama rm gemma3:12b gemma3:4b llama3.2:latest',
  ]);
  // The file two versions share is freed only when both go.
  await expect(options.locator('.num')).toHaveText(['Frees 5.1 MB', 'Frees 2.0 MB', 'Frees 3.1 MB', 'Frees 11.3 MB']);
  await details.getByRole('button', { name: 'Copy: gemma3:4b' }).click();
  await expect(details.getByRole('button', { name: 'Copied: gemma3:4b' })).toBeVisible();
  expect(await copies()).toEqual(['ollama rm gemma3:4b']);
});
