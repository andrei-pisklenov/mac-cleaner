# Implementation Plan: Collapsible cleanup runs on the Quarantine page

**Branch**: none (a work branch, merged) | **Date**: 2026-12-19 | **Spec**: [spec.md](./spec.md)

## Summary

Each run card on the Quarantine page gets a disclosure button in its head: the date, item count
and held line become a button with a chevron, `aria-expanded` and `aria-controls`. The run's
items (and its project groups) render only while the run is open. The run's tick box stays in
the head, next to the button, outside it. Which runs are open is page state (a set of run IDs),
so it resets when the page unmounts and is pruned to the runs that still exist after a reload.
Ticks are unchanged: they already live in page state keyed by run and item, independent of what
is rendered.

Amendment 2026-12-19: a closed run's title adds " · N selected", N being the page's `rowCount`
(model/quarantine.ts) of the run's ticked choices, the count the footer uses; derived on render,
no new state.

## Technical Context

**Language/Version**: TypeScript (strict, ESM), React in the Electron renderer

**Primary Dependencies**: none new

**Storage**: none (the open state lives in the page's React state only)

**Testing**: `yarn smoke` (its Quarantine script opens the runs it
ticks in); Playwright `yarn e2e` (`apps/desktop/e2e/quarantine.spec.ts`)

**Target Platform**: macOS, the desktop app's window

**Project Type**: desktop app (renderer only)

**Performance Goals**: closed runs render no item rows, so a large quarantine renders faster

**Constraints**: keyboard and screen reader access (a real `button`, `aria-expanded`)

**Scale/Scope**: one page component (`pages/QuarantinePage.tsx`), its CSS, one icon,
the smoke script and one e2e spec

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **I. Scanning only reads**: untouched; no scanner change.
- **II. Safe is an allowlist**: untouched; no rule change.
- **III. Protected data**: untouched.
- **IV. Removal is guarded**: Restore and Delete for good keep their dialogs and the typed
  `delete`; the change decides only which rows render. Ticked items of closed runs are listed in
  the delete dialog, so the user still sees everything that will be deleted before confirming.
- **V. Explain every item**: the closed row keeps the held size and the deletion date or "waits
  for you"; the review warning stays visible when closed (FR-003); every item's details are one
  click away.
- **VI. Real home never a test subject**: smoke and e2e run on fake homes as before.
- **VII. Open, local**: no new dependency, no remote content; renderer only, no new IPC.
- **Workflow**: renderer change → `yarn check`, `yarn smoke`, `yarn e2e` with a test in
  `apps/desktop/e2e/`; the guarded removal spec's Quarantine story gains a pointer to this spec.

Result: pass, before and after the design.

## Project Structure

### Documentation (this feature)

```text
specs/20261219-181553-quarantine-collapsible-runs/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── quarantine-run-row.md
└── tasks.md
```

### Source Code (repository root)

```text
apps/desktop/
├── src/renderer/src/
│   ├── pages/QuarantinePage.tsx  # open runs state, run head button, items only when open, "N selected" when closed
│   ├── model/quarantine.test.ts  # choicesOf and rowCount (a project's folders are one item)
│   ├── components/icons.tsx      # a `chevron` icon
│   └── styles.css                # the run head button and the chevron turn
├── src/main/smoke/
│   ├── pageChecks.ts             # the Quarantine script opens runs before it ticks items
│   └── run.ts                    # checks the runs start closed, open and stay open after the purge
└── e2e/quarantine.spec.ts        # collapsed by default, tick a closed run, open state after restore
specs/20261127-160314-guarded-removal/spec.md   # User Story 4 points to this spec
docs/architecture.md                            # the Features table lists this spec
```

**Structure Decision**: renderer only. The change stays small and local to the run card in
`pages/QuarantinePage.tsx`.

## Complexity Tracking

No violations.
