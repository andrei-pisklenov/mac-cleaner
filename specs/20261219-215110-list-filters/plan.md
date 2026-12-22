# Implementation Plan: Filter the lists by age and size

**Branch**: none (a work branch) | **Date**: 2026-12-19 | **Spec**: [spec.md](./spec.md)

## Summary

Safe to remove and Needs review get a filter bar above their rows: "Not updated for" (Any, 1, 2,
3, 6 months, 1 year, own days) and "At least" (Any, 100 MB, 500 MB, 1 GB, 5 GB, own MB or GB).
The filter works on the rows as the list shows them (a project's folders are one row), with the
size and Updated date the row shows, the same values the order of the lists uses. It lives only in
the window: no core, IPC or settings change. The safety part: the app unticks every item a filter
hides, after each filter change and each scan, and a removal takes only ticked items that are
shown. Every count the list shows (sections, Select all, footer) counts shown rows.

## Technical Context

**Language/Version**: TypeScript (strict, ESM) on Node 24

**Primary Dependencies**: Electron, React (renderer only); no new dependency

**Storage**: none; the filter is React state for as long as the app runs (spec FR-010)

**Testing**: Vitest for the pure filter model; Playwright `_electron` e2e on a fake home for the
filter bar, the counts and the removal guard

**Target Platform**: macOS (the desktop app)

**Project Type**: desktop app (Electron + React renderer)

**Performance Goals**: filtering a list of a few thousand rows on each render stays well under a
frame; it is one pass over the rows the list already builds

**Constraints**: a removal never takes a hidden item (spec FR-006, FR-007)

**Scale/Scope**: two lists, one new model file, one hook, one component, small hunks in
`FindingList.tsx` and `App.tsx`

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | How the design meets it | Result |
|---|---|---|
| I. Scanning only reads | The filter only changes what the window shows; the scan is unchanged and nothing is written. | PASS |
| III. Protected data never offered | No new item is offered; a filter can only hide items. | PASS |
| IV. Removal guarded | Hidden items are unticked, and the removal request is built from ticked and shown items only; the confirmation dialog and the removal module's checks are unchanged. | PASS |
| V. Explain every item | The list says how many items the filter hides and offers Clear, so a filtered list is never mistaken for the whole list; unknown dates and sizes are hidden, never treated as old or big. | PASS |
| VI. Real home never a test subject | Unit tests use fixed findings and an injected `now`; the e2e runs on a fake home with set file times. | PASS |
| VII. Open, local | Nothing leaves the window; no IPC or settings change. | PASS |

Principle II does not apply: no rule changes. Re-checked after design: no change.

## Project Structure

### Documentation (this feature)

```text
specs/20261219-215110-list-filters/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── window-ui.md
└── tasks.md
```

### Source Code (repository root)

```text
apps/desktop/src/renderer/src/
├── model/filters.ts           # ListFilter, presets, rowPasses, filterEntries, shownIds, own-value parsing (pure, tested)
├── model/filters.test.ts
├── model/findings.ts          # sizeUnknown(finding), shared by sizeLabel and the filter
├── hooks/useFilters.ts        # each list's filter while the app runs
├── components/ListFilterBar.tsx  # the two pickers, the "shows N of M" line, Clear
├── pages/FindingList.tsx      # filters the three sections, counts shown rows, empty state
├── App.tsx                    # unticks hidden items, removal takes shown items only
└── styles.css                 # filter bar
apps/desktop/e2e/list-filters.spec.ts
```

**Structure Decision**: renderer only, following the order of the lists (`useSorts`,
`model/dates.ts`): pure model with tests, a hook for the state, a component, small call-site hunks.
`Sidebar.tsx` stays untouched (a sibling changes it).

## Complexity Tracking

No violations.
