// "Never suggest this": the user's exclusions. They only ever narrow what is offered: a finding
// that matches one is left out of the lists, the summary and every removal plan. Nothing is ever
// added by them. The app keeps them in its settings file; the command line reads the same file.
import path from 'node:path';

import { APP_SETTINGS_FILE } from './app-data.ts';
import { isDataPlaceRefused, readDataFile } from './removal/data-files.ts';
import type { Finding, ScanReport } from './scanner.ts';

/**
 * - `finding`: one item, by its finding ID (rule ID plus the item's key, such as its path).
 * - `group`: the items of one group, such as one project's node_modules folders, by group ID.
 * - `rule`: everything a rule finds, by rule ID.
 */
export type ExclusionKind = 'finding' | 'group' | 'rule';

export interface Exclusion {
  kind: ExclusionKind;
  id: string;
  /** What the user saw when excluding it, for the list in Settings. */
  title: string;
  /** The item's or group's folder with ~; null for rules and pathless items. */
  displayPath: string | null;
  ruleId: string;
  ruleTitle: string;
  /** ISO date. */
  addedAt: string;
}

/** More than anyone would set by hand; a damaged or hostile file cannot grow the lists without bound. */
export const MAX_EXCLUSIONS = 2000;
const MAX_TEXT = 1000;

const KINDS: readonly ExclusionKind[] = ['finding', 'group', 'rule'];

function text(value: unknown, fallback: string | null): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_TEXT ? value : fallback;
}

/** Keeps only well-formed entries, one per kind and ID, at most MAX_EXCLUSIONS. */
export function sanitizeExclusions(input: unknown): Exclusion[] {
  if (!Array.isArray(input)) {
    return [];
  }
  const seen = new Set<string>();
  const result: Exclusion[] = [];
  for (const raw of input as unknown[]) {
    if (result.length >= MAX_EXCLUSIONS) {
      break;
    }
    if (typeof raw !== 'object' || raw === null) {
      continue;
    }
    const entry = raw as Record<string, unknown>;
    const kind = KINDS.find((k) => k === entry['kind']);
    const id = text(entry['id'], null);
    const ruleId = text(entry['ruleId'], null);
    if (kind === undefined || id === null || ruleId === null) {
      continue;
    }
    const key = `${kind}\n${id}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const addedAt = text(entry['addedAt'], null);
    result.push({
      kind,
      id,
      title: text(entry['title'], id) ?? id,
      displayPath: text(entry['displayPath'], null),
      ruleId,
      ruleTitle: text(entry['ruleTitle'], ruleId) ?? ruleId,
      addedAt: addedAt !== null && !Number.isNaN(Date.parse(addedAt)) ? addedAt : new Date(0).toISOString(),
    });
  }
  return result;
}

/** A fast lookup for many findings. */
export interface ExclusionMatcher {
  matches: (finding: Pick<Finding, 'id' | 'ruleId' | 'group'>) => boolean;
  /** The exclusion that hides a finding, or undefined. */
  reasonFor: (finding: Pick<Finding, 'id' | 'ruleId' | 'group'>) => Exclusion | undefined;
}

export function exclusionMatcher(exclusions: readonly Exclusion[]): ExclusionMatcher {
  const byKind = new Map<ExclusionKind, Map<string, Exclusion>>(KINDS.map((k) => [k, new Map()]));
  for (const exclusion of exclusions) {
    byKind.get(exclusion.kind)?.set(exclusion.id, exclusion);
  }
  const reasonFor = (finding: Pick<Finding, 'id' | 'ruleId' | 'group'>): Exclusion | undefined =>
    byKind.get('finding')?.get(finding.id)
    ?? (finding.group === undefined ? undefined : byKind.get('group')?.get(finding.group.id))
    ?? byKind.get('rule')?.get(finding.ruleId);
  return { reasonFor, matches: (finding) => reasonFor(finding) !== undefined };
}

export interface FilteredReport {
  /** The report without the excluded findings; problems and times as they were. */
  report: ScanReport;
  /** The findings left out. */
  hidden: Finding[];
}

/** Leaves out every finding an exclusion matches. Never adds or changes anything else. */
export function applyExclusions(report: ScanReport, exclusions: readonly Exclusion[]): FilteredReport {
  if (exclusions.length === 0) {
    return { report, hidden: [] };
  }
  const matcher = exclusionMatcher(exclusions);
  const kept: Finding[] = [];
  const hidden: Finding[] = [];
  for (const finding of report.findings) {
    (matcher.matches(finding) ? hidden : kept).push(finding);
  }
  return { report: { ...report, findings: kept }, hidden };
}

export type ExclusionsRead =
  | { ok: true; exclusions: Exclusion[] }
  /** The file exists but could not be read or parsed: nothing is hidden, and the caller says so. */
  | { ok: false; exclusions: []; error: string };

/**
 * Reads the exclusions from the app's settings file below `home`. No file means none were set.
 * The file is untrusted input: only well-formed entries are kept.
 */
export async function readExclusions(home: string): Promise<ExclusionsRead> {
  let content: string | null;
  try {
    // Never through a link or a second name (data-files.ts): such a file is unreadable, not missing.
    content = await readDataFile(path.join(home, APP_SETTINGS_FILE));
  } catch (error: unknown) {
    if (isDataPlaceRefused(error)) {
      return { ok: false, exclusions: [], error: error.message };
    }
    return { ok: false, exclusions: [], error: `The app's settings file could not be read (${(error as NodeJS.ErrnoException).code ?? 'error'})` };
  }
  if (content === null) {
    return { ok: true, exclusions: [] };
  }
  try {
    const parsed: unknown = JSON.parse(content);
    const raw = typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>)['exclusions'] : undefined;
    return { ok: true, exclusions: sanitizeExclusions(raw) };
  } catch {
    return { ok: false, exclusions: [], error: 'The app\'s settings file is not valid JSON' };
  }
}
