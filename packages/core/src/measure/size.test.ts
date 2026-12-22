import { describe, expect, it } from 'vitest';

import { allocatedBytes, formatBytes } from './size.ts';

describe('formatBytes', () => {
  it('formats small values in bytes', () => {
    expect(formatBytes(0)).toBe('0 bytes');
    expect(formatBytes(999)).toBe('999 bytes');
  });

  it('uses decimal units', () => {
    expect(formatBytes(1000)).toBe('1.0 KB');
    expect(formatBytes(1_300_000)).toBe('1.3 MB');
    expect(formatBytes(9_500_000_000)).toBe('9.5 GB');
    expect(formatBytes(107_000_000_000)).toBe('107 GB');
    expect(formatBytes(1_200_000_000_000)).toBe('1.2 TB');
  });

  it('carries rounding into the next unit', () => {
    expect(formatBytes(999_960_000)).toBe('1.0 GB');
    expect(formatBytes(999_500_000)).toBe('1.0 GB');
    expect(formatBytes(999_499_999)).toBe('999 MB');
  });

  it('drops the decimal when the value rounds to 100 or more', () => {
    expect(formatBytes(99_960_000)).toBe('100 MB');
    expect(formatBytes(99_940_000)).toBe('99.9 MB');
  });

  it('rejects invalid input', () => {
    expect(() => formatBytes(-1)).toThrow(RangeError);
    expect(() => formatBytes(Number.NaN)).toThrow(RangeError);
  });
});

describe('allocatedBytes', () => {
  it('counts 512-byte blocks', () => {
    expect(allocatedBytes({ blocks: 8 })).toBe(4096);
    expect(allocatedBytes({ blocks: 0 })).toBe(0);
  });
});
