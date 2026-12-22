import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { test as base, expect } from '@playwright/test';
import electronPath from 'electron';

import { appDir, testEnv } from './app.ts';

// The e2e mode clicks removal buttons, so it must never start on the real home folder.
base('e2e mode quits at once without a fake home', async () => {
  const child = spawn(electronPath as unknown as string, [appDir], { env: testEnv(null), stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (chunk: Buffer) => {
    stderr += chunk.toString();
  });
  const code = await new Promise<number | null>((resolve) => {
    const timer = setTimeout(() => {
      child.kill();
      resolve(null);
    }, 20_000);
    child.on('exit', (exitCode) => {
      clearTimeout(timer);
      resolve(exitCode);
    });
  });
  expect(code).toBe(1);
  expect(stderr).toContain('MAC_CLEANER_E2E needs a fixture home');
});

// A refused start ends before Chromium starts, so Chromium never writes into a data folder the app
// did not check (specs/20261221-122204-data-files-no-links/, FR-008). --user-data-dir stands in
// for Electron's default data folder (the real ~/Library/Application Support/Mac Cleaner), so this
// test never touches the real one: it must stay empty.
base('a refused start writes nothing into Electron\'s data folder', async () => {
  const folder = path.join(realpathSync(mkdtempSync(path.join(tmpdir(), 'mac-cleaner-refused-start-'))), 'Mac Cleaner');
  mkdirSync(folder);
  const child = spawn(electronPath as unknown as string, [appDir, `--user-data-dir=${folder}`], {
    env: testEnv(null),
    stdio: ['ignore', 'ignore', 'ignore'],
  });
  const code = await new Promise<number | null>((resolve) => {
    const timer = setTimeout(() => {
      child.kill();
      resolve(null);
    }, 20_000);
    child.on('exit', (exitCode) => {
      clearTimeout(timer);
      resolve(exitCode);
    });
  });
  expect(code).toBe(1);
  expect(readdirSync(folder)).toEqual([]);
});
