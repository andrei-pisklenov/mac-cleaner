// The age and size filter of Safe to remove and Needs review. Pure functions, tested in
// filters.test.ts. A filter only hides rows; App unticks what it hides (spec 20261219-215110-list-filters).
import type { FindingView } from '../../../shared/api.ts';
import { DAY_MS, knownTime } from './dates.ts';
import { sizeUnknown } from './findings.ts';
import { entriesOf, entryDated } from './groups.ts';
import type { Entry } from './groups.ts';
import { listSections } from './sections.ts';

/** The lists that have a filter. */
export type FilteredList = 'safe' | 'review';

/** What a list shows: rows not updated for at least `minAgeDays` and at least `minBytes` big. */
export interface ListFilter {
  /** null: any age. */
  minAgeDays: number | null;
  /** null: any size. */
  minBytes: number | null;
}

export const NO_FILTER: ListFilter = { minAgeDays: null, minBytes: null };

export function isActive(filter: ListFilter): boolean {
  return filter.minAgeDays !== null || filter.minBytes !== null;
}

/** A month is 30 days and a year 365, as in the relative dates the rows show. */
export const AGE_PRESETS: readonly { days: number; label: string }[] = [
  { days: 30, label: '1 month' },
  { days: 60, label: '2 months' },
  { days: 90, label: '3 months' },
  { days: 180, label: '6 months' },
  { days: 365, label: '1 year' },
];

export const MB = 1_000_000;
export const GB = 1_000_000_000;

/** Decimal units, as the app shows sizes. */
export const SIZE_PRESETS: readonly { bytes: number; label: string }[] = [
  { bytes: 100 * MB, label: '100 MB' },
  { bytes: 500 * MB, label: '500 MB' },
  { bytes: GB, label: '1 GB' },
  { bytes: 5 * GB, label: '5 GB' },
];

/**
 * An own number of days: a whole number ≥ 0, 0 meaning any age (null in the result's value).
 * Anything else is `undefined`: the last valid value stays.
 */
export function parseOwnDays(text: string): { value: number | null } | undefined {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) {
    return undefined;
  }
  const days = Number(trimmed);
  return Number.isSafeInteger(days) ? { value: days === 0 ? null : days } : undefined;
}

/**
 * An own size: a number ≥ 0 (decimals allowed, "1.5") times the unit, in whole bytes; 0 means any
 * size. Anything else is `undefined`: the last valid value stays.
 */
export function parseOwnSize(text: string, unit: number): { value: number | null } | undefined {
  const trimmed = text.trim();
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(trimmed)) {
    return undefined;
  }
  const bytes = Math.round(Number(trimmed) * unit);
  if (!Number.isSafeInteger(bytes)) {
    return undefined;
  }
  return { value: bytes === 0 ? null : bytes };
}

/**
 * Whether a row shows under `filter`: its Updated date (a group's newest) is known and at least
 * `minAgeDays` ago, and its size (a group's total) is at least `minBytes`. An unknown date or size
 * never passes a filter on it.
 */
export function entryPasses(entry: Entry, filter: ListFilter, now: Date = new Date()): boolean {
  if (filter.minAgeDays !== null) {
    const updated = knownTime(entryDated(entry).updated);
    if (updated === null || now.getTime() - updated < filter.minAgeDays * DAY_MS) {
      return false;
    }
  }
  if (filter.minBytes !== null) {
    if (entry.members.every(sizeUnknown) || entry.bytes < filter.minBytes) {
      return false;
    }
  }
  return true;
}

/** The rows that show under `filter`, in their order. */
export function filterEntries(entries: readonly Entry[], filter: ListFilter, now: Date = new Date()): Entry[] {
  return isActive(filter) ? entries.filter((entry) => entryPasses(entry, filter, now)) : [...entries];
}

/** The IDs of `list`'s findings in rows that show under `filter`. */
export function shownIds(
  findings: readonly FindingView[],
  list: FilteredList,
  filter: ListFilter,
  now: Date = new Date(),
): Set<string> {
  const sections = listSections(findings.filter((f) => f.list === list));
  const ids = new Set<string>();
  for (const section of [sections.ready, sections.waiting, sections.byTool]) {
    for (const entry of filterEntries(entriesOf(section), filter, now)) {
      for (const member of entry.members) {
        ids.add(member.id);
      }
    }
  }
  return ids;
}
