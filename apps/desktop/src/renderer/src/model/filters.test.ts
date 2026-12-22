import { describe, expect, it } from 'vitest';

import { FOLDER_NOUN } from '../../../shared/nouns.ts';
import { finding } from '../testing/fakeFinding.ts';
import {
  entryPasses,
  filterEntries,
  GB,
  isActive,
  MB,
  NO_FILTER,
  parseOwnDays,
  parseOwnSize,
  shownIds,
} from './filters.ts';
import { entriesOf } from './groups.ts';
import type { Entry } from './groups.ts';

const NOW = new Date('2026-12-19T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

function daysAgo(days: number): string {
  return new Date(NOW.getTime() - days * DAY).toISOString();
}

function rowOf(...members: Parameters<typeof finding>[]): Entry {
  const [entry] = entriesOf(members.map((args) => finding(...args)));
  if (entry === undefined) {
    throw new Error('no row');
  }
  return entry;
}

const mono = { id: 'rule#mono', title: 'node_modules of mono', displayPath: '~/mono', noun: FOLDER_NOUN };

describe('entryPasses', () => {
  it('shows a row only when its Updated date is at least the age ago', () => {
    const filter = { minAgeDays: 60, minBytes: null };
    expect(entryPasses(rowOf(['old', 100, { newestChange: daysAgo(70) }]), filter, NOW)).toBe(true);
    expect(entryPasses(rowOf(['edge', 100, { newestChange: daysAgo(60) }]), filter, NOW)).toBe(true);
    expect(entryPasses(rowOf(['fresh', 100, { newestChange: daysAgo(10) }]), filter, NOW)).toBe(false);
  });

  it('hides an unknown or future Updated date while an age filter is on, and shows it without one', () => {
    const unknown = rowOf(['unknown', 100, { newestChange: null }]);
    const future = rowOf(['future', 100, { newestChange: daysAgo(-5) }]);
    expect(entryPasses(unknown, { minAgeDays: 30, minBytes: null }, NOW)).toBe(false);
    expect(entryPasses(future, { minAgeDays: 30, minBytes: null }, NOW)).toBe(false);
    expect(entryPasses(unknown, NO_FILTER, NOW)).toBe(true);
    expect(entryPasses(unknown, { minAgeDays: null, minBytes: 50 }, NOW)).toBe(true);
  });

  it('judges a group by its newest Updated date and its total size', () => {
    const group = rowOf(
      ['mono', 600 * MB, { group: mono, newestChange: daysAgo(200) }],
      ['mono/packages/a', 500 * MB, { group: mono, newestChange: daysAgo(20) }],
    );
    expect(entryPasses(group, { minAgeDays: 90, minBytes: null }, NOW)).toBe(false);
    expect(entryPasses(group, { minAgeDays: 10, minBytes: null }, NOW)).toBe(true);
    expect(entryPasses(group, { minAgeDays: null, minBytes: GB }, NOW)).toBe(true);
    expect(entryPasses(group, { minAgeDays: null, minBytes: 2 * GB }, NOW)).toBe(false);
  });

  it('compares bytes, not the rounded label, and hides an unknown size while a size filter is on', () => {
    expect(entryPasses(rowOf(['round', 999_960_000]), { minAgeDays: null, minBytes: GB }, NOW)).toBe(false);
    expect(entryPasses(rowOf(['exact', GB]), { minAgeDays: null, minBytes: GB }, NOW)).toBe(true);
    const tool = rowOf(['uv', 0, { toolCommand: 'uv cache clean', removal: 'permanent', displayPath: null }]);
    expect(entryPasses(tool, { minAgeDays: null, minBytes: 1 }, NOW)).toBe(false);
    expect(entryPasses(tool, NO_FILTER, NOW)).toBe(true);
  });

  it('needs both limits to pass when both are on', () => {
    const filter = { minAgeDays: 90, minBytes: GB };
    expect(entryPasses(rowOf(['old-big', 2 * GB, { newestChange: daysAgo(100) }]), filter, NOW)).toBe(true);
    expect(entryPasses(rowOf(['old-small', MB, { newestChange: daysAgo(100) }]), filter, NOW)).toBe(false);
    expect(entryPasses(rowOf(['new-big', 2 * GB, { newestChange: daysAgo(1) }]), filter, NOW)).toBe(false);
  });
});

describe('filterEntries and isActive', () => {
  it('keeps the order and returns every row without a filter', () => {
    const rows = entriesOf([
      finding('a', 3 * GB, { newestChange: daysAgo(400) }),
      finding('b', 2 * GB, { newestChange: daysAgo(5) }),
      finding('c', GB, { newestChange: daysAgo(100) }),
    ]);
    expect(isActive(NO_FILTER)).toBe(false);
    expect(isActive({ minAgeDays: null, minBytes: 1 })).toBe(true);
    expect(filterEntries(rows, NO_FILTER, NOW).map((r) => r.title)).toEqual(rows.map((r) => r.title));
    expect(filterEntries(rows, { minAgeDays: 60, minBytes: null }, NOW).map((r) => r.title)).toEqual([
      'node_modules of a',
      'node_modules of c',
    ]);
  });
});

describe('shownIds', () => {
  const findings = [
    finding('ready-old', 100, { newestChange: daysAgo(100) }),
    finding('ready-new', 100, { newestChange: daysAgo(1) }),
    finding('waits-old', 100, { newestChange: daysAgo(100), blockedBy: ['Xcode is open'] }),
    finding('tool-old', 100, { newestChange: daysAgo(100), removal: 'report' }),
    finding('safe-old', 100, { list: 'safe', newestChange: daysAgo(100) }),
    finding('mono', 100, { group: mono, newestChange: daysAgo(100) }),
    finding('mono/a', 100, { group: mono, newestChange: daysAgo(5) }),
  ];

  it('lists the findings of shown rows in every section of one list, a group whole or not at all', () => {
    expect([...shownIds(findings, 'review', { minAgeDays: 60, minBytes: null }, NOW)].sort()).toEqual([
      'rule:ready-old',
      'rule:tool-old',
      'rule:waits-old',
    ]);
    expect([...shownIds(findings, 'review', { minAgeDays: 2, minBytes: null }, NOW)].sort()).toEqual([
      'rule:mono',
      'rule:mono/a',
      'rule:ready-old',
      'rule:tool-old',
      'rule:waits-old',
    ]);
    expect([...shownIds(findings, 'safe', NO_FILTER, NOW)]).toEqual(['rule:safe-old']);
  });
});

describe('own values', () => {
  it('takes a whole number of days, 0 as any age, and refuses anything else', () => {
    expect(parseOwnDays('100')).toEqual({ value: 100 });
    expect(parseOwnDays(' 7 ')).toEqual({ value: 7 });
    expect(parseOwnDays('0')).toEqual({ value: null });
    for (const bad of ['', '-3', '1.5', 'ten', '1e3']) {
      expect(parseOwnDays(bad)).toBeUndefined();
    }
  });

  it('takes a size with decimals in the unit, 0 as any size, and refuses anything else', () => {
    expect(parseOwnSize('1', GB)).toEqual({ value: GB });
    expect(parseOwnSize('1.5', GB)).toEqual({ value: 1.5 * GB });
    expect(parseOwnSize('0.015', MB)).toEqual({ value: 15_000 });
    expect(parseOwnSize('.5', MB)).toEqual({ value: 500_000 });
    expect(parseOwnSize('0', GB)).toEqual({ value: null });
    for (const bad of ['', '-1', 'big', '1,5', '1e3']) {
      expect(parseOwnSize(bad, MB)).toBeUndefined();
    }
  });
});
