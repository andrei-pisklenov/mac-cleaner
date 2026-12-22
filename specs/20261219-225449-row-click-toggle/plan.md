# Implementation Plan: A click on a row ticks its box

**Branch**: `claude/row-click-toggle` | **Date**: 2026-12-19 | **Spec**: [spec.md](./spec.md)

## Summary

The rows that only carry a tick box (Quarantine items, the folders of a project in Quarantine,
Remove app's data folders and its "All data folders" row) get their content wrapped in one
`<label className="pick-row">` component, `PickRow`. A click anywhere in a label activates its box
natively: no code toggles the box, no double toggle on the box, nothing on a disabled box, and
the box keeps its `aria-label` as its accessible name. `PickRow` cancels the click that ends a
drag (the pointer moved more than 4 px since the press), so selecting a path does not tick it
(FR-006). CSS moves the row's padding from the `li` to the label so the whole row is the hit area,
and shows the pointer only while the label's box is enabled. The main lists, the
warning rows, the run header and the project row are not touched (FR-007).

## Technical Context

**Language/Version**: TypeScript (strict, ESM) on Node 24

**Primary Dependencies**: Electron, React (renderer only); no new dependency

**Storage**: none

**Testing**: Playwright `_electron` e2e on fake homes (`quarantine.spec.ts`, `app-removal.spec.ts`);
the existing e2e suite proves the unchanged lists (SC-002). No renderer unit test: the behaviour is
the browser's label activation, which only a real window shows.

**Target Platform**: macOS (the desktop app)

**Project Type**: desktop app (Electron + React renderer)

**Performance Goals**: none (no new state, no new render work)

**Constraints**: keyboard and screen reader use unchanged (FR-008); a disabled box never changes
(FR-005), so a click never ticks during a running restore or delete

**Scale/Scope**: one new component, hunks in `QuarantinePage.tsx`, `RemoveAppDialog.tsx` and
`styles.css`, cases in two e2e specs

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | How the design meets it | Result |
|---|---|---|
| I. Scanning only reads | Renderer only; the scan is unchanged. | PASS |
| III. Protected data never offered | No new item is offered; rows without a box stay without one. | PASS |
| IV. Removal guarded | A row click only ticks; restore, delete for good and Remove app still go through their buttons and confirmation dialogs. A disabled box (busy, shared folders) cannot be ticked by a row click. Core is unchanged. | PASS |
| V. Explain every item | Rows show the same text; nothing is hidden. | PASS |
| VI. Real home never a test subject | e2e runs on fake homes. | PASS |
| VII. Open, local | Renderer only; no IPC, settings or dependency change. | PASS |

Principle II does not apply: no rule changes. Re-checked after design: no change.

## Project Structure

### Documentation (this feature)

```text
specs/20261219-225449-row-click-toggle/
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
├── components/PickRow.tsx       # <label class="pick-row">, cancels the click that ends a drag
├── pages/QuarantinePage.tsx     # item rows and project folder rows wrap their content in PickRow
├── dialogs/RemoveAppDialog.tsx  # data folder rows and "All data folders" wrap their content in PickRow
└── styles.css                   # .pick-row layout, padding moved from the li, pointer while enabled
apps/desktop/e2e/quarantine.spec.ts
apps/desktop/e2e/app-removal.spec.ts
```

**Structure Decision**: renderer only; one small shared component so the three lists behave the
same. The quarantine-collapsible-runs spec's FR-004 and the guarded-removal spec's Remove app
story gain a pointer to this spec.

## Complexity Tracking

No violations.
