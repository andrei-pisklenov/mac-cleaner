# Implementation Plan: Exclusions ("Never suggest this")

**Branch**: none (built before Spec Kit; together with Large folders) |
**Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Note**: Written after the feature was built. It records the design as the code has it; the
decisions and their dates are in [research.md](./research.md).

## Summary

An exclusion is a small record (kind, ID, what the user saw, rule, date) kept in the `exclusions`
array of the app's `settings.json`. Core's `applyExclusions` leaves out every finding that matches
one by finding ID, group ID or rule ID, and changes nothing else. The app's `ScanService` keeps the
raw latest scan and applies the exclusions on every read (`latestReport`, `reportView`), so the
lists, Large folders, reveal, copy command and removal all see the filtered scan. The window adds
and removes exclusions by kind and ID; the main process builds the record from the latest scan or
the rules. The CLI reads the same file (`readExclusions`), filters `scan`, `plan` and `remove`, and
lists them; it never writes the file.

## Technical Context

**Language/Version**: TypeScript 6.0 (`strict`, ESM), Node 24, Electron 45

**Primary Dependencies**: none beyond the workspace

**Storage**: `~/Library/Application Support/Mac Cleaner/settings.json` (Electron's userData for the
product name; deny-listed), key `exclusions`; see [data-model.md](./data-model.md)

**Testing**: Vitest (core and CLI on fake homes), `yarn smoke` (fixture home), `yarn e2e`
(`apps/desktop/e2e/exclusions.spec.ts`)

**Target Platform**: macOS; the desktop app writes, the CLI reads

**Project Type**: desktop app and CLI with a shared core library

**Performance Goals**: one map lookup per finding per read; at most 2,000 exclusions

**Constraints**: only ever narrow; nothing from the window is stored except kind and ID; the CLI
never writes the file

**Scale/Scope**: a handful to a few hundred exclusions per user

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | How the built design meets it | Result |
|---|---|---|
| I. Scanning only reads | Rules and the scan are unchanged; the only write is the app's own `settings.json` in its data folder, when the user hides or un-hides something | PASS |
| II. Safe is an allowlist | Users can only narrow: no user-written or downloaded rules. An exclusion never adds an item or moves one to another list | PASS |
| III. Protected data is never offered | The settings file lies in `Library/Application Support/Mac Cleaner`, a denied tree; exclusions can only take items away | PASS |
| IV. Removal is guarded | Removal reads the filtered scan: a hidden item is "Not in the latest scan", skipped and logged as `skip`. The removal module is unchanged. The CLI re-reads exclusions at `remove`, skips items hidden since the plan, and refuses `plan` and `remove` when they cannot be read | PASS |
| V. Explain every item | Each list says how many items and bytes are hidden, with a link to Settings; the notice and Settings say what hiding does ("the files stay where they are") | PASS |
| VI. Real home is never a test subject | Core and CLI tests use fake homes; the smoke test sets and undoes exclusions on its fixture home only, and a smoke run on the real home cannot write them (`SettingsStore` is read only there) | PASS |
| VII. Open, local | The window sends `{ kind, id }` only, validated in `exclusionTarget`; the record comes from `describeExclusion`; views carry `~` paths (the smoke test checks that no absolute path leaks) | PASS |

## Interfaces

- **Preload API** (`apps/desktop/src/shared/api.ts`): `exclusions()`, `addExclusion(target)`,
  `removeExclusion(target)` with `ExclusionTargetView { kind, id }`; the two changes return
  `ExclusionChangeView { exclusions, report }`, the report filtered again. `ScanReportView.hidden`
  gives `HiddenView { list, items, bytes }` per list.
- **Command line**: `exclusions list [--json]` (`mac-cleaner.exclusions` version 1), `hidden` in
  `scan --json`, `totals.hidden` in `scan --summary`. [docs/cli.md](../../docs/cli.md) section
  "Never suggest this (exclusions)" is the contract; it is not repeated here.

## Project Structure

### Documentation (this feature)

```text
specs/20261204-164216-exclusions/
├── plan.md              # This file
├── research.md          # Decisions
├── data-model.md        # The exclusion record and the settings file
├── quickstart.md        # How to validate on a fake home
├── tasks.md             # Open items only (the built work predates Spec Kit)
└── checklists/
    └── requirements.md
```

### Source Code (repository root)

```text
packages/core/src/
├── exclusions.ts                # Exclusion, sanitizeExclusions, exclusionMatcher, applyExclusions,
│                                # readExclusions, MAX_EXCLUSIONS
├── app-data.ts                  # APP_SETTINGS_FILE and the app's other data folders
└── exclusions.test.ts

apps/desktop/src/
├── main/settings.ts             # SettingsStore: exclusions kept apart from SettingsView, queued atomic writes
├── main/scanService.ts          # raw scan, latestReport / reportView filtered, describeExclusion, hiddenByList
├── main/ipc/exclusions.ts       # registerExclusionIpc, exclusionTarget (SettingsStore refuses writes when read only)
├── main/largeFoldersService.ts  # links folders to findings of the filtered scan
├── main/smoke/exclusions.ts     # smoke checks: hide, undo, refuse removal and reveal, CLI sees the file
├── shared/api.ts                # ExclusionTargetView, ExclusionView, ExclusionChangeView, HiddenView
├── preload/index.ts
└── renderer/src/
    ├── pages/FindingList.tsx    # "hidden by you" note in the header
    ├── pages/FindingInspector.tsx # NeverSuggest in the details
    ├── hooks/useExclusions.ts   # exclude / unexclude, the notice with Undo (shown by App.tsx)
    └── pages/SettingsPage.tsx   # Settings › Never suggested (ExclusionsCard)

apps/cli/src/
├── main.ts                      # readExclusions(home)
├── excluded-scan.ts             # scanExcluded, hiddenLine
├── commands/plan.ts             # plan filter
├── commands/remove.ts           # remove filter
├── commands/exclusions.ts       # exclusionsCommand
├── summary.ts                   # totals.hidden
└── exclusions.test.ts

apps/desktop/e2e/exclusions.spec.ts
```

**Structure Decision**: matching and reading live in `packages/core` so the app and the CLI apply
exactly the same filter; writing lives only in the app's `SettingsStore`. The filter sits in front
of every consumer of the latest scan, outside the removal module, which needed no change.

## Complexity Tracking

No violations to justify. The atomic save of `settings.json` uses the one-place ESLint exception in
`apps/desktop/src/main/settings.ts` that Principle IV names; it predates this feature.
