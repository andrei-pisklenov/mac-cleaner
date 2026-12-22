// App information and the sidebar's disk and held-space numbers.
export type FullDiskAccess = 'granted' | 'denied' | 'unknown';

export interface DiskSpace {
  /** Blocks no file uses now (statfs, what `df` reports). */
  freeBytes: number;
  totalBytes: number;
  /**
   * What macOS can make free for an app that needs it: free space plus purgeable data such as Time
   * Machine local snapshots (NSURLVolumeAvailableCapacityForImportantUsageKey, what Finder and System
   * Settings show). Left out when it could not be read, is not above `freeBytes`, or the app runs on
   * a fake home.
   */
  availableBytes?: number;
  /**
   * Time Machine local snapshots on the startup disk (`tmutil listlocalsnapshotdates /`): how many,
   * and when the oldest was taken (ISO time). Only together with `availableBytes`, only when there
   * is at least one and the list was read within 2 seconds; never on a fake home.
   */
  localSnapshots?: { count: number; oldest: string };
}

/** Space that is used now and comes back later: numbers only, never paths. */
export interface HeldSpace {
  /**
   * The Trash of the home folder (~/.Trash), null when it cannot be read (no Full Disk Access) or
   * its first measurement is still running. A missing or empty Trash has 0 items. The Trash of
   * other drives is not counted.
   */
  trash: { items: number; bytes: number; partial: boolean } | null;
  /** Bytes still in quarantine: the Quarantine page's "held". */
  quarantineBytes: number;
}

export interface AppInfo {
  /** The Node version inside Electron; the smoke test checks it. */
  node: string;
  rulesVersion: number;
  fullDiskAccess: FullDiskAccess;
  disk: DiskSpace | null;
}
