// The Apps and folders page's rules: when an app counts as unused (core's rule, shared with the
// command line), and when it cannot be removed.
import { daysSince } from '@mac-cleaner/core/app-usage';

import type { AppPartView, AppView } from '../../../shared/api.ts';
import { plural } from './format.ts';

export { appStatus, daysSince } from '@mac-cleaner/core/app-usage';
export type { AppStatus } from '@mac-cleaner/core/app-usage';

/** Why the app cannot be removed from here, or null when it can. */
export function appRemovalBlock(app: AppView): string | null {
  if (app.partOfMacOS || app.origin === 'macos') {
    return 'This app ships with macOS and cannot be removed.';
  }
  if (app.running === true) {
    return `${app.name} is running. Quit it to remove it.`;
  }
  if (app.running === null) {
    return 'It could not be checked whether the app is running, so it cannot be removed now.';
  }
  return null;
}

/**
 * An app's parts as its details and Remove app sort them: `strong` clearly belong to it (the app
 * itself included), `weak` match only by name, `shared` are used by another app as well.
 */
export function partsOf(app: AppView): { strong: AppPartView[]; weak: AppPartView[]; shared: AppPartView[] } {
  return {
    strong: app.parts.filter((p) => p.strong),
    weak: app.parts.filter((p) => !p.strong && p.sharedWith === null),
    shared: app.parts.filter((p) => p.sharedWith !== null),
  };
}

/** The data folders Remove app ticks at first: not those that may hold the only copy of something. */
export function tickedAtFirst(data: readonly AppPartView[]): AppPartView[] {
  return data.filter((p) => p.holds === null);
}

/**
 * The Last opened column's "N days ago" (a form the column keeps, spec finding-dates), "today",
 * or "in the future" for a Spotlight date more than a day ahead (a wrong clock, a restored backup).
 */
export function lastUsedAgo(iso: string, nowMs: number = Date.now()): string {
  const days = daysSince(iso, nowMs);
  if (days < -1) {
    return 'in the future';
  }
  return days < 1 ? 'today' : `${plural(days, 'day', 'days')} ago`;
}
