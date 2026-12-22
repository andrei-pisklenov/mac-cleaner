// The Settings page and "Never suggest this".
import type { ScanReportView } from './scan.ts';

export interface SettingsView {
  retentionDays: number;
  unusedAfterDays: number;
  /** node_modules of projects unchanged for this many days are offered (Needs review). */
  staleProjectDays: number;
  /** The same for projects in a linked git worktree. */
  staleWorktreeDays: number;
  /** How item dates (Created, Updated) are shown: "3 months ago" or "Sep 12, 2026". */
  dateForm: DateForm;
}

export type DateForm = 'relative' | 'absolute';

/** "Never suggest this": one item, one group (a project's folders) or everything a rule finds. */
export interface ExclusionTargetView {
  kind: 'finding' | 'group' | 'rule';
  /** A finding ID, a group ID or a rule ID of the latest scan. */
  id: string;
}

export interface ExclusionView extends ExclusionTargetView {
  title: string;
  /** With ~; null for rules and items without a path. */
  displayPath: string | null;
  ruleTitle: string;
  addedAt: string;
}

/** After an exclusion was added or removed: the list, and the latest scan filtered again. */
export interface ExclusionChangeView {
  exclusions: ExclusionView[];
  report: ScanReportView | null;
}
