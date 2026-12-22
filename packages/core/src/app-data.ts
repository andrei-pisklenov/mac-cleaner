// Where Mac Cleaner keeps its own data, relative to the home folder. The deny-list protects all
// three folders (deny.ts), so no rule can ever offer the app's own data for removal; the removal
// module relies on that for the quarantine (removal/moves.ts).
//
// Two folders have nearly the same name, on purpose:
// - `MacCleaner` (no space) is chosen by this library and holds what both the app and the command
//   line write: the quarantine and the command line's removal plans.
// - `Mac Cleaner` (with a space) is Electron's userData folder, which Electron names after the
//   product name; it holds the app's settings, which the command line reads for exclusions.

/** The quarantine and the command line's removal plans. */
export const APP_DATA_FOLDER = 'Library/Application Support/MacCleaner';

/** The action log. */
export const APP_LOG_FOLDER = 'Library/Logs/MacCleaner';

/** Electron's userData folder for the product name "Mac Cleaner": the app's settings. */
export const APP_USER_DATA_FOLDER = 'Library/Application Support/Mac Cleaner';

/** The app's settings file (retention, thresholds, exclusions). */
export const APP_SETTINGS_FILE = `${APP_USER_DATA_FOLDER}/settings.json`;

/** Where `plan --safe` keeps plans until `remove --plan <code>`. */
export const CLI_PLAN_FOLDER = `${APP_DATA_FOLDER}/cli-plans`;

/** One folder per removal run, with its manifest and the moved items. */
export const QUARANTINE_FOLDER = `${APP_DATA_FOLDER}/Quarantine`;

/** One JSON line per removal, restore, purge and tool command. */
export const ACTION_LOG_FILE = `${APP_LOG_FOLDER}/actions.jsonl`;
