# Implementation Plan: Calmer removal confirmation dialogs

**Branch**: none (a work branch, merged) | **Date**: 2026-12-19 | **Spec**: [spec.md](./spec.md)

## Summary

Step 1 of the Needs review confirmation (`dialogs/RemovalDialog.tsx`) is rebuilt from one card per
item into warning groups: a pure model function (`model/warningGroups.ts`) groups the dialog's
entries by their main warning and splits each entry's other warnings into a short line (the text
without parenthesised parts) and its full text. Each group is one card: the main warning in full,
a group tick (`MasterCheckbox`) when it holds two or more items, and one line per item: its tick,
and beside it a `<details>` whose `<summary>` holds the name, size and a chevron; the opened part holds the path,
a project's folders and the full text of shortened warnings. The item's own short warnings sit
under the summary, outside the `<details>` body, so they show while it is closed. Ticks keep their
state keyed by finding ID; a group or item tick is `setAll` over its member IDs, so the request is
unchanged. The Trash warning and the step 2 note get shorter copy with the same facts. In
`dialogs/RemoveAppDialog.tsx` the app line gets a short detail, data folder paths truncate on one
line, the two "stays where it is" lists become one `<details>` line, and the warning is shorter.

## Technical Context

**Language/Version**: TypeScript (strict, ESM), React in the Electron renderer

**Primary Dependencies**: none new

**Storage**: none (open rows and ticks live in the dialog's React state)

**Testing**: Vitest for `model/warningGroups.ts`; Playwright `yarn e2e` (`review-dialog`,
`review-trash`, `review-refresh`, `quarantine`, `custom-rules`, `app-removal` specs); `yarn smoke`
(calls the removal API directly, so it covers that the request contract is unchanged)

**Target Platform**: macOS, the desktop app's window, light and dark

**Project Type**: desktop app (renderer only)

**Performance Goals**: none beyond today (a dialog of tens of items)

**Constraints**: keyboard and screen reader access: native `<details>`/`<summary>` (already a
focus stop in `Modal.tsx`), a distinct accessible name per tick; no warning only in a tooltip

**Scale/Scope**: two dialog components, one new model file with tests, CSS, five e2e specs

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **I. Scanning only reads**: untouched; no scanner change.
- **II. Safe is an allowlist**: untouched; no rule change, warning texts unchanged.
- **III. Protected data**: untouched.
- **IV. Removal is guarded**: the two steps, the typed `delete` and the per-finding
  acknowledgement stay; the main process checks them as before. A tick still covers only warnings
  shown above or under it, never hidden ones (spec FR-003), so the acknowledgement keeps its
  meaning.
- **V. Explain every item**: every warning stays readable before its tick; the path, a project's
  folders and full lists are one click away.
- **VI. Real home never a test subject**: e2e and smoke on fake homes as before.
- **VII. Open, local**: no new dependency, no new IPC.
- **Workflow**: renderer change → `yarn check`, `yarn smoke`, `yarn e2e` with tests in
  `apps/desktop/e2e/`; the guarded removal spec's User Stories 3 and 7 point to this spec;
  `docs/architecture.md` lists it.

Result: pass, before and after the design.

## Project Structure

### Documentation (this feature)

```text
specs/20261219-221756-calm-removal-dialogs/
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
apps/desktop/
├── src/renderer/src/
│   ├── model/warningGroups.ts       # groups entries by main warning; short and full warning lines
│   ├── model/warningGroups.test.ts
│   ├── dialogs/RemovalDialog.tsx    # step 1 as warning groups with <details> rows; shorter notes
│   ├── dialogs/RemoveAppDialog.tsx  # compact app line, one "stays where it is" line, shorter warning
│   └── styles.css                   # warning group card, item row, chevron, truncation
└── e2e/
    ├── review-dialog.spec.ts        # groups, group tick, details closed, extra warning visible
    ├── review-trash.spec.ts         # new tick names, both Trash facts on both steps
    ├── review-refresh.spec.ts       # new tick name for a project row
    ├── quarantine.spec.ts           # new tick name for a project row
    ├── custom-rules.spec.ts         # new tick name
    └── app-removal.spec.ts          # stays line opens to the shared folder
specs/20261127-160314-guarded-removal/spec.md   # User Stories 3 and 7 point to this spec
docs/architecture.md                            # the Features table lists this spec
```

**Structure Decision**: renderer only; the grouping is a pure function with unit tests, like the
other `model/` helpers the dialogs use.

## Complexity Tracking

No violations.
