// When an app counts as unused. No Node code here: the desktop window imports this through
// `@mac-cleaner/core/app-usage`, and the command line applies the same rule to its scan.
import { DAY_MS } from '../time.ts';

/** Apps not opened for this many days count as unused (the app's default; Settings can change it). */
export const UNUSED_APP_DAYS = 180;

/** Whole days from an ISO date to `nowMs`. */
export function daysSince(iso: string, nowMs: number = Date.now()): number {
  return Math.floor((nowMs - Date.parse(iso)) / DAY_MS);
}

export type AppStatus = 'running' | 'macos' | 'unknown' | 'unused' | 'in-use';

/** What appStatus reads: core's AppEntry and the window's AppView both carry these fields. */
export interface AppUsage {
  partOfMacOS: boolean;
  /** Null when running apps could not be checked. */
  running: boolean | null;
  /** Spotlight's last-used date, or null when it has none. */
  lastUsed: string | null;
}

/** Unused means: Spotlight has a date, it is older than the threshold, and the app is not running. */
export function appStatus(app: AppUsage, thresholdDays: number, nowMs: number = Date.now()): AppStatus {
  if (app.partOfMacOS) {
    return 'macos';
  }
  if (app.running === true) {
    return 'running';
  }
  if (app.lastUsed === null) {
    return 'unknown';
  }
  return daysSince(app.lastUsed, nowMs) >= thresholdDays ? 'unused' : 'in-use';
}
