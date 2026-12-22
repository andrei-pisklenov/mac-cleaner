// Settings values the main process and the window both need. No imports from @mac-cleaner/core
// here: the window bundle must not pull in Node code. settings.test.ts checks that the defaults
// and ranges match core's DEFAULT_RETENTION_DAYS and STALE_* constants.
import type { SettingsView } from './api.ts';

/** How many days quarantine keeps items: the only values Settings offers and the main process accepts. */
export const RETENTION_CHOICES = [7, 14, 30, 60, 90] as const;

export const DEFAULT_SETTINGS: SettingsView = {
  retentionDays: 30,
  unusedAfterDays: 180,
  staleProjectDays: 180,
  staleWorktreeDays: 14,
  dateForm: 'relative',
};

/**
 * The day sliders: their range and step in Settings (and "unused after" on the Apps page). The
 * main process accepts only whole numbers within the range.
 */
export const SETTING_RANGES = {
  unusedAfterDays: { min: 30, max: 730, step: 10 },
  staleProjectDays: { min: 30, max: 730, step: 10 },
  staleWorktreeDays: { min: 7, max: 365, step: 1 },
} as const;
