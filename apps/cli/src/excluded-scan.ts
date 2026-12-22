// A scan without the items the user chose never to have suggested ("Never suggest this" in the
// app). scan, plan and remove all scan through it.
import { applyExclusions, formatBytes, formatNumber, scan } from '@mac-cleaner/core';
import type { Exclusion, Finding, Rule, ScanContext, ScanReport } from '@mac-cleaner/core';

import type { CliEnv } from './env.ts';
import { sumBytes } from './findings.ts';
import { printableLine } from './output.ts';

interface ExcludedScan {
  report: ScanReport;
  /** Findings the user chose never to be suggested. */
  hidden: Finding[];
  /** Their total size. */
  hiddenBytes: number;
  /** Set when the exclusions could not be read: then nothing is hidden. */
  exclusionsError: string | null;
  exclusions: Exclusion[];
}

/** Scans, then leaves out what the user excluded in the app. Exclusions only ever hide items. */
export async function scanExcluded(env: CliEnv, rules: readonly Rule[], ctx: ScanContext): Promise<ExcludedScan> {
  const [raw, read] = await Promise.all([scan(rules, ctx, env.scanHooks), env.exclusions()]);
  const { report, hidden } = applyExclusions(raw, read.exclusions);
  return {
    report,
    hidden,
    hiddenBytes: sumBytes(hidden),
    exclusionsError: read.ok ? null : read.error,
    exclusions: read.exclusions,
  };
}

export function hiddenLine(scanned: ExcludedScan, cli: string): string | null {
  if (scanned.exclusionsError !== null) {
    return `Your "Never suggest this" choices were not applied: ${printableLine(scanned.exclusionsError)}.`;
  }
  if (scanned.hidden.length === 0) {
    return null;
  }
  return `${formatNumber(scanned.hidden.length)} items (${formatBytes(scanned.hiddenBytes)}) are hidden because you chose never to have them suggested (${cli} exclusions list).`;
}
