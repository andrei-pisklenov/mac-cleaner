// How long a project must be inactive before the project rules offer its folders, and the range
// the app's Settings allow. The CLI's flags and the app's Settings read the same values.
import type { ScanContext } from './types.ts';

/** Default for "inactive after N days" when the scan does not set one (the app's Settings do). */
export const STALE_PROJECT_DAYS = 180;
/** The range the app's Settings allow. */
export const STALE_PROJECT_DAYS_MIN = 30;
export const STALE_PROJECT_DAYS_MAX = 730;
/** Default for projects in a linked git worktree: worktrees are made for one task and left behind. */
export const STALE_WORKTREE_DAYS = 14;
export const STALE_WORKTREE_DAYS_MIN = 7;
export const STALE_WORKTREE_DAYS_MAX = 365;

function inRange(days: number | undefined, min: number, max: number, fallback: number): number {
  return days !== undefined && Number.isInteger(days) && days >= min && days <= max ? days : fallback;
}

export function staleProjectDays(ctx: ScanContext): number {
  return inRange(ctx.staleProjectDays, STALE_PROJECT_DAYS_MIN, STALE_PROJECT_DAYS_MAX, STALE_PROJECT_DAYS);
}

export function staleWorktreeDays(ctx: ScanContext): number {
  return inRange(ctx.staleWorktreeDays, STALE_WORKTREE_DAYS_MIN, STALE_WORKTREE_DAYS_MAX, STALE_WORKTREE_DAYS);
}
