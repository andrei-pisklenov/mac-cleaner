// The public surface of @mac-cleaner/core: what the app and the command line use, and no more
// (export another type here when an app needs it). Core's own tests import from the source files.
// Subpaths: `./size`, `./app-usage` and `./time` (no Node code, for the window), `./measure` (the
// protocol of the measuring processes) and `./testing` (test helpers).

// Scanning: the rules, the scanner and its report, measuring in separate processes.
export { loadCustomRules, RULES, RULES_VERSION } from './rules/index.ts';
export type { CleanupOption, CustomRule, ListName, Rule, ScanContext } from './rules/index.ts';
export {
  STALE_PROJECT_DAYS,
  STALE_PROJECT_DAYS_MAX,
  STALE_PROJECT_DAYS_MIN,
  STALE_WORKTREE_DAYS,
  STALE_WORKTREE_DAYS_MAX,
  STALE_WORKTREE_DAYS_MIN,
} from './rules/thresholds.ts';
export { scan, SKIPPED_FOLDER_ID } from './scanner.ts';
export type { Finding, ScanHooks, ScanProblem, ScanReport } from './scanner.ts';
export { forkMeasureWorker } from './measure/fork.ts';
// Scans in a process of their own, which a folder macOS never answers for cannot hold up for good.
export { forkScanProcess } from './scan-process/fork.ts';
export { localScanRunner, processScanRunner } from './scan-process/runner.ts';
export type { ScanRunner } from './scan-process/runner.ts';
export type { AgainOutcome, JobContext, JobProgress } from './scan-process/job.ts';
export type { SpawnMeasureWorker } from './measure/protocol.ts';

// The system probe: processes, tools, open files, snapshots.
export { createMacSystemProbe } from './system/probe.ts';
export type { SystemProbe } from './system/probe.ts';
export { runProgram } from './system/run-program.ts';

// The Apps list: installed apps and the data they keep.
export { scanApps } from './apps/inventory.ts';
export type { AppEntry, MatchKind } from './apps/inventory.ts';

// Exclusions ("Never suggest this") and the app's own data folders.
export { applyExclusions, exclusionMatcher, readExclusions, sanitizeExclusions } from './exclusions.ts';
export type { Exclusion, ExclusionsRead } from './exclusions.ts';
export { APP_DATA_FOLDER, APP_SETTINGS_FILE, APP_USER_DATA_FOLDER, CLI_PLAN_FOLDER } from './app-data.ts';

// The Large folders view and the Trash.
export { measureTree, retotal } from './measure/tree.ts';
export type { FolderNode } from './measure/tree.ts';
export { listTrash, sizeTrash } from './trash.ts';
export type { TrashListing } from './trash.ts';

// Statistics of what was cleaned.
export { readActionLog } from './stats/history.ts';
export type { ActionLogEntry } from './stats/history.ts';
export { readCleanupStats } from './stats/stats.ts';
export type { CleanupStats, FreedHow, RuleInfo } from './stats/stats.ts';

// Paths and sizes for display.
export { realPath, realPathSync } from './realpath.ts';
export { isStrictlyInside, scrubHome, tildify } from './paths.ts';
export { privacyProtectedPlace } from './privacy-places.ts';
export { formatBytes } from './measure/size.ts';
export { dateFormat, formatNumber, plural, setDisplayLocale } from './format.ts';

// Removal: quarantine, the Trash, tool commands, restore, purge and the action log.
export * from './removal/index.ts';
