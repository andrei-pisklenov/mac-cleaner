import { describe, expect, it } from 'vitest';

import { sumBytes } from './findings.ts';

describe('sumBytes', () => {
  it('leaves out an item something else already counts', () => {
    expect(sumBytes([{ bytes: 5 }, { bytes: 1000, countedElsewhere: true }, { bytes: 7 }])).toBe(12);
  });
});
