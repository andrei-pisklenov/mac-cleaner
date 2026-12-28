// The contract between the renderer (untrusted UI) and the main process.
// The renderer never gets file system access; it can only call these functions. It gets paths only
// for display, with ~ for the home folder (a path outside it, such as an app in /Applications,
// shows whole). It names findings, groups, app parts and Large folders by ID, quarantine items by
// run and number, and Remove app names its ticked data folders by their ~ path, which main matches
// only against a fresh look at that app. Main never uses a value from the window as a path.
// The types are split by area in api/; this file re-exports them all, with the API and its channels.

export type * from './api/app.ts';
export type * from './api/scan.ts';
export type * from './api/removal.ts';
export type * from './api/quarantine.ts';
export type * from './api/stats.ts';
export type * from './api/settings.ts';
export type * from './api/largeFolders.ts';

import type { AppInfo, DiskSpace, HeldSpace } from './api/app.ts';
import type { LargeFoldersProgress, LargeFoldersResult } from './api/largeFolders.ts';
import type { HistoryEntryView, QuarantineSelectionView, QuarantineView } from './api/quarantine.ts';
import type { AppRemovalRequestView, AppRemovalResultView, RemovalProgressView, RemovalRequestView, RemovalResultView } from './api/removal.ts';
import type { ScanProgress, ScanResult } from './api/scan.ts';
import type { ExclusionChangeView, ExclusionTargetView, ExclusionView, SettingsView } from './api/settings.ts';
import type { CleanupStatsView } from './api/stats.ts';

/** An item that would go back into a folder macOS protects, with its original place in `~` form. */
export interface ProtectedRestoreView {
  n: number;
  title: string;
  path: string;
}

/** What a restore would ask about, and the numbers of the other chosen items. */
export interface RestorePreviewView {
  asking: ProtectedRestoreView[];
  others: number[];
}

