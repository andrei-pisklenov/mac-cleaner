import { describe, expect, it } from 'vitest';

import { lastUsedAgo } from './apps.ts';

const NOW = Date.parse('2026-12-19T12:00:00Z');
const HOUR = 3_600_000;

describe('lastUsedAgo', () => {
  it('counts whole days, as the Last opened column always has', () => {
    expect(lastUsedAgo(new Date(NOW - 152 * 24 * HOUR).toISOString(), NOW)).toBe('152 days ago');
    expect(lastUsedAgo(new Date(NOW - 25 * HOUR).toISOString(), NOW)).toBe('1 day ago');
    expect(lastUsedAgo(new Date(NOW - 2 * HOUR).toISOString(), NOW)).toBe('today');
  });

  it('never says "-3 days ago" for a date ahead of the clock', () => {
    expect(lastUsedAgo(new Date(NOW + 2 * HOUR).toISOString(), NOW)).toBe('today');
    expect(lastUsedAgo(new Date(NOW + 3 * 24 * HOUR).toISOString(), NOW)).toBe('in the future');
  });
});
