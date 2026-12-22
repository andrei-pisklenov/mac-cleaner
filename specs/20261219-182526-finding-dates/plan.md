# Implementation Plan: Created and updated dates, sortable lists

**Branch**: none (a work branch, merged) | **Date**: 2026-12-19 | **Spec**: [spec.md](./spec.md)

## Summary

The walker already reads the root's `lstat` and the newest `mtime` inside; it now also keeps the
root's birth time (`createdMs`). Findings, an app's data folders and Large folders nodes carry it
next to the newest change. The window gets both as ISO dates or `null`, shows them in two new
columns through one `ItemDate` component whose form (relative or absolute) is a new setting,
`dateForm`, toggled by a click on any date and saved like every other setting. The findings lists
and Large folders get sortable Size, Created and Updated headers; the order is per list, in the
window's memory. The CLI summary adds `created` and `updated` to each Safe item and prints the
Updated date. Decisions are in [research.md](./research.md).

## Technical Context

**Language/Version**: TypeScript 6.0 (`strict`, ESM), React in the renderer.

**Primary Dependencies**: Node's `fs.lstat` (`birthtimeMs`, `mtimeMs`), `Intl.DateTimeFormat`
and `Intl.RelativeTimeFormat`; no new package.

**Storage**: `settings.json` in the app's data folder gets `dateForm`; nothing else is stored.

**Testing**: Vitest for the walker, the measure pool, the scanner, the Large folders tree, the app
inventory, settings, the date formatting, the sorting and the CLI summary; the smoke test checks
the dates reach the window; one Playwright spec for the columns, the sort and the date toggle on a
fake home.

**Target Platform**: macOS (APFS reports birth times; other file systems may not).

**Project Type**: desktop app and CLI feature (core + Electron main + renderer + CLI).

**Performance Goals**: no extra file system call: `birthtimeMs` comes from the `lstat` of the root
that the walker and the Large folders walk already make.

**Constraints**: scanning stays read only; the removal guard's identity checks do not change; the
window still gets no absolute path.

**Scale/Scope**: five views (three findings lists, Large folders, an app's details) and the CLI
summary.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | How the design meets it | Result |
|---|---|---|
| I. Scanning only reads | The birth time comes from the `lstat` the walk already makes; the only write is `dateForm` in the app's own `settings.json`. | PASS |
| III. Protected data never offered | Nothing new is walked; closed and synced folders in Large folders get no dates, as they get no size. | PASS |
| IV. Removal guarded | The guard's checks (device, inode, size, file count, newest change) are unchanged; the creation time is shown only. | PASS |
| V. Explain every item | A missing or non-positive time is "Unknown", sorted last, never shown or ordered as old; the details still show both dates. | PASS |
| VI. Real home never a test subject | Unit tests set birth and change times on temporary trees with `utimes` (birth time follows an older mtime on APFS) or use fixed measurements; smoke and e2e on fake homes. | PASS |
| VII. Open, local | Dates are ISO strings; the window gets no new path; `dateForm` is validated in `sanitizeSettings`. | PASS |

Principle II does not apply: no rule changes. Re-checked after design: no change.

## Project Structure

### Documentation (this feature)

```text
specs/20261219-182526-finding-dates/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── window-api.md
│   └── cli-summary.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/core/src/
├── measure/measure.ts      # Measurement.createdMs from the root's lstat (birthTimeMs)
├── measure/protocol.ts     # createdMs in MEASUREMENT_KEYS
├── measure/tree.ts         # FolderNode.createdMs
├── scanner.ts              # Finding.created / createdMs
└── apps/inventory.ts       # AppPart.created
apps/desktop/src/
├── shared/api/scan.ts      # created on FindingView, AppPartView
├── shared/api/largeFolders.ts  # created on LargeFolderEntryView
├── shared/api/settings.ts  # dateForm in SettingsView
├── shared/settings.ts      # DEFAULT_SETTINGS.dateForm = 'relative'
├── main/settings.ts        # sanitize dateForm
├── main/scanService.ts     # map created
├── main/largeFoldersService.ts
├── main/smoke/             # pageChecks.ts, run.ts, exclusions.ts: the dates reach the window
└── renderer/src/
    ├── model/dates.ts      # relative and absolute forms, entry dates, sort comparators (pure, tested)
    ├── model/groups.ts     # entryDated: a row's size, dates and title for the sort
    ├── model/largeFolders.ts  # orderedFolders: Large folders' children in the chosen order
    ├── components/ItemDate.tsx  # the clickable date, the DateForm context, RowDates and the Size / Created / Updated header
    ├── hooks/useSorts.ts   # each list's order while the app runs
    ├── hooks/useSettings.ts  # toggleDateForm saves the latest saved settings with the other form
    ├── pages/FindingList.tsx  # columns, header
    ├── pages/FindingInspector.tsx  # Created and Updated in the details, member dates
    ├── pages/LargeFolders.tsx  # columns, header, details
    ├── pages/AppsList.tsx  # data folder dates
    ├── App.tsx             # DateForm provider
    └── styles.css
apps/cli/src/summary.ts     # created / updated per Safe item, Updated in the text
apps/desktop/e2e/finding-dates.spec.ts
```

**Structure Decision**: the existing workspaces. Each row is a `<button>`, so the clickable dates
sit next to it inside `row-wrap` (a button cannot hold a button), like the checkbox. The sort is a
comparator applied to `entriesOf`'s output and to Large folders' children in the renderer only;
core's `retotal` order and the CLI order stay largest first. Specs and docs that change with it:
the findings report, Large folders, app inventory and command line specs, `docs/cli.md` and the
spec list in `docs/architecture.md`. The rest of the structure: the renderer gets `model/dates.ts` and
`components/ItemDate.tsx` for the date and sort pieces shared by three views.

## Complexity Tracking

No violations.
