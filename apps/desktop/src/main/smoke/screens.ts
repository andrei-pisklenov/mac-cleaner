// Screenshots of the hidden window for a visual check, and the clicks that get there.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { nativeTheme } from 'electron';
import type { BrowserWindow } from 'electron';

import { PAGE_HELPERS } from './pageChecks.ts';

/** Clicks the first button whose text contains `text` (or matching `selector`), like a user. */
export function click(win: BrowserWindow, target: { text?: string; selector?: string }): Promise<boolean> {
  return win.webContents.executeJavaScript(`(() => {
    const t = ${JSON.stringify(target)};
    const el = t.selector
      ? document.querySelector(t.selector)
      : [...document.querySelectorAll('button')].find((b) => b.textContent.includes(t.text));
    if (!el) return false;
    el.click();
    return true;
  })()`) as Promise<boolean>;
}

/** Waits up to `timeoutMs` for an element matching `selector`; false when none came. */
export function waitFor(win: BrowserWindow, selector: string, timeoutMs: number): Promise<boolean> {
  return win.webContents.executeJavaScript(`(async () => {${PAGE_HELPERS}
    return until(() => document.querySelector(${JSON.stringify(selector)}) !== null, ${String(timeoutMs)});
  })()`) as Promise<boolean>;
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export async function screenshot(win: BrowserWindow, dir: string, name: string): Promise<void> {
  await pause(400);
  const image = await win.webContents.capturePage();
  await writeFile(path.join(dir, `${name}.png`), image.toPNG());
}

/**
 * A developer tool, from source only: scans the real home through the UI, then captures every page
 * in light and dark. The app is read only in this run (runMode.ts); each confirmation dialog is
 * opened for its picture and cancelled. Items that are not on this Mac are skipped.
 */
export async function captureScreens(win: BrowserWindow, dir: string): Promise<string[]> {
  await mkdir(dir, { recursive: true });
  win.setContentSize(1240, 820);
  await click(win, { selector: '[data-testid="scan-button"]' });
  if (!(await waitFor(win, '[data-testid="scan-done"]', 600_000))) {
    throw new Error('The scan did not finish in the UI');
  }
  const saved: string[] = [];
  for (const theme of ['light', 'dark'] as const) {
    nativeTheme.themeSource = theme;
    await click(win, { text: 'Overview' });
    await screenshot(win, dir, `overview-${theme}`);
    await click(win, { text: 'Safe to remove' });
    await screenshot(win, dir, `safe-${theme}`);
    // The details of two Safe items with notes of their own, by rule title, when this Mac has them.
    for (const [title, name] of [['Docker build cache', 'safe-docker'], ['npx cache', 'safe-npx']] as const) {
      if (await click(win, { text: title })) {
        await screenshot(win, dir, `${name}-${theme}`);
      }
    }
    await click(win, { text: 'Apps and folders' });
    await screenshot(win, dir, `apps-${theme}`);
    // The first app in the list, with its details.
    if (await click(win, { selector: 'button.row.apps-grid' })) {
      await screenshot(win, dir, `apps-details-${theme}`);
      // The remove-app dialog, cancelled right away.
      if (await click(win, { selector: '[data-testid="remove-app"]' })) {
        await screenshot(win, dir, `remove-app-${theme}`);
        await click(win, { text: 'Cancel' });
      }
    }
    // Open each confirmation for its picture and cancel it.
    await click(win, { text: 'Safe to remove' });
    for (const mode of ['trash', 'quarantine', 'permanent']) {
      if (await click(win, { selector: `[data-testid="remove-safe-${mode}"]` })) {
        await screenshot(win, dir, `confirm-safe-${mode}-${theme}`);
        await click(win, { text: 'Cancel' });
      }
    }
    // The Docker build cache runs on its own, from its details, with its own warning.
    if (await click(win, { text: 'Docker build cache' }) && await click(win, { selector: '[data-testid="run-command"]' })) {
      await screenshot(win, dir, `confirm-safe-docker-${theme}`);
      await click(win, { text: 'Cancel' });
    }
    await click(win, { text: 'Needs review' });
    await screenshot(win, dir, `review-${theme}`);
    await click(win, { selector: '.row-wrap input[type="checkbox"]' });
    for (const mode of ['quarantine', 'trash']) {
      if (await click(win, { selector: `[data-testid="remove-review-${mode}"]` })) {
        await screenshot(win, dir, `confirm-review-${mode}-${theme}`);
        await click(win, { text: 'Cancel' });
      }
    }
    await click(win, { selector: '.row-wrap input[type="checkbox"]' });
    // A project's node_modules folders: one row, its inspector and its one tick.
    const groupInput = 'input[aria-label$=" folders"]';
    const groupBox = `.row-wrap ${groupInput}`;
    if (await click(win, { selector: `.row-wrap:has(${groupInput}) button.row` })) {
      await screenshot(win, dir, `review-group-${theme}`);
      await click(win, { selector: groupBox });
      if (await click(win, { selector: '[data-testid="remove-review-quarantine"]' })) {
        await screenshot(win, dir, `confirm-review-group-${theme}`);
        await click(win, { text: 'Cancel' });
      }
      await click(win, { selector: groupBox });
    }
    const leftover = await click(win, { text: 'Sandbox container of ' })
      || await click(win, { text: 'App data of ' })
      || await click(win, { text: 'Cache of ' });
    if (leftover) {
      await screenshot(win, dir, `review-leftover-${theme}`);
    }
    const openedSystem = await win.webContents.executeJavaScript(`(() => {
      const button = [...document.querySelectorAll('.side button')].find((b) => b.textContent.includes('System'));
      button?.click();
      return button !== undefined;
    })()`) as boolean;
    if (openedSystem) {
      await pause(300);
      await screenshot(win, dir, `system-${theme}`);
      if (await click(win, { text: 'Old logs in ' })) {
        await screenshot(win, dir, `system-logs-${theme}`);
      }
      if (await click(win, { text: 'Launch ' })) {
        await screenshot(win, dir, `system-launch-job-${theme}`);
      }
    }
    for (const page of ['Quarantine', 'History', 'Settings']) {
      await click(win, { text: page });
      // Open the grouped entries (a project's folders), so the screenshot shows them.
      await win.webContents.executeJavaScript(`(async () => {${PAGE_HELPERS}
        await sleep(300);
        document.querySelectorAll('details').forEach((d) => { d.open = true; });
      })()`);
      await screenshot(win, dir, `${page.toLowerCase()}-${theme}`);
    }
    if (await click(win, { text: 'Docker volumes' })) {
      await screenshot(win, dir, `review-docker-volumes-${theme}`);
    }
    if (await click(win, { text: 'Installers' }) || await click(win, { text: '.dmg' })) {
      await screenshot(win, dir, `review-installer-${theme}`);
    }
    saved.push(theme);
  }
  nativeTheme.themeSource = 'system';
  return saved;
}

/**
 * Fixture home only, with the purge dialog of the Quarantine checks open: the dialog, then the
 * page behind it with one item ticked. Leaves the dialog open again for the checks to confirm.
 */
export async function captureQuarantineScreens(win: BrowserWindow, dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  win.setContentSize(1240, 820);
  for (const theme of ['light', 'dark'] as const) {
    nativeTheme.themeSource = theme;
    await screenshot(win, dir, `quarantine-purge-${theme}`);
  }
  await click(win, { text: 'Cancel' });
  for (const theme of ['light', 'dark'] as const) {
    nativeTheme.themeSource = theme;
    await screenshot(win, dir, `quarantine-selected-${theme}`);
  }
  nativeTheme.themeSource = 'system';
  await click(win, { selector: '[data-testid="purge-selected"]' });
  await win.webContents.executeJavaScript(`(async () => {${PAGE_HELPERS}
    await until(() => document.querySelector('[data-testid="purge-typed"]') !== null);
    typeInto(document.querySelector('[data-testid="purge-typed"]'), 'delete');
    await sleep(50);
  })()`);
}

/** Fixture home only, after the removal checks: the statistics on Overview and History. */
export async function captureStatsScreens(win: BrowserWindow, dir: string): Promise<string[]> {
  await mkdir(dir, { recursive: true });
  win.setContentSize(1240, 820);
  const saved: string[] = [];
  for (const theme of ['light', 'dark'] as const) {
    nativeTheme.themeSource = theme;
    await click(win, { text: 'Overview' });
    await waitFor(win, '[data-testid="stats-line"]', 5000);
    await screenshot(win, dir, `stats-overview-${theme}`);
    await click(win, { text: 'History' });
    await waitFor(win, '.stats-band', 5000);
    await screenshot(win, dir, `stats-history-${theme}`);
    saved.push(theme);
  }
  nativeTheme.themeSource = 'system';
  return saved;
}
