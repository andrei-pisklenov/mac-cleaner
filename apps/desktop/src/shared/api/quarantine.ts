// The Quarantine page and History.
import type { ListName, NounView } from './scan.ts';

export interface QuarantineItemView {
  n: number;
  title: string;
  /** Original place, with ~. */
  displayPath: string;
  list: ListName;
  bytes: number;
  state: 'pending' | 'moved' | 'restored' | 'purged' | 'purge-incomplete' | 'failed';
  origin: 'removal' | 'replaced-on-restore';
  reason: string | null;
  /** A project's node_modules folders, shown as one entry. Null for older runs and single items. */
  group: { id: string; title: string; displayPath: string; noun: NounView } | null;
  /**
   * Its original place is one macOS privacy protection guards, so other programs can read it here.
   * Derived from the recorded original path each time, so older runs are marked too.
   */
  privacyProtected: boolean;
}

/** Items of one quarantine run, by their number in the run. */
export interface QuarantineSelectionView {
  runId: string;
  items: number[];
}

export interface QuarantineRunView {
  runId: string;
  createdAt: string;
  purgeAfter: string;
  mode: 'quarantine' | 'permanent';
  items: QuarantineItemView[];
  /** Bytes still held (items in state "moved"; partly deleted items are not counted). */
  heldBytes: number;
}

export interface QuarantineView {
  runs: QuarantineRunView[];
  heldBytes: number;
  /** Quarantine folders without a readable manifest: shown, never purged automatically. */
  unrecorded: string[];
}

export interface HistoryEntryView {
  at: string;
  event: string;
  runId: string | null;
  findingId: string | null;
  path: string | null;
  bytes: number | null;
  reason: string | null;
  /** The item's group, so a project's folders show as one entry. Null in older log lines. */
  group: { id: string; title: string; noun: NounView } | null;
  /** Where it came from: the app or the command line. Null in older log lines that do not record it. */
  source: 'app' | 'cli' | null;
  /** For a deletion: how much more free space macOS reported right afterwards; null when not measured. */
  freeGain: number | null;
}
