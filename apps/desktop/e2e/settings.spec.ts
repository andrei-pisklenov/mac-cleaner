import { realpath } from 'node:fs/promises';
import path from 'node:path';

import type { Page } from '@playwright/test';

import { expect, savedSettings, test, withApp } from './app.ts';
import { ITEMS } from './fixtureHome.ts';
import { openSection, startSafeQuarantine } from './ui.ts';

test('Settings are saved, used by the removal dialog and kept after a restart', async ({ home }) => {
  const unusedSlider = (window: Page) => window.getByRole('slider', { name: /An app counts as unused after/ });
  await withApp(home, async (window, app) => {
    // Electron's own data stays in the fake home: userData next to the settings, Chromium's session
    // data in a new folder of this start inside it (runMode.ts sessionDataFolder).
    const fixtureData = path.join(await realpath(home), 'Library', 'Application Support', 'Mac Cleaner');
    const [userData, sessionData] = await app.evaluate(({ app: electronApp }) => [
      electronApp.getPath('userData'),
      electronApp.getPath('sessionData'),
    ]);
    expect(userData).toBe(fixtureData);
    expect(path.dirname(sessionData)).toBe(fixtureData);
    expect(path.basename(sessionData)).toMatch(/^Session-[0-9a-f]{16}$/);
    // The window's own session lives in memory: Chromium writes no storage for the page.
    const persistent = await app.evaluate(({ BrowserWindow }) => {
      return BrowserWindow.getAllWindows()[0]?.webContents.session.isPersistent();
    });
    expect(persistent).toBe(false);
    await openSection(window, 'Settings');
    const retention = window.getByRole('combobox');
    await expect(retention).toHaveValue('30');
    await retention.selectOption('7');
    const unused = unusedSlider(window);
    await expect(unused).toHaveValue('180');
    // A slider saves when it is let go: here a key press and its release.
    await unused.focus();
    await window.keyboard.press('ArrowRight');
    await expect(window.locator('label.slider').filter({ has: unused })).toContainText('190 days');
    await expect.poll(() => savedSettings(home)).toMatchObject({ retentionDays: 7, unusedAfterDays: 190 });

    // The quarantine confirmation shows the new retention.
    const box = await startSafeQuarantine(window, [ITEMS.pip]);
    await expect(box).toContainText('You can restore them for 7 days');
    await box.getByRole('button', { name: 'Cancel' }).click();
  });

  // A new start reads them back.
  await withApp(home, async (window) => {
    await openSection(window, 'Settings');
    await expect(window.getByRole('combobox')).toHaveValue('7');
    await expect(unusedSlider(window)).toHaveValue('190');
  });
});
