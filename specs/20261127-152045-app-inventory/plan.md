# Implementation Plan: App inventory (Apps and folders)

**Branch**: none (built before Spec Kit) | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Note**: Written after the feature was built. It records the design as the code has it; the
decisions and their dates are in [research.md](./research.md).

## Summary

After the cleanup rules, every scan takes an inventory of the apps in `/Applications` and
`~/Applications` (and one folder below): bundle ID and version from each app's `Info.plist`, last
use from Spotlight, origin, running state, and every folder of the app in the home folder, each with
a match kind. Only strong matches count. The window shows the list (Apps and folders) with filters
for unused apps and apps of unknown last use. Removing an app uses the removal module: a fresh
inventory of that app, the app to the Trash or `brew uninstall --cask`, then its data to quarantine
as Needs review.

## Technical Context

**Language/Version**: TypeScript 6.0 (`strict`, ESM), Node 24, Electron 45

**Primary Dependencies**: none beyond the workspace; system tools from fixed paths
(`/usr/bin/plutil`, `/usr/bin/mdls`, `/usr/bin/mdfind` through the system probe, Homebrew's `brew`)

**Storage**: none of its own; the threshold `unusedAfterDays` in the app's `settings.json`; app data
removed with an app goes into a quarantine run (manifest owned by guarded removal)

**Testing**: Vitest on fixture apps in temporary fake homes; `yarn smoke` removes a fixture app

**Target Platform**: macOS, the desktop app; the CLI lists apps but never removes them

**Project Type**: desktop app with a shared core library

**Performance Goals**: four apps inventoried at a time; each part measured with the scanner's walker

**Constraints**: read only during the scan; the window gets `~` paths and IDs only; removal never
takes a folder matched by name only or shared with another build

**Scale/Scope**: the apps of one Mac (dozens to a few hundred)

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | How the built design meets it | Result |
|---|---|---|
| I. Scanning only reads | The inventory reads `Info.plist`, Spotlight metadata, Homebrew's Caskroom links and sizes; it moves nothing. Removal is a separate request by app ID and part `~` paths, never absolute paths from the window | PASS |
| II. Safe is an allowlist | Nothing from the inventory is Safe: unused apps are inferred and only shown; app data removed with an app goes to quarantine as Needs review (`apps/remove-app`), never purged automatically | PASS |
| III. Protected data is never offered | Parts must be real (no link), inside the home folder, not denied and owned by the user. Settings go only with a whole app, and the dialog says so ("Settings, sign-ins and anything else … go with it") | PASS |
| IV. Removal is guarded | `removeApp` in the removal module: typed `delete` and ticked warning checked again, fresh inventory (same bundle ID, version, origin and Homebrew cask, not running), scanner path checks, same size and no newer change, one open-files snapshot, request logged before the app moves, data journalled in quarantine. The Trash move is the app's injected trasher | PASS |
| V. Explain every item | Each part shows its match kind (Bundle ID, Known folder, IDE data, Name only, Shared); no date is "Unknown", never "Unused"; sizes are allocated bytes | PASS |
| VI. Real home is never a test subject | Unit tests and the smoke test use fake homes with fixture Applications folders; the smoke test's Trash is a stand-in, and on a fake home the scan and removal both get an empty Caskroom list (`caskroomRoots: []`), so neither reads this Mac's `/opt/homebrew/Caskroom` or `/usr/local/Caskroom` (T001 in [tasks.md](./tasks.md)) | PASS |
| VII. Open, local | App views carry `~` paths; parts are addressed as `<app id>#<index>`; the main process validates the removal request | PASS |

## Project Structure

### Documentation (this feature)

```text
specs/20261127-152045-app-inventory/
├── plan.md              # This file
├── research.md          # Decisions and what PLAN.md planned but was not built
├── data-model.md        # App entry, parts, match kinds, the removal request
├── quickstart.md        # How to validate on a fake home
├── tasks.md             # Open items only (the built work predates Spec Kit)
└── checklists/
    └── requirements.md
```

### Source Code (repository root)

```text
packages/core/src/
├── apps/folders.ts              # findApps, defaultAppFolders
├── apps/inventory.ts            # inventoryApp, scanApps, match kinds, shared JetBrains folders
├── apps/inventory.test.ts
├── apps/homebrew.ts             # caskIndex: the cask whose Caskroom link points to each bundle
├── apps/app-id.ts               # appId, isAppId (also read by the statistics)
├── apps/usage.ts                # UNUSED_APP_DAYS, daysSince, appStatus (no Node code: `@mac-cleaner/core/app-usage`)
├── removal/apps.ts              # removeApp: removing a whole app
├── removal/apps.test.ts
└── rules/shared/jetbrains.ts          # installedJetBrainsVersions, shared with the JetBrains rules

apps/desktop/src/
├── main/scanService.ts          # runs scanApps after the rules (with removal's caskroomRoots); toAppView; pathOf for parts
├── main/removalService.ts       # removeApp request check, Mac Cleaner's own bundle ID protected
├── main/settings.ts             # unusedAfterDays (30–730, default 180)
├── shared/api.ts                # AppView, AppPartView, removeApp
├── shared/settings.ts           # DEFAULT_SETTINGS
└── renderer/src/
    ├── pages/AppsList.tsx       # the list, filters, slider, details
    ├── model/apps.ts            # appRemovalBlock; appStatus re-exported from core's app-usage
    ├── dialogs/RemoveAppDialog.tsx # two-step confirmation, result, Restore its data
    ├── pages/Overview.tsx       # Unused apps card
    ├── components/Sidebar.tsx   # unused count on Apps and folders
    └── pages/SettingsPage.tsx   # Settings › Unused apps slider

apps/cli/src/
├── commands/scan.ts             # printApps in `scan`
├── findings.ts                  # unusedApps: core's appStatus with UNUSED_APP_DAYS (180 days)
└── summary.ts                   # totals.unusedApps
```

**Structure Decision**: the inventory and app removal live in `packages/core` so the app and the CLI
share them; only the app removes apps. `packages/core/src/apps/installed.ts` (installed bundle IDs
for the leftovers rule) reuses `findApps` but belongs to the
[read-only scanner](../20261127-111504-read-only-scanner/spec.md) rules.

## Complexity Tracking

No justified exception. The move of the app bundle to the Trash uses the ESLint exception for
`apps/desktop/src/main/trash.ts`, which [guarded removal](../20261127-160314-guarded-removal/plan.md)
owns.
