import { afterEach, describe, expect, it } from 'vitest';

import { dateFormat, formatNumber, plural, setDisplayLocale } from './format.ts';
import { formatBytes } from './measure/size.ts';

afterEach(() => {
  setDisplayLocale(undefined);
});

describe('display locale', () => {
  it('writes the process default (en-US in tests, vitest.config.ts) until a locale is set', () => {
    expect(formatNumber(1234)).toBe('1,234');
    expect(plural(1234, 'file', 'files')).toBe('1,234 files');
    expect(formatBytes(1_500_000_000)).toBe('1.5 GB');
  });

  it('writes counts, sizes and decimals in the locale that was set', () => {
    setDisplayLocale('de-DE');
    expect(formatNumber(1234)).toBe('1.234');
    expect(plural(1, 'model', 'models')).toBe('1 model');
    expect(plural(1234, 'model', 'models')).toBe('1.234 models');
    expect(formatBytes(1_500_000_000)).toBe('1,5 GB');
    expect(formatBytes(1_000)).toBe('1,0 KB');
    expect(formatBytes(107_000_000_000)).toBe('107 GB');
    expect(formatNumber(12.34, { maxDigits: 1 })).toBe('12,3');
    expect(formatNumber(12, { digits: 1 })).toBe('12,0');
  });

  it('keeps the rounding of formatBytes in every locale', () => {
    setDisplayLocale('de-DE');
    expect(formatBytes(999_960_000)).toBe('1,0 GB');
    expect(formatBytes(99_940_000)).toBe('99,9 MB');
    expect(formatBytes(999)).toBe('999 bytes');
  });

  it('goes back to the default with undefined', () => {
    setDisplayLocale('de-DE');
    setDisplayLocale(undefined);
    expect(formatNumber(1234.5, { digits: 1 })).toBe('1,234.5');
  });

  it('writes dates in the locale that was set, with formatters built after it', () => {
    const day = new Date(2026, 11, 20, 16, 31);
    const options: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' };
    // The space before PM differs between ICU versions (narrow no-break or plain).
    expect(dateFormat(options).format(day)).toMatch(/^Dec 20, 2026, 4:31\sPM$/);
    setDisplayLocale('en-DE');
    expect(dateFormat(options).format(day)).toBe('20 Dec 2026, 16:31');
    expect(formatNumber(1234.5, { digits: 1 })).toBe('1.234,5');
  });
});
