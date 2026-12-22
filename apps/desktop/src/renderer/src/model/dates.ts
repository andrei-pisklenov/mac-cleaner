// Item dates (Created, Updated) and the order of the lists. Pure functions, tested in dates.test.ts.
import type { DateForm } from '../../../shared/api.ts';
import { formatDate } from './format.ts';

export const DAY_MS = 24 * 60 * 60 * 1000;

// "always": one month reads "1 month ago", an age, never "last month", a calendar period. Words, so
// English like "today", "Unknown" and the rest of the window's text, whatever the Mac's language;
// the dates themselves (formatDate) follow the system locale.
const relativeFormat = new Intl.RelativeTimeFormat('en', { numeric: 'always' });

/** The time of an ISO date in ms, or null when it is missing or not a date. */
export function knownTime(iso: string | null | undefined): number | null {
  if (iso === null || iso === undefined) {
    return null;
  }
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

/** "today", "3 days ago", "5 months ago", "2 years ago"; "in the future" for a wrong clock. */
export function relativeDate(iso: string, now: Date = new Date()): string {
  const ms = knownTime(iso);
  if (ms === null) {
    return 'Unknown';
  }
  const days = Math.floor((now.getTime() - ms) / DAY_MS);
  if (ms - now.getTime() > DAY_MS) {
    return 'in the future';
  }
  if (days < 1) {
    return 'today';
  }
  if (days < 30) {
    return relativeFormat.format(-days, 'day');
  }
  if (days < 365) {
    return relativeFormat.format(-Math.floor(days / 30), 'month');
  }
  return relativeFormat.format(-Math.floor(days / 365), 'year');
}

/** The date in the chosen form, and the other form for the tooltip. */
export function dateText(iso: string, form: DateForm, now: Date = new Date()): { shown: string; other: string } {
  const relative = relativeDate(iso, now);
  const absolute = formatDate(iso);
  return form === 'relative' ? { shown: relative, other: absolute } : { shown: absolute, other: relative };
}

/** What a row is ordered by: its size and its two dates (ISO or null when unknown). */
export interface Dated {
  bytes: number;
  created: string | null;
  updated: string | null;
  title: string;
}

/** A group's dates: the oldest Created and the newest Updated of its items; null when none is known. */
export function groupDates(members: readonly { created: string | null; newestChange: string | null }[]): {
  created: string | null;
  updated: string | null;
} {
  let created: { ms: number; iso: string } | null = null;
  let updated: { ms: number; iso: string } | null = null;
  for (const member of members) {
    const c = knownTime(member.created);
    if (c !== null && member.created !== null && (created === null || c < created.ms)) {
      created = { ms: c, iso: member.created };
    }
    const u = knownTime(member.newestChange);
    if (u !== null && member.newestChange !== null && (updated === null || u > updated.ms)) {
      updated = { ms: u, iso: member.newestChange };
    }
  }
  return { created: created?.iso ?? null, updated: updated?.iso ?? null };
}

export type SortKey = 'size' | 'created' | 'updated';

export interface Sort {
  key: SortKey;
  descending: boolean;
}

/** Largest first: how every list starts. */
export const DEFAULT_SORT: Sort = { key: 'size', descending: true };

/**
 * After a click on a header: the same column flips its direction; another column starts with its
 * own first direction (size: largest first; dates: oldest first).
 */
export function nextSort(current: Sort, key: SortKey): Sort {
  if (current.key === key) {
    return { key, descending: !current.descending };
  }
  return { key, descending: key === 'size' };
}

function bySize(a: Dated, b: Dated): number {
  return b.bytes - a.bytes || a.title.localeCompare(b.title);
}

/**
 * The order of a list's rows. Rows with an unknown date come last in both directions; ties go
 * largest first, then by title.
 */
export function compareRows(sort: Sort): (a: Dated, b: Dated) => number {
  if (sort.key === 'size') {
    return (a, b) => (sort.descending ? bySize(a, b) : a.bytes - b.bytes || a.title.localeCompare(b.title));
  }
  return (a, b) => {
    const ta = knownTime(sort.key === 'created' ? a.created : a.updated);
    const tb = knownTime(sort.key === 'created' ? b.created : b.updated);
    if (ta === null || tb === null) {
      return ta === tb ? bySize(a, b) : ta === null ? 1 : -1;
    }
    return (sort.descending ? tb - ta : ta - tb) || bySize(a, b);
  };
}

/** The rows in the chosen order; `dated` reads a row's size, dates and title. */
export function sortRows<T>(rows: readonly T[], sort: Sort, dated: (row: T) => Dated): T[] {
  const compare = compareRows(sort);
  return [...rows].sort((a, b) => compare(dated(a), dated(b)));
}
