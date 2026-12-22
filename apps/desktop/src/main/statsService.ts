import { readCleanupStats } from '@mac-cleaner/core';
import type { RuleInfo } from '@mac-cleaner/core';

import type { CleanupStatsView } from '../shared/api.ts';
import { newSystemProbe } from './systemProbe.ts';

/**
 * The statistics for the window. Read only: the quarantine records and the action log of this
 * home. The result has no paths. The totals (freed, held, trash, restored, months, byList) are
 * core objects of numbers and month or list names only and pass as they are; everything else is
 * built field by field, so nothing else slips through.
 */
export async function cleanupStatsView(
  home: string,
  rules: readonly RuleInfo[],
  now: Date,
  /** A fake home (smoke and end-to-end tests): no snapshots of this Mac. */
  isolated = false,
): Promise<CleanupStatsView> {
  const snapshots = (): Promise<Date[] | null> => newSystemProbe(home, { isolated }).localSnapshotDates();
  const stats = await readCleanupStats(home, now, rules, snapshots);
  return {
    generatedAt: stats.generatedAt,
    freed: stats.freed,
    freedBy: stats.freedBy.map((entry) => ({ how: entry.how, bytes: entry.bytes, items: entry.items })),
    measured: {
      items: stats.measured.items,
      deletedBytes: stats.measured.deletedBytes,
      freeGainBytes: stats.measured.freeGainBytes,
    },
    snapshotHold: stats.snapshotHold === null
      ? null
      : { since: stats.snapshotHold.since, bytes: stats.snapshotHold.bytes, items: stats.snapshotHold.items },
    held: stats.held,
    trash: stats.trash,
    restored: stats.restored,
    months: stats.months,
    byList: stats.byList,
    byCategory: stats.byCategory.map((c) => ({
      category: c.category,
      title: c.title,
      bytes: c.bytes,
      items: c.items,
      rules: c.rules.map((r) => ({ ruleId: r.ruleId, title: r.title, bytes: r.bytes, items: r.items })),
    })),
    damagedLogLines: stats.sources.damagedLogLines,
  };
}
