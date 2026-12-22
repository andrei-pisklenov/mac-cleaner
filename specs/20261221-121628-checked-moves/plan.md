# Implementation Plan: Moves into and out of the quarantine never follow a folder swapped for a link

**Branch**: `claude/checked-moves` | **Date**: 2026-12-21 | **Spec**: [spec.md](./spec.md)

## Summary

`moveEntry` (`packages/core/src/removal/moves.ts`) stops renaming by full path. It becomes
`moveChecked`: after its path checks it hands the move, as the names from the home folder down to
each end, to the purge's deleting process, which now also serves move requests. The new walk
(`removal/move-walk.ts`) reaches each end's folder like the delete walk (`lstat`, `chdir`,
`stat('.')` equal, same device) and moves in two steps through the deepest shared folder, using
only the current folder, `..` and a final name in each rename: the item goes to a fixed staging
name there, then, from the confirmed destination folder, from the staging name to its destination
(research.md R2, R3). It confirms the checked object after each step and puts it back otherwise.
Restore's folder creation and its clean-up move into the walk. The quarantine writer drops its own
put-back and its restorable "stranded" record (FR-008). The move to the Trash keeps Finder: a
synchronous check right before it and a stricter check after it, shared by finding removal and
Remove app (FR-009). SECURITY.md, `docs/architecture.md` and the amended specs follow.

## Technical Context

**Language/Version**: TypeScript 6.0 (`strict`, ESM) on Node 24 (Electron 45)

**Primary Dependencies**: none new; Node `fs` (sync calls) in the walk; the existing deleting
process (`fork` in core, Electron `utilityProcess` in the app)

**Storage**: unchanged formats (data-model.md)

**Testing**: Vitest on fake homes: `move-walk.test.ts` (the walk in the test process with hooks
that swap at each step, and through the forked process), `moves.test.ts`, `quarantine.test.ts`,
`restore.test.ts`, `guard.test.ts` (Trash), `apps.test.ts`; race experiments in the scratchpad;
`yarn smoke`, `yarn e2e`, `smoke:packaged`

**Target Platform**: macOS, APFS home volume

**Project Type**: desktop app (Electron) with a shared core library and a CLI

**Performance Goals**: a move stays a handful of system calls plus one message each way; one
process per removal or restore call

**Constraints**: no native modules, no binaries; synchronous calls only between a check and the
step it guards; the walk never follows a link nor leaves the home folder's volume

**Scale/Scope**: `moves.ts`, new `move-walk.ts`, `delete-protocol.ts`, `delete-serve.ts`,
`quarantine.ts`, `restore.ts`, `guard.ts`, `apps.ts` (Trash check), tests, `eslint.config.js`
(the walk joins the restricted deleting-process group), SECURITY.md, `docs/architecture.md`,
specs

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Result |
|---|---|---|
| I. Scanning only reads | No scan code changes | Pass |
| II. Safe is an allowlist | No rule changes | Pass |
| III. Protected data never offered | The fix stops protected objects from being moved through a swapped folder | Pass |
| IV. Removal guarded and reversible | All moving stays in `packages/core/src/removal/`; the guard's checks are unchanged; quarantine and restore keep their outcomes; every refusal still logged | Pass |
| V. Explain every item | Every new outcome has a reason; a stranded item's reason names its place | Pass |
| VI. Real home never a test subject | Tests and experiments on fake homes only | Pass |
| VII. Open, local, built from source | No native module, no binary; the utility process keeps its settings | Pass |
| Tech constraints | No new dependency; system commands unchanged | Pass |

Post-design re-check: unchanged, Pass. The new walk is imported only inside the removal module and
by the app's two deleting-process files (ESLint group extended).

## Project Structure

### Documentation (this feature)

```text
specs/20261221-121628-checked-moves/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/move-protocol.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/core/src/removal/
├── move-walk.ts          # new: the two-step walk (synchronous, test hooks)
├── move-walk.test.ts     # new
├── delete-serve.ts       # serves move requests too
├── delete-protocol.ts    # moveEntry on the deleter, parseMoveReply, time limit per move
├── moves.ts              # moveChecked replaces moveEntry
├── quarantine.ts         # uses moveChecked; FR-008 record; Trash check helper
├── restore.ts            # uses moveChecked; creation moves into the walk
├── guard.ts, apps.ts     # the Trash check before and after Finder
└── *.test.ts
eslint.config.js          # move-walk joins DELETE_PROCESS_PATTERN
SECURITY.md, docs/architecture.md
specs/20261127-160314-guarded-removal/spec.md, specs/20261219-235718-restore-safety/spec.md (pointers)
```

**Structure Decision**: everything stays in the existing removal module; the app's deleting
process files are unchanged.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| Two renames per move through a staging name | No rename relative to an open folder in Node; only two steps pin both ends (research R3) | One step leaves the quarantine side open: 132 of 300 items planted in the prototype |
