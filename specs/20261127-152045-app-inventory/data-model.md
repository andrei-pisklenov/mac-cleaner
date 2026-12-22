# Data Model: App inventory (Apps and folders)

The inventory is computed by every scan and kept in memory in the main process with the latest
report. It is never written to disk by the app. `scan --json` includes it (`apps`, see
[docs/cli.md](../../docs/cli.md)); the window gets the view types below.

## App entry (`AppEntry`, core)

| Field | Meaning |
|---|---|
| `id` | `app:` plus the bundle ID, or plus the app's path (home folder as `~`) when there is none. A second copy with the same bundle ID gets `app:<path>` the same way. Apps in `/Applications` keep their absolute path, which names no user |
| `name` | The bundle's file name without `.app` |
| `bundleId` | `CFBundleIdentifier` when it is a valid bundle ID (letters, digits, `.` and `-`), else null |
| `version` | `CFBundleShortVersionString`, or null |
| `path`, `displayPath` | Absolute path (main process only) and the `~` form |
| `origin` | `app-store` (App Store receipt), `macos` (`com.apple.*` without receipt), `homebrew` (a Caskroom link points to this bundle), `other` |
| `homebrewCask` | The token of the cask whose Caskroom link points to exactly this bundle (the same check removal uses), or null |
| `lastUsed`, `useCount` | From Spotlight; null means unknown, never unused |
| `running` | true, false, or null when running apps could not be checked. An app without a bundle ID counts as not running |
| `hasExtensions` | `Contents/PlugIns` holds an `.appex` |
| `partOfMacOS` | Ships with macOS; never removed |
| `appBytes`, `dataBytes`, `possibleBytes`, `totalBytes` | App size; strong data; name-only matches (not shared ones); app plus strong data |
| `dataNewestChange` | Newest change in the strong data, ISO date |
| `parts` | The app first, then each part found, strongest place first; one entry per real path |

Entries are sorted by `totalBytes`, largest first.

## App part (`AppPart`)

| Field | Meaning |
|---|---|
| `path`, `displayPath` | The real path and its `~` form |
| `label` | "The app", "App data", "Cache", "Settings and plugins", "App data (by name)", … |
| `match` | See below |
| `strong` | true for every match except `name` and parts with `sharedWith` |
| `bytes`, `newestChange` | Measured like a finding: allocated bytes, newest change |
| `created` | Birth time of the folder (or the app), ISO or null |
| `sharedWith` | Set when another JetBrains build uses the folder, or that could not be ruled out: who, with `~` paths |

**Match kinds**: `app` (the bundle), `bundle-id` (named after the exact bundle ID), `known` (a data
folder this app is known to use), `jetbrains` (from the IDE's `product-info.json`
`dataDirectoryName`), `name` (only the name matches; never counted, never removed).

**Validation**: a part is accepted only when it exists, is not a symbolic link, is owned by the
user, and its real path is strictly inside the home folder and not on the deny-list. Relative
places with an empty, `.` or `..` segment are dropped.

## Window views (`AppView`, `AppPartView`, `shared/api.ts`)

The same fields without absolute paths. Each part gets an `id` `<app id>#<index>`, which the window
sends to show it in Finder; the main process looks the path up in the latest inventory.

## Setting

`unusedAfterDays` in the app's `settings.json`: integer 30–730, default 180. Any other value falls
back to the default.

## App removal request and result

- **Request** (window to main): `appId`, `parts` (the `~` paths of the ticked data parts, at most
  500), `typed` (must be `delete`), `acknowledged` (the ticked warning).
- **Result**: `app` (`trashed`, `uninstalled` or `kept`), `aborted` (why nothing or not everything
  moved), `needsFinder` (the app needs an admin password), `runId` (the quarantine run holding the
  data), `parts` (per item: moved or skipped with the reason, and its size).
- **Quarantine items** for app data: finding ID `<app id>:<~ path>`, title `<app>: <label>`, rule ID
  `apps/remove-app` version 1, list `review`. The manifest format is owned by
  [guarded removal](../20261127-160314-guarded-removal/spec.md).
- **Action log**: a `request` line (`reason: "remove app"`, the data count) before the app moves,
  then `trash` or `command` (`brew uninstall --cask <token>`) with the app's size, or `error`.
