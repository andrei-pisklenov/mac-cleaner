import { describe, expect, it } from 'vitest';

import { countOf, pathsLabel } from './nouns.ts';

describe('pathsLabel and countOf', () => {
  it('say "folders and files" when an item standing alone may be a file', () => {
    expect(pathsLabel([{ size: 7 }, { size: 2 }])).toBe('9 folders');
    expect(pathsLabel([{ size: 7 }, { size: 1 }])).toBe('8 folders and files');
  });

  it('count groups with their own noun, and fall back when the nouns differ', () => {
    const reports = { one: 'report', many: 'reports' };
    expect(pathsLabel([{ size: 30, noun: reports }])).toBe('30 reports');
    expect(pathsLabel([{ size: 30, noun: reports }, { size: 2 }])).toBe('32 folders and files');
    expect(countOf(1, reports)).toBe('1 report');
    expect(countOf(2, undefined)).toBe('2 folders');
  });
});
