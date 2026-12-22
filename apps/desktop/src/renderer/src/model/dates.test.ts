import { describe, expect, it } from 'vitest';

import { compareRows, dateText, DEFAULT_SORT, groupDates, knownTime, nextSort, relativeDate, sortRows } from './dates.ts';
import type { Dated, Sort } from './dates.ts';
import { formatDate } from './format.ts';

const now = new Date('2026-12-19T12:00:00Z');
const daysAgo = (days: number): string => new Date(now.getTime() - days * 86_400_000).toISOString();
const ago = new Intl.RelativeTimeFormat('en', { numeric: 'always' });

describe('knownTime', () => {
  it('treats missing, broken and zero dates as unknown', () => {
    expect(knownTime(null)).toBeNull();
    expect(knownTime(undefined)).toBeNull();
    expect(knownTime('not a date')).toBeNull();
    expect(knownTime(new Date(0).toISOString())).toBeNull();
    expect(knownTime('2026-01-01T00:00:00.000Z')).toBe(Date.parse('2026-01-01T00:00:00.000Z'));
  });
});

describe('relativeDate', () => {
  it('says how old in days, months and years, never "last month"', () => {
    expect(relativeDate(daysAgo(0.5), now)).toBe('today');
    expect(relativeDate(daysAgo(3), now)).toBe(ago.format(-3, 'day'));
    expect(relativeDate(daysAgo(31), now)).toBe(ago.format(-1, 'month'));
    expect(relativeDate(daysAgo(200), now)).toBe(ago.format(-6, 'month'));
    expect(relativeDate(daysAgo(800), now)).toBe(ago.format(-2, 'year'));
  });

  it('says "in the future" for a date after now and "Unknown" for none', () => {
    expect(relativeDate(daysAgo(-3), now)).toBe('in the future');
    expect(relativeDate('', now)).toBe('Unknown');
  });
});

describe('dateText', () => {
  it('shows the chosen form and keeps the other for the tooltip', () => {
    const iso = daysAgo(200);
    expect(dateText(iso, 'relative', now)).toEqual({ shown: ago.format(-6, 'month'), other: formatDate(iso) });
    expect(dateText(iso, 'absolute', now)).toEqual({ shown: formatDate(iso), other: ago.format(-6, 'month') });
  });
});

describe('groupDates', () => {
  it('takes the oldest Created and the newest Updated, skipping unknown ones', () => {
    expect(groupDates([
      { created: daysAgo(100), newestChange: daysAgo(50) },
      { created: daysAgo(300), newestChange: null },
      { created: null, newestChange: daysAgo(10) },
    ])).toEqual({ created: daysAgo(300), updated: daysAgo(10) });
    expect(groupDates([{ created: null, newestChange: null }])).toEqual({ created: null, updated: null });
  });
});

describe('sorting', () => {
  const rows: Dated[] = [
    { title: 'big new', bytes: 900, created: daysAgo(10), updated: daysAgo(1) },
    { title: 'small old', bytes: 100, created: daysAgo(900), updated: daysAgo(400) },
    { title: 'no dates', bytes: 500, created: null, updated: null },
    { title: 'mid', bytes: 300, created: daysAgo(100), updated: daysAgo(200) },
  ];
  const titles = (sort: Sort): string[] => sortRows(rows, sort, (r) => r).map((r) => r.title);

  it('starts largest first', () => {
    expect(titles(DEFAULT_SORT)).toEqual(['big new', 'no dates', 'mid', 'small old']);
    expect(titles({ key: 'size', descending: false })).toEqual(['small old', 'mid', 'no dates', 'big new']);
  });

  it('orders by Updated oldest first, then newest first, unknown last both ways', () => {
    expect(titles({ key: 'updated', descending: false })).toEqual(['small old', 'mid', 'big new', 'no dates']);
    expect(titles({ key: 'updated', descending: true })).toEqual(['big new', 'mid', 'small old', 'no dates']);
  });

  it('orders by Created the same way', () => {
    expect(titles({ key: 'created', descending: false })).toEqual(['small old', 'mid', 'big new', 'no dates']);
  });

  it('breaks ties largest first', () => {
    const same = daysAgo(5);
    const tie: Dated[] = [
      { title: 'a', bytes: 1, created: same, updated: same },
      { title: 'b', bytes: 2, created: same, updated: same },
    ];
    expect([...tie].sort(compareRows({ key: 'updated', descending: false })).map((r) => r.title)).toEqual(['b', 'a']);
  });

  it('flips the direction on the same column and starts a new one in its own direction', () => {
    expect(nextSort(DEFAULT_SORT, 'size')).toEqual({ key: 'size', descending: false });
    expect(nextSort(DEFAULT_SORT, 'updated')).toEqual({ key: 'updated', descending: false });
    expect(nextSort({ key: 'updated', descending: false }, 'updated')).toEqual({ key: 'updated', descending: true });
    expect(nextSort({ key: 'updated', descending: true }, 'size')).toEqual(DEFAULT_SORT);
  });
});
