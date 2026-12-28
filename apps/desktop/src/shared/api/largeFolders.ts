// The Large folders view.
import type { ListName } from './scan.ts';

/**
 * How the Large folders view treats a folder: listed (enter), sized but never listed (a Photos
 * library, .git), protected and not entered (closed), or a cloud service's folder (synced).
 */
type FolderAccessView = 'enter' | 'size-only' | 'closed' | 'synced';

export interface LargeFolderEntryView {
  /** Opaque; the main process maps it to the folder. */
  id: string;
  name: string;
  /** With ~. */
  displayPath: string;
  access: FolderAccessView;
  bytes: number;
  files: number;
  /** Some entries could not be read (often Full Disk Access), so the size is a lower bound. */
  partial: boolean;
  /** Protected or synced folders inside that were not entered. */
  closedInside: number;
  /** Cloud files inside that are not downloaded (no space used). */
  notOnDisk: number;
  newestChange: string | null;
  /** When the folder itself was created, ISO date; null when unknown or not measured. */
  created: string | null;
  /** A finding of the latest scan for exactly this folder. */
  finding: { id: string; list: ListName; title: string } | null;
  /** Findings of the latest scan in this folder (or for it): how many and how big. */
  covered: { items: number; bytes: number };
}

export interface LargeFolderView {
  folder: LargeFolderEntryView;
  /** From the home folder down to the folder's parent, for the path bar. */
  trail: { id: string; name: string }[];
  /** Subfolders, largest first. */
  children: LargeFolderEntryView[];
  /** Files directly in the folder. */
  looseFiles: { items: number; bytes: number };
  measuredAt: string;
  /** False before the first scan: whether rules cover a folder is not known then. */
  scanned: boolean;
  /** Folders in here that were skipped because macOS did not answer for them, with ~. */
  skipped: string[];
}

export type LargeFoldersResult =
  | { status: 'done'; view: LargeFolderView }
  | { status: 'cancelled' }
  /** A scan or another measurement runs. */
  | { status: 'busy' }
  | { status: 'failed'; message: string };

/**
 * About how long a walk still takes: seconds as a coarse step (whole minutes from 120, then 60, 45,
 * 30, 20, 10 and 5 for "a few seconds"), or 'almost' once the expected entries are counted.
 */
export type LargeFoldersTimeLeft = number | 'almost';

export interface LargeFoldersProgress {
  files: number;
  folders: number;
  bytes: number;
  /** Time since the walk started. */
  elapsedMs: number;
  /** Share done (at most 0.99), from the previous walk's count; null on a folder's first walk. */
  fraction: number | null;
  /** Null on a first walk and in the first seconds of the others. */
  timeLeft: LargeFoldersTimeLeft | null;
  /** The folder macOS has not answered for during the last seconds, with ~, or null. */
  waitingFor: string | null;
}
