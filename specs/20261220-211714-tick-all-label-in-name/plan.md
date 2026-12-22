# Implementation Plan: Select-all boxes are named by the words they show

**Branch**: `claude/cleanup-ui` | **Date**: 2026-12-20 | **Spec**: [spec.md](./spec.md)

## Summary

`MasterCheckbox` names its box `Select <label>`. It gains an optional `name` prop, the box's whole
accessible name, for a box that sits next to visible words (WCAG 2.5.3). The Needs review
confirmation passes it for its two tick-all boxes: the tick-all box is named by the same string it
shows, "Tick all <n>: I have read every warning", and each group box by its visible "All <n>
under this warning" followed by ": <short warning>", as today's name already ends. Every other
`MasterCheckbox` keeps `label` and its name. The calm-removal-dialogs UI contract and research
name the boxes as the spec says; the e2e locators follow.

Update (User Story 3): the same `name` prop for the three other select-all boxes with visible
words: Remove app's data folders box (`All data folders · <n>`), the Quarantine page's box and
the lists' box (`Select all · <n item(s)>`). Each visible string is built once and passed to both
the text and `name`. On the Quarantine page and in FindingList (other fixers' files) only the box's
name changes: one variable and one prop.

## Technical Context

**Language/Version**: TypeScript (strict, ESM) on Node 24

**Primary Dependencies**: Electron, React (renderer only); no new dependency

**Storage**: none

**Testing**: Playwright `_electron` e2e on fake homes: `review-dialog.spec.ts` finds both boxes by
their new names and ticks them (SC-001, SC-002); `custom-rules.spec.ts` checks the tick-all box is
absent for one row; `app-removal.spec.ts` and `quarantine.spec.ts` find the Remove app and
Quarantine boxes by their visible text; a list test finds the lists' box by its visible text. The
existing suite proves nothing else changed (FR-003, FR-007).

**Target Platform**: macOS (the desktop app)

**Project Type**: desktop app (Electron + React renderer)

**Performance Goals**: none

**Constraints**: the visible text and the name come from one string per box, so they cannot drift
apart; group boxes keep distinct names (calm-removal-dialogs FR-005)

**Scale/Scope**: one prop in `MasterCheckbox.tsx`, one hunk each in `RemovalDialog.tsx`,
`WarningGroups.tsx`, `RemoveAppDialog.tsx`, `QuarantinePage.tsx` and `FindingList.tsx`, about
eight e2e locators, the amended contract

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | How the design meets it | Result |
|---|---|---|
| I. Scanning only reads | Renderer only; the scan is unchanged. | PASS |
| III. Protected data never offered | Nothing new is offered. | PASS |
| IV. Removal guarded | Only accessible names change; the boxes tick what they ticked, each item still needs its acknowledgement, core is unchanged. | PASS |
| V. Explain every item | The dialog shows the same text; assistive technology now reads the same words. | PASS |
| VI. Real home never a test subject | e2e runs on fake homes. | PASS |
| VII. Open, local | Renderer only; no IPC, settings or dependency change. | PASS |

Principle II does not apply: no rule changes. Re-checked after design: no change.

## Project Structure

### Documentation (this feature)

```text
specs/20261220-211714-tick-all-label-in-name/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── review-confirmation.md
└── tasks.md
```

### Source Code (repository root)

```text
apps/desktop/src/renderer/src/
├── components/MasterCheckbox.tsx  # optional `name`: the box's whole accessible name
├── dialogs/RemovalDialog.tsx      # tick-all box: name = its visible text
├── dialogs/WarningGroups.tsx      # group box: name = visible text + ": <short warning>"
├── dialogs/RemoveAppDialog.tsx    # "All data folders · <n>": name = its visible text
├── pages/QuarantinePage.tsx       # "Select all · <n item(s)>": name = its visible text
└── pages/FindingList.tsx          # the lists' "Select all · <n item(s)>": name = its visible text
apps/desktop/e2e/review-dialog.spec.ts
apps/desktop/e2e/custom-rules.spec.ts
apps/desktop/e2e/app-removal.spec.ts
apps/desktop/e2e/quarantine.spec.ts
apps/desktop/e2e/list-sections.spec.ts
specs/20261219-221756-calm-removal-dialogs/contracts/review-confirmation.md
specs/20261219-221756-calm-removal-dialogs/research.md
```

**Structure Decision**: renderer only. The calm-removal-dialogs spec's FR-005 carries a pointer to
this spec; its contract and research section 4 are updated to the new names. Guarded removal's
User Story 7 and FR-004 and collapsible cleanup runs' Select all carry pointers too.

## Complexity Tracking

No violations.
