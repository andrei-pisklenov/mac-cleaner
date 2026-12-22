import { describe, expect, it } from 'vitest';

import { displayLocale, testRegion } from './locale.ts';

describe('displayLocale', () => {
  it('is English with the Mac\'s region', () => {
    expect(displayLocale('DE')).toBe('en-DE');
    expect(displayLocale('US')).toBe('en-US');
    expect(displayLocale('CH')).toBe('en-CH');
  });

  it('falls back to plain English when Intl has no English for the region', () => {
    expect(displayLocale('RU')).toBe('en');
    expect(displayLocale('BR')).toBe('en');
  });

  it('falls back to plain English when the region is unknown or not a region code', () => {
    expect(displayLocale('')).toBe('en');
    expect(displayLocale('de')).toBe('en');
    expect(displayLocale('DEU')).toBe('en');
    expect(displayLocale('D-')).toBe('en');
  });
});

describe('testRegion', () => {
  it('takes MAC_CLEANER_REGION only in a test run', () => {
    expect(testRegion({ MAC_CLEANER_REGION: 'DE' }, true)).toBe('DE');
    expect(testRegion({ MAC_CLEANER_REGION: 'DE' }, false)).toBeUndefined();
    expect(testRegion({}, true)).toBeUndefined();
  });

  it('ignores a value that is not two capital letters', () => {
    expect(testRegion({ MAC_CLEANER_REGION: 'de' }, true)).toBeUndefined();
    expect(testRegion({ MAC_CLEANER_REGION: 'en-DE' }, true)).toBeUndefined();
  });
});
