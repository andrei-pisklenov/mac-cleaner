// The test fixture of the end-to-end tests: each test gets a fresh fake home and the built app
// (out/) started on it in e2e mode: a hidden window, no Dock icon, never activated. Playwright drives
// the hidden window through the DevTools protocol, so the user's focus stays where it is.
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { _electron as electron, expect, test as base } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';

import { appEnv, createFixtureHome, removeFixtureHome } from './fixtureHome.ts';

/** The desktop app's folder, whose built out/ the tests start. */
export const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** This worktree's Electron, which the tests start (the user's own Mac Cleaner may run beside them). */
const electronBundle = path.join(appDir, '..', '..', 'node_modules', 'electron', 'dist', 'Electron.app');

interface FrontApp {
  name: string;
  pid: number | null;
  executable: string | null;
}

/**
 * The frontmost app, from `lsappinfo info $(lsappinfo front)` (the same app as
 * `lsappinfo info -only name $(lsappinfo front)`). Its first line is `"Name" ASN:…`.
 */
export function frontmostApp(): FrontApp {
  const asn = execFileSync('lsappinfo', ['front'], { encoding: 'utf8' }).trim();
  const info = execFileSync('lsappinfo', ['info', asn], { encoding: 'utf8' });
  const name = /^\s*"(?<name>[^"]*)"\s+ASN:/m.exec(info)?.groups?.['name'];
  if (name === undefined) {
    throw new Error(`Cannot read the frontmost app from lsappinfo: ${info.slice(0, 500)}`);
  }
  const pid = /\bpid = (?<pid>\d+)/.exec(info)?.groups?.['pid'];
  const executable = /executable path="(?<path>[^"]*)"/.exec(info)?.groups?.['path'] ?? null;
  return { name, pid: pid === undefined ? null : Number(pid), executable };
}

/** True when the frontmost app is an Electron started from this worktree, as the tests do. */
export function isTestElectron(front: FrontApp): boolean {
  return front.executable?.startsWith(`${electronBundle}/`) ?? false;
}

/** The test app must never be the frontmost app (the user may switch apps during a run: that is fine). */
function expectNotFrontmost(app: ElectronApplication): void {
  const front = frontmostApp();
  expect(front.pid === app.process().pid || isTestElectron(front), `the test app took the focus: ${JSON.stringify(front)}`)
    .toBe(false);
}

/**
 * The environment of a test app: e2e mode, the fake home (none for the guard test) and the region
 * US, so that numbers and dates read "1,234", "1.5 GB" and "Dec 20, 2026" on a Mac of any region
 * (main/locale.ts); without any other MAC_CLEANER_* variable or a dev server URL left in the shell
 * (appEnv). `extra` overrides any of them, for example another region.
 */
export function testEnv(home: string | null, extra: Record<string, string> = {}): Record<string, string> {
  return appEnv({
    MAC_CLEANER_E2E: '1',
    MAC_CLEANER_REGION: 'US',
    ...(home === null ? {} : { MAC_CLEANER_SMOKE_HOME: home }),
    ...extra,
  });
}

/**
 * Waits until this worktree's Electron starts, before any test does. Right after `yarn install`
 * the electron package downloads and unpacks its binary on first use; two test workers doing that
 * at once, or a test starting a half-unpacked framework ("Library not loaded … extends beyond end
 * of file"), fail in ways that hide the cause. Run as Node (ELECTRON_RUN_AS_NODE), it shows no
 * window and no Dock icon, and still loads the whole framework.
 */
export async function waitForElectron(timeoutMs = 120_000): Promise<string> {
  // Importing the package downloads and unpacks the binary when it is missing (once, here).
  const { default: electronPath } = await import('electron') as unknown as { default: string };
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    let problem: string;
    try {
      return execFileSync(electronPath, ['-p', 'process.versions.electron'], {
        encoding: 'utf8',
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        timeout: 30_000,
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
    } catch (error: unknown) {
      const stderr = (error as { stderr?: string }).stderr?.trim();
      problem = stderr === undefined || stderr === '' ? String(error) : stderr;
    }
    if (Date.now() > deadline) {
      throw new Error(`Electron at ${electronPath} does not start (is it still being unpacked?): ${problem.slice(0, 500)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
}

/** Launches the app on `home`, checks it stays hidden, and returns it with its window. */
async function launch(
  home: string,
  extraEnv: Record<string, string>,
): Promise<{ app: ElectronApplication; window: Page }> {
  const app = await electron.launch({ args: [appDir], env: testEnv(home, extraEnv) });
  try {
    const window = await app.firstWindow();
    await expect(window.getByTestId('app-ready')).toBeAttached();
    await expectHidden(app);
    return { app, window };
  } catch (error: unknown) {
    // Never leave a hidden app without a Dock icon running: nobody could see or quit it.
    await app.close();
    throw error;
  }
}

/** The window is hidden and the app has no Dock icon. */
async function expectHidden(app: ElectronApplication): Promise<void> {
  const state = await app.evaluate(({ app: electron, BrowserWindow }) => ({
    visibleWindows: BrowserWindow.getAllWindows().filter((w) => w.isVisible()).length,
    dock: electron.dock?.isVisible() ?? false,
  }));
  expect(state).toEqual({ visibleWindows: 0, dock: false });
  expectNotFrontmost(app);
}

/**
 * Starts the app on `home`, runs `steps`, checks it stayed hidden, and always quits it. `extraEnv`
 * adds to the test environment (testEnv), for example `{ MAC_CLEANER_REGION: 'DE' }`.
 */
export async function withApp(
  home: string,
  steps: (window: Page, app: ElectronApplication) => Promise<void>,
  extraEnv: Record<string, string> = {},
): Promise<void> {
  const { app, window } = await launch(home, extraEnv);
  try {
    await steps(window, app);
    await expectHidden(app);
  } finally {
    await app.close();
  }
}

/** The settings the app saved in the fake home, or nothing before the first save. */
export async function savedSettings(home: string): Promise<Record<string, unknown>> {
  const file = path.join(home, 'Library', 'Application Support', 'Mac Cleaner', 'settings.json');
  try {
    return JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export const test = base.extend<{ home: string; app: ElectronApplication; window: Page }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright needs the destructuring pattern
  home: async ({}, use) => {
    const home = await createFixtureHome();
    await use(home);
    await removeFixtureHome(home);
  },
  app: async ({ home }, use) => {
    await withApp(home, (_window, app) => use(app));
  },
  window: async ({ app }, use) => {
    await use(await app.firstWindow());
  },
});

export { expect };
