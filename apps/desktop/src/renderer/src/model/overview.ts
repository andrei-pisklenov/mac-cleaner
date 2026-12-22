// The totals of the Overview cards. Pure, so the cards and their tests say the same.
import type { ScanReportView } from '../../../shared/api.ts';
import { appStatus } from './apps.ts';

export interface OverviewTotals {
  safe: {
    bytes: number;
    /** What can be moved now: not waiting for an app, not shown only (the Trash). */
    readyBytes: number;
    /** Items that wait until an app quits. */
    waiting: number;
    /** Shown only: the Trash, which only you empty (in Finder). */
    reportBytes: number;
  };
  review: {
    bytes: number;
    /** Shown only, for you to remove yourself. */
    reportBytes: number;
  };
  apps: {
    /** Apps not opened for the threshold or longer, with their data. */
    unused: number;
    unusedBytes: number;
    /** Apps with no known last use. */
    unknown: number;
  };
}

const sum = (sizes: readonly { bytes: number }[]): number => sizes.reduce((total, s) => total + s.bytes, 0);

/** The cards' numbers for `report`: give it the report without the items removed since the scan. */
export function overviewTotals(
  report: ScanReportView,
  thresholdDays: number,
  nowMs: number = Date.now(),
): OverviewTotals {
  const safe = report.findings.filter((f) => f.list === 'safe');
  const review = report.findings.filter((f) => f.list === 'review');
  const unused = report.apps.filter((a) => appStatus(a, thresholdDays, nowMs) === 'unused');
  return {
    safe: {
      bytes: sum(safe),
      readyBytes: sum(safe.filter((f) => f.blockedBy.length === 0 && f.removal !== 'report')),
      waiting: safe.filter((f) => f.blockedBy.length > 0).length,
      reportBytes: sum(safe.filter((f) => f.removal === 'report')),
    },
    review: {
      bytes: sum(review),
      reportBytes: sum(review.filter((f) => f.removal === 'report')),
    },
    apps: {
      unused: unused.length,
      unusedBytes: unused.reduce((total, a) => total + a.totalBytes, 0),
      unknown: report.apps.filter((a) => appStatus(a, thresholdDays, nowMs) === 'unknown').length,
    },
  };
}
