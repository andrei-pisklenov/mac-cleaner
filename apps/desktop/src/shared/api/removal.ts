// Removal requests from the window and their results: items by ID (Remove app names its ticked data
// folders by their ~ path, see AppRemovalRequestView); results carry titles, statuses and reasons,
// never paths.
export type RemovalMode = 'quarantine' | 'trash' | 'permanent';

/**
 * The button the user pressed decides the mode: Safe items go to the Trash, to quarantine or are
 * deleted for good; Needs review items go to quarantine or the Trash, never deleted for good.
 */
export interface RemovalRequestView {
  findingIds: string[];
  mode: RemovalMode;
  /** Needs review items: the typed word and the IDs whose warnings were ticked. */
  confirmation?: { typed: string; acknowledged: string[] };
  /**
   * One tool-command item (Docker build cache) the user chose on its own; the tool deletes it for
   * good. The request then names only that item.
   */
  runCommands?: string[];
  /**
   * The user ticked "I understand this cannot be undone". Needed for "permanent" and for a tool
   * command; the main process refuses either without it.
   */
  irreversible?: boolean;
}

interface RemovalItemView {
  findingId: string;
  title: string;
  status: 'moved' | 'trashed' | 'deleted' | 'skipped' | 'failed';
  reason: string | null;
  /** What a tool reported, for tool-command items. */
  detail: string | null;
  bytes: number;
}

export interface RemovalResultView {
  runId: string | null;
  aborted: string | null;
  items: RemovalItemView[];
}

export interface AppRemovalRequestView {
  appId: string;
  /**
   * The data folders the user kept ticked, by their ~ display path. Main matches each one against
   * a fresh look at the app (core's removeApp) and never uses it as a path itself.
   */
  parts: string[];
  typed: string;
  acknowledged: boolean;
}

export interface AppRemovalResultView {
  aborted: string | null;
  /** macOS needs an admin password for the app itself: the user drags it to the Trash in Finder. */
  needsFinder: boolean;
  app: 'trashed' | 'uninstalled' | 'kept';
  /** The quarantine run holding the app's data, for restoring it. */
  runId: string | null;
  parts: RemovalItemView[];
}

/**
 * What a removal or purge works on now: `done` of `total` items in this phase, and the item's
 * title (never a path). Checking is the slow part for large folders; moving is quick.
 */
export interface RemovalProgressView {
  phase: 'checking' | 'moving' | 'deleting' | 'running';
  done: number;
  total: number;
  title: string;
}
