// Cleanup statistics: how much Mac Cleaner has deleted, computed on this Mac from the quarantine
// manifests and the action log. Read only; nothing here changes a file, and nothing is ever sent
// anywhere.
//
// Stages (specs/20261128-130511-cleanup-statistics/research.md, "Stages kept apart"):
// - freed (shown as "deleted"): deleted for good by Mac Cleaner. Quarantined items that were
//   purged (after the retention, "Delete for good", or permanent mode) and tool commands (docker
//   builder prune). This is what Mac Cleaner deleted, not what macOS shows as free: a Time Machine
//   local snapshot keeps deleted files on the disk until it is removed, and a tool's own figure
//   (Docker) is space inside its disk image.
// - held: in quarantine, still using its space (manifest state "moved").
// - trash: moved to the macOS Trash. Freed only when the user empties the Trash, which the app
//   cannot see, so it is never added to "freed".
// - restored: put back; never counted as cleaned.

import { isAppId } from '../apps/app-id.ts';
import { readDataFile } from '../removal/data-files.ts';
import { actionLogFile, APP_REMOVAL_RULE_ID, isReplacedFindingId, listRuns } from '../removal/journal.ts';
import type { ItemState, Manifest, ManifestItem, PurgeReason } from '../removal/journal.ts';
import type { ListName, Rule } from '../rules/types.ts';

export interface StageTotal {
  bytes: number;
  items: number;
}

export interface MonthTotal {
  /** Calendar month in local time, "YYYY-MM". */
  month: string;
  freedBytes: number;
  trashBytes: number;
}

export interface RuleTotal {
  ruleId: string;
  title: string;
  bytes: number;
  items: number;
}

export interface CategoryTotal {
  /** The rule ID's first part, for example "package-caches". */
  category: string;
  title: string;
  bytes: number;
  items: number;
  /** Biggest first. */
  rules: RuleTotal[];
}

/**
 * How freed space came back: after the retention period, "Delete for good" in Quarantine,
 * permanent mode, a tool's own command, or not recorded (a purge without `purgedBy`).
 */
export type FreedHow = PurgeReason | 'tool' | 'unknown';

export interface CleanupStats {
  generatedAt: string;
  freed: { allTime: StageTotal; thisMonth: StageTotal };
  /** All-time freed space by how it came back; only the ways that freed something. */
  freedBy: { how: FreedHow; bytes: number; items: number }[];
  /**
   * The deletions whose log line has the volume's free space right before and after (`freeBefore`
   * and `freeAfter`; a line without them is not counted here): what Mac Cleaner deleted, and how much more free space
   * macOS reported afterwards.
   * Approximate: other programs write at the same time, and a snapshot can keep the space.
   */
  measured: { items: number; deletedBytes: number; freeGainBytes: number };
  /**
   * Deleted after the oldest Time Machine local snapshot was taken: a snapshot may still keep up to
   * this much of it on the disk (an upper bound: what was created after the snapshot is not in it).
   * Null when no snapshot is older than a deletion, or the snapshots are unknown.
   */
  snapshotHold: { since: string; bytes: number; items: number } | null;
  held: StageTotal;
  trash: { allTime: StageTotal; thisMonth: StageTotal };
  restored: StageTotal;
  /** The last 12 calendar months, oldest first, the current month last. */
  months: MonthTotal[];
  /** Freed space by list. "unknown" when neither the manifest nor the rules know the list. */
  byList: { list: ListName | 'unknown'; bytes: number; items: number }[];
  /** Freed space by rule category, biggest first. */
  byCategory: CategoryTotal[];
  /** Where the numbers come from, so a damaged log can be noticed. */
  sources: { manifests: number; logEvents: number; damagedLogLines: number };
}

export type RuleInfo = Pick<Rule, 'id' | 'title' | 'list'>;

type Stage = 'moved' | 'restored' | 'purged' | 'trashed' | 'command' | 'other';

