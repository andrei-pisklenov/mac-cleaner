import { describe, expect, it } from 'vitest';

import { DAY_MS } from '../time.ts';
import { appStatus, daysSince, UNUSED_APP_DAYS } from './usage.ts';

const now = Date.parse('2026-12-01T12:00:00.000Z');
const daysAgo = (days: number): string => new Date(now - days * DAY_MS).toISOString();
const app = (fields: Partial<{ partOfMacOS: boolean; running: boolean | null; lastUsed: string | null }>) => (
  { partOfMacOS: false, running: false, lastUsed: daysAgo(10), ...fields }
);

describe('daysSince', () => {
  it('counts whole days', () => {
    expect(daysSince(daysAgo(3), now)).toBe(3);
    expect(daysSince(new Date(now - DAY_MS + 1).toISOString(), now)).toBe(0);
  });
});

describe('appStatus', () => {
  it('is unused from the threshold on, when Spotlight has a date and the app is not running', () => {
    expect(appStatus(app({ lastUsed: daysAgo(UNUSED_APP_DAYS) }), UNUSED_APP_DAYS, now)).toBe('unused');
    expect(appStatus(app({ lastUsed: daysAgo(UNUSED_APP_DAYS - 1) }), UNUSED_APP_DAYS, now)).toBe('in-use');
    expect(appStatus(app({ lastUsed: daysAgo(400), running: null }), UNUSED_APP_DAYS, now)).toBe('unused');
  });

  it('never calls an app of macOS, a running app or one without a date unused', () => {
    const old = daysAgo(400);
    expect(appStatus(app({ lastUsed: old, partOfMacOS: true, running: true }), 30, now)).toBe('macos');
    expect(appStatus(app({ lastUsed: old, running: true }), 30, now)).toBe('running');
    expect(appStatus(app({ lastUsed: null }), 30, now)).toBe('unknown');
  });
});
