// The display locale of the window and of the scanner's text: English, the window's language, with
// the Mac's region (spec mac-region-formats). Chromium's own default follows the Mac's language,
// not its region, so index.ts reads the region from Electron and builds the tag here. No Electron
// here, so every case is unit-tested (locale.test.ts).

const REGION = /^[A-Z]{2}$/;

/**
 * `en-<region>` ("en-DE": "1.234,5", "20 Dec 2026, 16:31"), or plain `en` when the region is not
 * two capital letters (unknown) or Intl has no English for it (en-RU resolves to en).
 */
export function displayLocale(region: string): string {
  if (!REGION.test(region)) {
    return 'en';
  }
  const tag = `en-${region}`;
  return new Intl.NumberFormat(tag).resolvedOptions().locale === tag ? tag : 'en';
}

/**
 * The region a smoke or end-to-end run asks for (MAC_CLEANER_REGION, two capital letters), so that
 * its expected text is the same on every Mac; undefined outside a test run or when not set.
 */
export function testRegion(env: Readonly<Record<string, string | undefined>>, test: boolean): string | undefined {
  const region = env['MAC_CLEANER_REGION'];
  return test && region !== undefined && REGION.test(region) ? region : undefined;
}