interface ItemRecord {
  ruleId: string | null;
  list: ListName | null;
  title: string | null;
  bytes: number;
  stage: Stage;
  /** When it reached its stage: purged, trashed, command run, restored. */
  at: string | null;
  /** The record comes from a manifest; only those count as held (the quarantine is the truth). */
  inManifest: boolean;
  /** Why it was purged, when known. */
  purgedBy: PurgeReason | null;
  /** Free space macOS reported after minus before, from the log line; null when not measured. */
  freeGain: number | null;
}

/** after − before from a purge or command log line, when both were recorded. */
function freeGainOf(entry: Record<string, unknown>): number | null {
  const before = validBytes(entry['freeBefore']);
  const after = validBytes(entry['freeAfter']);
  return before === null || after === null ? null : after - before;
}

const PURGE_REASONS: readonly PurgeReason[] = ['retention', 'chosen', 'permanent'];

function purgeReason(value: unknown): PurgeReason | null {
  return PURGE_REASONS.includes(value as PurgeReason) ? value as PurgeReason : null;
}

/** Titles for rule IDs that are not in the rules list. */
const RULE_TITLES: Record<string, string> = {
  [APP_REMOVAL_RULE_ID]: 'Removed apps and their data',
};

const CATEGORY_TITLES: Record<string, string> = {
  'apps': 'Removed apps',
  'app-caches': 'App caches',
  'app-leftovers': 'Leftovers of removed apps',
  'backups': 'Device backups',
  'custom': 'Custom rules',
  'developer': 'Developer tools',
  'docker': 'Docker',
  'downloads': 'Downloads',
  'ide-caches': 'IDE caches',
  'installers': 'Installers',
  'logs': 'Old logs and reports',
  'ml-models': 'AI models',
  'package-caches': 'Package caches',
  'tool-old-versions': 'Old tool versions',
};

function categoryOf(ruleId: string | null): string {
  if (ruleId === null || ruleId === '') {
    return 'other';
  }
  return ruleId.split('/')[0] ?? 'other';
}

