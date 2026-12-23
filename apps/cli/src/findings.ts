// What a finding or an app is, as the summary, plans and the scan output all need to know it.
// A leaf module (core imports only), so plan.ts can use it without an import cycle.
import type { AppEntry, Finding } from '@mac-cleaner/core';
import { appStatus, UNUSED_APP_DAYS } from '@mac-cleaner/core/app-usage';

export type RemovalKind = 'quarantine' | 'deleted-for-good';

/** Adds sizes up, without items whose size something else the scan shows already counts (Docker's disk). */
export function sumBytes(items: readonly { bytes: number; countedElsewhere?: true }[]): number {
  return items.reduce((sum, item) => sum + (item.countedElsewhere === true ? 0 : item.bytes), 0);
}

/** Apps unused for UNUSED_APP_DAYS, by the same rule as the app's Apps page. */
export function unusedApps(apps: readonly AppEntry[], now: Date): AppEntry[] {
  return apps.filter((app) => appStatus(app, UNUSED_APP_DAYS, now.getTime()) === 'unused');
}

/**
 * Shown only: report rules, which you remove yourself (for example Docker data, the Trash, macOS
 * installers), and the whole System list (needs an admin password).
 */
export function isReportOnly(finding: Finding): boolean {
  return finding.action.kind === 'report' || finding.list === 'system';
}

export function removalKind(finding: Finding): RemovalKind {
  return finding.action.kind === 'command' ? 'deleted-for-good' : 'quarantine';
}
