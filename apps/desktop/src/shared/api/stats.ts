// The cleanup statistics on Overview and History: numbers only.
import type { ListName } from './scan.ts';

interface StageTotalView {
  bytes: number;
  items: number;
}

/**
 * How much space Mac Cleaner gave back, computed in the main process from this Mac's quarantine
 * records and action log. Freed: purged from quarantine, deleted for good, or removed by a tool
 * command. Held: still in quarantine, still using its space. Trash: freed only when the user
 * empties the Trash. Restored items never count. No paths.
 */
export interface CleanupStatsView {
  generatedAt: string;
  freed: { allTime: StageTotalView; thisMonth: StageTotalView };
  /**
   * All-time freed space by how it came back: retention (its time in quarantine was up), chosen
   * ("Delete for good"), permanent (permanent mode), tool (a tool's own command), unknown (older log
   * lines do not record it). Only the ways that freed something.
   */
  freedBy: { how: 'retention' | 'chosen' | 'permanent' | 'tool' | 'unknown'; bytes: number; items: number }[];
  /** Deletions with free space measured before and after (older log lines lack it). Approximate. */
  measured: { items: number; deletedBytes: number; freeGainBytes: number };
  /** A Time Machine local snapshot older than these deletions may still keep up to this much on the disk. */
  snapshotHold: { since: string; bytes: number; items: number } | null;
  held: StageTotalView;
  trash: { allTime: StageTotalView; thisMonth: StageTotalView };
  restored: StageTotalView;
  /** The last 12 calendar months, oldest first. month is "YYYY-MM". */
  months: { month: string; freedBytes: number; trashBytes: number }[];
  byList: { list: ListName | 'unknown'; bytes: number; items: number }[];
  byCategory: {
    category: string;
    title: string;
    bytes: number;
    items: number;
    rules: { ruleId: string; title: string; bytes: number; items: number }[];
  }[];
  damagedLogLines: number;
}