export function categoryTitle(category: string): string {
  if (category === 'other') {
    return 'Other';
  }
  const known = CATEGORY_TITLES[category];
  if (known !== undefined) {
    return known;
  }
  const words = category.replace(/-/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function manifestStage(state: ItemState): Stage {
  switch (state) {
    case 'moved':
      return 'moved';
    case 'restored':
      return 'restored';
    case 'purged':
      return 'purged';
    default:
      // pending and failed never moved; purge-incomplete is partly deleted, partly held, and
      // shown on the Quarantine page. None of them counts here.
      return 'other';
  }
}

/** Purged and restored are final; a stale source (a failed journal or log write) only lags behind. */
function rank(stage: Stage): number {
  return stage === 'purged' || stage === 'restored' ? 2 : stage === 'moved' ? 1 : 0;
}

function monthKey(date: Date): string {
  return `${String(date.getFullYear())}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function validBytes(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** The time an item reached its stage, from the manifest. */
function stageTime(item: ManifestItem, manifest: Manifest, stage: Stage): string | null {
  switch (stage) {
    case 'purged':
      return item.purgedAt ?? manifest.createdAt;
    case 'restored':
      return item.restoredAt ?? null;
    default:
      return item.movedAt ?? null;
  }
}

/** Records keyed by run and finding ID, from the manifests (the items the user removed). */
function recordsFromManifests(manifests: readonly Manifest[]): Map<string, ItemRecord> {
  const records = new Map<string, ItemRecord>();
  for (const manifest of manifests) {
    for (const item of manifest.items) {
      if (item.origin !== 'removal' || isReplacedFindingId(item.findingId)) {
        continue;
      }
      const stage = manifestStage(item.state);
      records.set(`${manifest.runId}\n${item.findingId}`, {
        ruleId: item.ruleId,
        list: item.list,
        title: item.title,
        bytes: validBytes(item.bytes) ?? 0,
        stage,
        at: stageTime(item, manifest, stage),
        inManifest: true,
        purgedBy: purgeReason(item.purgedBy),
        freeGain: null,
      });
    }
  }
  return records;
}

/** One parsed log line, or null for a damaged one. */
function parseLogLine(line: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(line);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

interface MergedLog {
  /** Trash moves and tool commands: they exist only in the log, one line per removal. */
  logOnly: ItemRecord[];
  logEvents: number;
  damagedLogLines: number;
}

/**
 * Brings the manifest records up to date from the log (adding records whose manifest is gone) and
 * collects the Trash and tool-command removals, which only the log knows.
 */
function mergeLog(
  records: Map<string, ItemRecord>,
  logText: string,
  listOf: (ruleId: string | null) => ListName | null,
): MergedLog {
  const merged: MergedLog = { logOnly: [], logEvents: 0, damagedLogLines: 0 };
  for (const line of logText.split('\n')) {
    if (line.trim() === '') {
      continue;
    }
    // A damaged or partly written line (for example the last one after a crash) is skipped.
    const entry = parseLogLine(line);
    const event = str(entry?.['event']);
    const at = str(entry?.['at']);
    if (entry === null || event === null || at === null || Number.isNaN(Date.parse(at))) {
      merged.damagedLogLines += 1;
      continue;
    }
    merged.logEvents += 1;
    const findingId = str(entry['findingId']);
    // A removed app's bundle (Trash or brew uninstall) is logged with the app's ID and no rule.
    const ruleId = str(entry['ruleId']) ?? (findingId !== null && isAppId(findingId) ? APP_REMOVAL_RULE_ID : null);
    const bytes = validBytes(entry['bytes']);
    if (event === 'trash' || event === 'command') {
      merged.logOnly.push({
        ruleId,
        list: listOf(ruleId),
        title: null,
        bytes: bytes ?? 0,
        stage: event === 'trash' ? 'trashed' : 'command',
        at,
        inManifest: false,
        purgedBy: null,
        freeGain: event === 'command' ? freeGainOf(entry) : null,
      });
      continue;
    }
    if (event !== 'quarantine' && event !== 'purge' && event !== 'restore') {
      continue;
    }
    const runId = str(entry['runId']);
    if (runId === null || findingId === null || isReplacedFindingId(findingId)) {
      continue;
    }
    const key = `${runId}\n${findingId}`;
    const stage: Stage = event === 'quarantine' ? 'moved' : event === 'purge' ? 'purged' : 'restored';
    const purgedBy = event === 'purge' ? purgeReason(entry['purgedBy']) : null;
    const freeGain = event === 'purge' ? freeGainOf(entry) : null;
    const existing = records.get(key);
    if (existing === undefined) {
      // The manifest is gone or unreadable: the log alone tells what happened.
      records.set(key, {
        ruleId,
        list: listOf(ruleId),
        title: null,
        bytes: bytes ?? 0,
        stage,
        at,
        inManifest: false,
        purgedBy,
        freeGain,
      });
      continue;
    }
    existing.ruleId ??= ruleId;
    // The manifest's reason wins; the log fills in when the manifest missed its last write.
    existing.purgedBy ??= purgedBy;
    existing.freeGain ??= freeGain;
    if (existing.bytes === 0 && bytes !== null) {
      existing.bytes = bytes;
    }
    // A log line may only finish an item (purged, restored). It never makes an item the manifest
    // knows as failed, pending or partly purged count as held again.
    if (stage !== 'moved' && rank(stage) > rank(existing.stage)) {
      existing.stage = stage;
      existing.at = at;
    }
  }
  return merged;
}

function zero(): StageTotal {
  return { bytes: 0, items: 0 };
}

function add(total: StageTotal, bytes: number): void {
  total.bytes += bytes;
  total.items += 1;
}

/** The last 12 calendar months in local time, oldest first, all zero. */
function emptyMonths(now: Date): MonthTotal[] {
  const months: MonthTotal[] = [];
  for (let back = 11; back >= 0; back -= 1) {
    const month = monthKey(new Date(now.getFullYear(), now.getMonth() - back, 1));
    months.push({ month, freedBytes: 0, trashBytes: 0 });
  }
  return months;
}

/** Sums the records into the statistics' totals. */
function aggregate(
  records: readonly ItemRecord[],
  now: Date,
  ruleById: ReadonlyMap<string, RuleInfo>,
  oldestSnapshot: Date | null,
  sources: CleanupStats['sources'],
): CleanupStats {
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const months = emptyMonths(now);
  const monthIndex = new Map(months.map((m, i) => [m.month, i]));
  const stats: CleanupStats = {
    generatedAt: now.toISOString(),
    freed: { allTime: zero(), thisMonth: zero() },
    freedBy: [],
    measured: { items: 0, deletedBytes: 0, freeGainBytes: 0 },
    snapshotHold: null,
    held: zero(),
    trash: { allTime: zero(), thisMonth: zero() },
    restored: zero(),
    months,
    byList: [],
    byCategory: [],
    sources,
  };
  const byList = new Map<ListName | 'unknown', StageTotal>();
  const byHow = new Map<FreedHow, StageTotal>();
  const snapshotHeld = zero();
  const byCategory = new Map<string, Map<string, RuleTotal>>();

  /** A record deleted for good: purged from quarantine, or removed by a tool's command. */
  const addFreed = (record: ItemRecord, when: Date | null, thisMonth: boolean, month: MonthTotal | undefined): void => {
    add(stats.freed.allTime, record.bytes);
    const how: FreedHow = record.stage === 'command' ? 'tool' : record.purgedBy ?? 'unknown';
    const howTotal = byHow.get(how) ?? zero();
    add(howTotal, record.bytes);
    byHow.set(how, howTotal);
    if (record.freeGain !== null) {
      stats.measured.items += 1;
      stats.measured.deletedBytes += record.bytes;
      stats.measured.freeGainBytes += record.freeGain;
    }
    if (oldestSnapshot !== null && when !== null && when.getTime() > oldestSnapshot.getTime()) {
      add(snapshotHeld, record.bytes);
    }
    if (thisMonth) {
      add(stats.freed.thisMonth, record.bytes);
    }
    if (month !== undefined) {
      month.freedBytes += record.bytes;
    }
    const list = record.list ?? 'unknown';
    const listTotal = byList.get(list) ?? zero();
    add(listTotal, record.bytes);
    byList.set(list, listTotal);
    const category = categoryOf(record.ruleId);
    const ruleTotals = byCategory.get(category) ?? new Map<string, RuleTotal>();
    const ruleId = record.ruleId ?? 'unknown';
    const ruleTotal = ruleTotals.get(ruleId) ?? {
      ruleId,
      title: ruleById.get(ruleId)?.title ?? RULE_TITLES[ruleId] ?? record.title ?? ruleId,
      bytes: 0,
      items: 0,
    };
    add(ruleTotal, record.bytes);
    ruleTotals.set(ruleId, ruleTotal);
    byCategory.set(category, ruleTotals);
  };

  for (const record of records) {
    const time = record.at === null ? Number.NaN : Date.parse(record.at);
    const when = Number.isNaN(time) ? null : new Date(time);
    const thisMonth = when !== null && when.getTime() >= monthStart && when.getTime() <= now.getTime();
    const month = when === null ? undefined : months[monthIndex.get(monthKey(when)) ?? -1];
    switch (record.stage) {
      case 'moved':
        if (record.inManifest) {
          add(stats.held, record.bytes);
        }
        break;
      case 'restored':
        add(stats.restored, record.bytes);
        break;
      case 'trashed':
        add(stats.trash.allTime, record.bytes);
        if (thisMonth) {
          add(stats.trash.thisMonth, record.bytes);
        }
        if (month !== undefined) {
          month.trashBytes += record.bytes;
        }
        break;
      case 'purged':
      case 'command':
        addFreed(record, when, thisMonth, month);
        break;
      default:
        break;
    }
  }

  if (oldestSnapshot !== null && snapshotHeld.items > 0) {
    stats.snapshotHold = { since: oldestSnapshot.toISOString(), ...snapshotHeld };
  }
  const howOrder: FreedHow[] = ['retention', 'chosen', 'permanent', 'tool', 'unknown'];
  stats.freedBy = howOrder.flatMap((how) => {
    const total = byHow.get(how);
    return total === undefined ? [] : [{ how, ...total }];
  });
  const listOrder: (ListName | 'unknown')[] = ['safe', 'review', 'system', 'unknown'];
  stats.byList = listOrder.flatMap((list) => {
    const total = byList.get(list);
    return total === undefined ? [] : [{ list, ...total }];
  });
  stats.byCategory = [...byCategory.entries()].map(([category, ruleTotals]): CategoryTotal => {
    const ruleList = [...ruleTotals.values()].sort((a, b) => b.bytes - a.bytes);
    return {
      category,
      title: categoryTitle(category),
      bytes: ruleList.reduce((sum, r) => sum + r.bytes, 0),
      items: ruleList.reduce((sum, r) => sum + r.items, 0),
      rules: ruleList,
    };
  }).sort((a, b) => b.bytes - a.bytes);
  return stats;
}

/**
 * Computes the statistics from manifests and the action log's text. Pure, for tests; the
 * quarantine and the log are read by `readCleanupStats`.
 *
 * Quarantined items are keyed by run and finding ID, so a quarantine followed by a purge of the
 * same item counts once. Where the two sources disagree, the more advanced state wins: both
 * writes may fail on their own (a full disk), and purged or restored never go back to moved.
 * Trash and tool-command events exist only in the log; each line is one removal.
 */
export function buildCleanupStats(
  manifests: readonly Manifest[],
  logText: string,
  now: Date,
  rules: readonly RuleInfo[] = [],
  options: { snapshotDates?: readonly Date[] | null } = {},
): CleanupStats {
  const ruleById = new Map(rules.map((r) => [r.id, r]));
  // App removal asks like a Needs review item (warnings, typed "delete"), and its data goes to
  // quarantine with list "review", so the app counts there too.
  const listOf = (ruleId: string | null): ListName | null => ruleById.get(ruleId ?? '')?.list
    ?? (ruleId === APP_REMOVAL_RULE_ID ? 'review' : null);
  const records = recordsFromManifests(manifests);
  const { logOnly, logEvents, damagedLogLines } = mergeLog(records, logText, listOf);
  return aggregate(
    [...records.values(), ...logOnly],
    now,
    ruleById,
    options.snapshotDates?.[0] ?? null,
    { manifests: manifests.length, logEvents, damagedLogLines },
  );
}

/** Reads the quarantine and the action log of `home` and computes the statistics. Read only. */
export async function readCleanupStats(
  home: string,
  now: Date,
  rules: readonly RuleInfo[] = [],
  /** The Time Machine local snapshot dates (`SystemProbe.localSnapshotDates`); none when left out. */
  snapshotDates?: () => Promise<Date[] | null>,
): Promise<CleanupStats> {
  const { manifests } = await listRuns(home);
  let logText = '';
  try {
    logText = await readDataFile(actionLogFile(home)) ?? '';
  } catch {
    // A link at the log is never read through (data-files.ts): counted as no log. The manifests
    // still count. (No log at all reads as '': nothing has been removed, or the log was deleted.)
  }
  const snapshots = snapshotDates === undefined ? null : await snapshotDates().catch(() => null);
  return buildCleanupStats(manifests, logText, now, rules, { snapshotDates: snapshots });
}