export interface MacCleanerApi {
  /**
   * The display locale for numbers and dates (main/locale.ts: English with the Mac's region, for
   * example "en-DE"); undefined if it did not arrive, and the page then keeps its default.
   */
  locale: string | undefined;
  info: () => Promise<AppInfo>;
  /** Runs a read-only scan. Progress arrives through onScanProgress. */
  scan: () => Promise<ScanResult>;
  cancelScan: () => Promise<void>;
  /** Subscribes to scan progress; returns a function that unsubscribes. */
  onScanProgress: (listener: (progress: ScanProgress) => void) => () => void;
  /** Shows a finding of the latest scan in Finder. */
  revealFinding: (findingId: string) => Promise<boolean>;
  /**
   * Copies a command of a finding of the latest scan to the clipboard: its cleanup option `optionId`,
   * or with null a report-only finding's single command.
   */
  copyCommand: (findingId: string, optionId: string | null) => Promise<boolean>;
  /** Opens a rule's source link in the browser. Only URLs that a rule lists are accepted. */
  openSource: (url: string) => Promise<boolean>;
  /** Opens System Settings at Privacy & Security › Full Disk Access. */
  openFullDiskAccessSettings: () => Promise<void>;
  /** Removes findings of the latest scan; every item is checked again first. Progress: onRemovalProgress. */
  remove: (request: RemovalRequestView) => Promise<RemovalResultView>;
  /** Removes a whole app: the app to the Trash (or brew uninstall), its data to quarantine. */
  removeApp: (request: AppRemovalRequestView) => Promise<AppRemovalResultView>;
  quarantine: () => Promise<QuarantineView>;
  /**
   * The chosen items of a run that would go back into a folder macOS protects: the window asks
   * before it restores them (specs/20261221-125240-restore-protected-places/ FR-010). Read only.
   */
  restorePreview: (runId: string, items?: number[]) => Promise<RestorePreviewView>;
  /**
   * Puts items of a run back (all when `items` is left out). An item going back into a protected
   * place moves only when its number is in `confirmed`; main and core decide which items those are.
   */
  restore: (runId: string, items?: number[], confirmed?: number[]) => Promise<{ restored: number; skipped: string[] }>;
  /**
   * Deletes the selected quarantine items for good, partly deleted ones again. Needs the typed
   * word "delete". Progress arrives through onRemovalProgress.
   */
  purge: (selection: QuarantineSelectionView[], typed: string) => Promise<{ purged: number; skipped: string[] }>;
  /** Subscribes to the progress of remove and purge; returns a function that unsubscribes. */
  onRemovalProgress: (listener: (progress: RemovalProgressView) => void) => () => void;
  /**
   * Subscribes to fresh disk space, sent after remove, removeApp, restore and purge, after the
   * startup purge of expired items, and when the window comes to the front. Returns a function
   * that unsubscribes.
   */
  onDiskSpace: (listener: (disk: DiskSpace) => void) => () => void;
  /**
   * What the Trash and quarantine hold now; a Trash that did not change is not measured again, and
   * a long measurement sends its result later through onHeldSpace.
   */
  heldSpace: () => Promise<HeldSpace>;
  /** Subscribes to fresh held space, sent at the same moments as onDiskSpace. */
  onHeldSpace: (listener: (held: HeldSpace) => void) => () => void;
  /** Opens the Trash in Finder, where the user can empty it; Mac Cleaner never empties it. */
  openTrash: () => Promise<boolean>;
  /** The newest entries of the action log, newest first. */
  history: () => Promise<HistoryEntryView[]>;
  settings: () => Promise<SettingsView>;
  saveSettings: (settings: SettingsView) => Promise<SettingsView>;
  /** Space freed, held in quarantine and moved to the Trash, from this Mac's own records. */
  stats: () => Promise<CleanupStatsView>;
  /** "Never suggest this" entries, newest first. */
  exclusions: () => Promise<ExclusionView[]>;
  /** Hides an item, a group or a rule from now on; the main process checks the ID against the latest scan. */
  addExclusion: (target: ExclusionTargetView) => Promise<ExclusionChangeView>;
  /** Suggests it again (undo). */
  removeExclusion: (target: ExclusionTargetView) => Promise<ExclusionChangeView>;
  /**
   * The Large folders view of a folder: null for the home folder, else an ID from an earlier view.
   * Answers from the last measurement when it covers the folder; `fresh` measures again.
   * Progress arrives through onLargeFoldersProgress.
   */
  largeFolders: (id: string | null, fresh: boolean) => Promise<LargeFoldersResult>;
  cancelLargeFolders: () => Promise<void>;
  onLargeFoldersProgress: (listener: (progress: LargeFoldersProgress) => void) => () => void;
  /** Shows a folder of the Large folders view in Finder. */
  revealLargeFolder: (id: string) => Promise<boolean>;
}

/** The renderer's switch that carries the display locale from main to the preload (window.ts). */
export const LOCALE_SWITCH = '--mac-cleaner-locale=';

/** What the preload accepts as a locale from that switch: "en", "en-DE". */
export const LOCALE_TAG = /^[a-z]{2,3}(-[A-Z]{2})?$/;

export const IPC = {
  info: 'app:info',
  scan: 'scan:start',
  cancelScan: 'scan:cancel',
  scanProgress: 'scan:progress',
  revealFinding: 'finding:reveal',
  copyCommand: 'finding:copy-command',
  openSource: 'link:open-source',
  openFullDiskAccessSettings: 'app:open-fda-settings',
  remove: 'removal:remove',
  removeApp: 'removal:remove-app',
  quarantine: 'removal:quarantine',
  restore: 'removal:restore',
  restorePreview: 'removal:restore-preview',
  purge: 'removal:purge',
  removalProgress: 'removal:progress',
  diskSpace: 'app:disk-space',
  heldSpace: 'app:held-space',
  heldSpaceChanged: 'app:held-space-changed',
  openTrash: 'app:open-trash',
  history: 'history:list',
  settings: 'settings:get',
  saveSettings: 'settings:save',
  stats: 'stats:get',
  exclusions: 'exclusions:list',
  addExclusion: 'exclusions:add',
  removeExclusion: 'exclusions:remove',
  largeFolders: 'large-folders:open',
  cancelLargeFolders: 'large-folders:cancel',
  largeFoldersProgress: 'large-folders:progress',
  revealLargeFolder: 'large-folders:reveal',
} as const;
