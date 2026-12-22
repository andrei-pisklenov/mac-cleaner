// The two inactivity thresholds of the project rules, as the app's Settings hold them:
// --stale-project-days and --stale-worktree-days, with the same limits.
import {
  STALE_PROJECT_DAYS,
  STALE_PROJECT_DAYS_MAX,
  STALE_PROJECT_DAYS_MIN,
  STALE_WORKTREE_DAYS,
  STALE_WORKTREE_DAYS_MAX,
  STALE_WORKTREE_DAYS_MIN,
} from '@mac-cleaner/core';

export interface Thresholds {
  /** Days without a change after which a project counts as inactive. */
  staleProjectDays: number;
  /** The same for projects in a linked git worktree. */
  staleWorktreeDays: number;
}

export const DEFAULT_THRESHOLDS: Thresholds = {
  staleProjectDays: STALE_PROJECT_DAYS,
  staleWorktreeDays: STALE_WORKTREE_DAYS,
};

export const THRESHOLD_FLAGS = {
  '--stale-project-days': { key: 'staleProjectDays', min: STALE_PROJECT_DAYS_MIN, max: STALE_PROJECT_DAYS_MAX },
  '--stale-worktree-days': { key: 'staleWorktreeDays', min: STALE_WORKTREE_DAYS_MIN, max: STALE_WORKTREE_DAYS_MAX },
} as const;

type ThresholdFlag = keyof typeof THRESHOLD_FLAGS;

export function isThresholdFlag(flag: string): flag is ThresholdFlag {
  return Object.hasOwn(THRESHOLD_FLAGS, flag);
}

/** The days for one flag, or an error message: a whole number within the Settings' limits. */
export function parseDays(flag: ThresholdFlag, value: string): number | string {
  const { min, max } = THRESHOLD_FLAGS[flag];
  const days = /^\d+$/.test(value) ? Number(value) : Number.NaN;
  return Number.isInteger(days) && days >= min && days <= max
    ? days
    : `${flag} takes a whole number of days from ${String(min)} to ${String(max)}`;
}

/** True when both values are whole numbers within the limits (a plan file is checked with this). */
export function validThresholds(value: Partial<Record<keyof Thresholds, unknown>>): boolean {
  return Object.values(THRESHOLD_FLAGS).every(({ key, min, max }) => {
    const days = value[key];
    return typeof days === 'number' && Number.isInteger(days) && days >= min && days <= max;
  });
}
