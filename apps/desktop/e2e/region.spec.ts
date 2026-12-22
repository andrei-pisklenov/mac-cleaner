// Numbers and dates follow the Mac's region (spec mac-region-formats). The harness runs every test
// in the region US (app.ts); this one also starts the app in the region DE.
import type { Page } from '@playwright/test';

import { expect, test, withApp } from './app.ts';
import { scan } from './ui.ts';

/** The Overview's line under its heading after a scan: "Last scan today at <time> · <s> s · nothing was changed". */
async function lastScanLine(window: Page): Promise<string> {
  await scan(window);
  const line = window.locator('main .toolbar .sub');
  await expect(line).toContainText('Last scan today at');
  return (await line.textContent()) ?? '';
}

test('the window writes decimals and times in the Mac\'s region', async ({ home }) => {
  await withApp(home, async (window) => {
    const text = await lastScanLine(window);
    // en-DE: a decimal comma, a 24-hour time.
    expect(text).toMatch(/^Last scan today at \d{2}:\d{2} · \d+,\d s · nothing was changed$/);
  }, { MAC_CLEANER_REGION: 'DE' });
  await withApp(home, async (window) => {
    const text = await lastScanLine(window);
    // en-US: a decimal point, a 12-hour time with AM or PM.
    expect(text).toMatch(/^Last scan today at \d{1,2}:\d{2}\s[AP]M · \d+\.\d s · nothing was changed$/);
  });
});
