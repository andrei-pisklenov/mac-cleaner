// A scan without the items the user chose never to have suggested ("Never suggest this" in the
// app). scan, plan and remove all scan through it.
import { applyExclusions, formatBytes, formatNumber, scan } from '@mac-cleaner/core';
import type { AppEntry, Exclusion, Finding, Rule, ScanContext, ScanReport } from '@mac-cleaner/core';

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
  /** The installed apps, when asked for; otherwise empty. */
  apps: AppEntry[];
}

/** Scans, then leaves out what the user excluded in the app. Exclusions only ever hide items. */
export async function scanExcluded(
  env: CliEnv,
  rules: readonly Rule[],
  ctx: ScanContext,
  options: { apps?: boolean } = {},
): Promise<ExcludedScan> {
  const [raw, read] = await Promise.all([scanWith(env, rules, ctx, options.apps === true), env.exclusions()]);
  const { report, hidden } = applyExclusions(raw.report, read.exclusions);
  return {
    report,
    hidden,
    hiddenBytes: sumBytes(hidden),
    exclusionsError: read.ok ? null : read.error,
    exclusions: read.exclusions,
    apps: raw.apps ?? [],
  };
}

async function scanWith(
  env: CliEnv,
  rules: readonly Rule[],
  ctx: ScanContext,
  apps: boolean,
): Promise<{ report: ScanReport; apps: AppEntry[] | null }> {
  if (env.runner !== undefined) {
    return env.runner.scan(rules.map((rule) => rule.id), ctx, apps ? {} : null);
  }
  const report = await scan(rules, ctx);
  return { report, apps: apps ? await env.listApps(ctx) : null };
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
