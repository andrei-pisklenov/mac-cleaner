# Implementation Plan: Collapsible sections in the findings lists

**Branch**: `claude/review-sections-collapse` | **Date**: 2026-12-19 | **Spec**: [spec.md](./spec.md)

## Summary

Each section header of Safe to remove, Needs review and System becomes a disclosure button
(chevron, `aria-expanded`, `aria-controls`), the same pattern as the Quarantine run toggle. A closed
section renders no rows. Which sections are closed is App state per list (`useFolds`, next to
`useSorts` and `useFilters`), so it survives page changes and scans and resets on restart. Ticks
are not touched: they already live in App state by finding ID, and Select all, the footer and
`onRemove` already work on every filtered row regardless of what renders. The header text moves
into a pure model function that adds the item count to every header and " · N selected" to a
closed header with ticked rows. Large folders' jump opens the target's section; the details fall
back to the first row of an open section.

## Technical Context

**Language/Version**: TypeScript (strict, ESM) on Node 24

**Primary Dependencies**: Electron, React (renderer only); no new dependency

**Storage**: none; the fold is React state for as long as the app runs (spec FR-004)

**Testing**: Vitest for the pure header and section model; Playwright `_electron` e2e on a fake
home for the fold, the counts, the scan and page-change memory and the removal confirmation;
`yarn smoke` page checks for the header button

**Target Platform**: macOS (the desktop app)

**Project Type**: desktop app (Electron + React renderer)

**Performance Goals**: a closed section renders no rows, so long lists render faster

**Constraints**: a removal never takes an item its confirmation does not list (spec FR-005,
FR-007); keyboard and screen reader access (a real `button`, `aria-expanded`)

**Scale/Scope**: one new model file, one hook, hunks in `FindingList.tsx`, `App.tsx` and
`styles.css`, one e2e spec, a smoke check

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | How the design meets it | Result |
|---|---|---|
| I. Scanning only reads | The fold only changes which rows the window renders; the scan is unchanged. | PASS |
| III. Protected data never offered | No new item is offered. | PASS |
| IV. Removal guarded | The removal request is built as before (ticked, passing the filter, selectable); the confirmation lists every entry it takes, so items of a closed section are listed before anything moves; the closed header counts them. Core and its checks are unchanged. | PASS |
| V. Explain every item | Every header gains its item count, a closed header its ticked count, so a closed section never hides how much it holds or what is ticked; every row's details are one click away. | PASS |
| VI. Real home never a test subject | Unit tests use fixed findings; e2e and smoke run on fake homes. | PASS |
| VII. Open, local | Renderer only; no IPC, settings or dependency change. | PASS |

Principle II does not apply: no rule changes. Re-checked after design: no change.

## Project Structure

### Documentation (this feature)

```text
specs/20261219-222529-list-collapsible-sections/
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
├── model/sections.ts          # SectionKey, sectionOf, sectionHeader, selectedRows (pure, tested)
├── model/sections.test.ts
├── hooks/useFolds.ts          # each list's closed sections while the app runs
├── pages/FindingList.tsx      # header buttons, rows only for open sections, details fallback
├── App.tsx                    # useFolds; Large folders' jump opens the target's section
└── styles.css                 # .section-toggle (reuses the run-toggle chevron look)
apps/desktop/src/main/smoke/pageChecks.ts   # LIST_UI_CHECKS folds Safe's Ready section
apps/desktop/e2e/list-sections.spec.ts
```

**Structure Decision**: renderer only, following the sort and filter pattern: pure model with tests,
a hook for the state, small call-site hunks. The findings-report spec's FR-004 and the list-filters
spec's FR-007 gain a pointer to this spec.

## Complexity Tracking

No violations.
