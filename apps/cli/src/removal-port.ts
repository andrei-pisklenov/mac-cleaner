// The CLI's side of removal: a small port the commands call. core-removal.ts implements it with
// the core removal module (packages/core/src/removal/); tests pass a recording fake or the real
// module on a fake home.
import { DEFAULT_RETENTION_DAYS } from '@mac-cleaner/core';
import type { AskAgain, ItemGroup, ItemState, RemovalMode, Rule, ScanContext, ScanReport } from '@mac-cleaner/core';

/** Items go to quarantine and can be restored for this many days. The CLI has no setting for it. */
export const RETENTION_DAYS = DEFAULT_RETENTION_DAYS;

export interface RemovalRequest {
  /** The fresh scan the IDs refer to, unchanged. The module checks each item against it again. */
  report: ScanReport;
  rules: readonly Rule[];
  /** Finding IDs to remove: Safe, quarantine kind, ready. */
  ids: readonly string[];
  /** quarantine: restorable for RETENTION_DAYS. permanent: Safe items only, deleted for good at once. */
  mode: RemovalMode;
  /** A fresh context (fresh system probe), never the one the scan used. */
  ctx: ScanContext;
  /** Runs the rules again in a scan process; without it, in this process. */
  findAgain?: AskAgain;
}

export interface MovedItem {
  id: string;
  /** With ~, never absolute. */
  displayPath: string;
  bytes: number;
}

export interface SkippedItem {
  id: string;
  displayPath?: string;
  reason: string;
}

export interface RemovalOutcome {
  /** The quarantine run, for restore. Null when nothing moved. */
  runId: string | null;
  /** Set when nothing was removed for a reason that applies to the whole request. */
  aborted?: string;
  /** Moved to quarantine. */
  moved: MovedItem[];
  /** Deleted for good (mode permanent). */
  deleted: MovedItem[];
  skipped: SkippedItem[];
}

export interface QuarantineItem {
  id: string;
  /** Position in the run, accepted by restore like the ID. */
  n: number;
  title: string;
  displayPath: string;
  bytes: number;
  state: ItemState;
  /**
   * The items' group (the node_modules folders of one project, removed in the app), when the
   * run recorded one. restore accepts its ID for all of its items.
   */
  group?: ItemGroup;
}

export interface QuarantineRun {
  runId: string;
  createdAt: string;
  /** After this, Safe items may be purged (`quarantine purge --expired`, or the app at start) and their space freed. */
  purgeAfter: string;
  mode: RemovalMode;
  items: QuarantineItem[];
}

export interface QuarantineListing {
  runs: QuarantineRun[];
  /** Folders in the quarantine without a valid manifest: shown, never purged automatically. */
  unrecorded: string[];
}

interface RestoreOutcome {
  restored: MovedItem[];
  /**
   * Always empty: restore never moves aside what stands at an original place, it skips the item
   * (specs/20261219-235718-restore-safety/). Kept so the JSON keeps its schema version 1.
   */
  replaced: string[];
  skipped: SkippedItem[];
}

export interface PurgeOutcome {
  /** Deleted for good: Safe items of runs whose retention ended. */
  purged: MovedItem[];
  skipped: SkippedItem[];
}

export interface RemovalPort {
  removeFindings: (request: RemovalRequest) => Promise<RemovalOutcome>;
  listQuarantine: (ctx: ScanContext) => Promise<QuarantineListing>;
  /** Restores the given items (finding IDs, numbers or group IDs) of a run, or the whole run when empty. */
  restore: (ctx: ScanContext, runId: string, items: readonly string[]) => Promise<RestoreOutcome>;
  /**
   * Deletes for good the Safe items of runs whose retention ended, as the app does at start.
   * Needs review items are never purged here.
   */
  purgeExpired: (ctx: ScanContext, now: Date) => Promise<PurgeOutcome>;
}
