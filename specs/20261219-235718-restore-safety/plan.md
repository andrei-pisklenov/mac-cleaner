# Implementation Plan: Restore never moves aside, and results say what really happened

**Branch**: `claude/spec-restore-safety` | **Date**: 2026-12-19 | **Spec**: [spec.md](./spec.md)

## Summary

Four fixes in the removal module (`packages/core/src/removal/`) and its two callers. `restore.ts`
loses its swap-aside branch: anything at an item's original place skips the item with a `~` reason,
the `openFiles` option goes, and a whole-run restore takes only `origin: 'removal'` items.
`quarantine.ts`, `moves.ts` and `guard.ts` (`moveToTrash`) classify every item that never left its
place as `skipped` (refusals always; an error of the move itself after checking the item again), make a Trash request whose log line fails
`aborted`, and, when a swapped object cannot be put back, rewrite its record to describe the
stored object (Needs review, state moved). The Quarantine page's run tick, group tick and Select
all leave "replaced on restore" entries out. The CLI drops its "recreated in the meantime" line
and keeps `replaced: []` in its JSON. SECURITY.md, `docs/cli.md`, `docs/architecture.md`, the
`clean-my-mac` skill and the guarded removal and command-line specs follow.

## Technical Context

**Language/Version**: TypeScript 6.0 (`strict`, ESM) on Node 24 (Electron 45)

**Primary Dependencies**: none new; Node `fs/promises` in core

**Storage**: the per-run `manifest.json` (unchanged format, version 1) and `actions.jsonl`; see
[data-model.md](./data-model.md)

**Testing**: Vitest on fake homes (`packages/core/src/removal/restore.test.ts`,
`quarantine.test.ts`, `guard.test.ts`, `apps.test.ts`; `apps/cli/src/core-removal.test.ts`;
`apps/desktop/src/renderer/src/model/quarantine.test.ts`), `yarn smoke`, Playwright `yarn e2e`
(`apps/desktop/e2e/quarantine.spec.ts`)

**Target Platform**: macOS, APFS home volume

**Project Type**: desktop app (Electron) with a shared core library and a CLI

**Performance Goals**: none new; restore does one `lstat` per item at its original place instead
of an open-files listing, so it gets faster

**Constraints**: no file-changing call outside the removal module; a manifest stays untrusted
input; the CLI's JSON schemas keep version 1 (fields stay, `replaced` is always empty)

**Scale/Scope**: about six source files in core, one in the CLI, one service and two renderer
files in the app, five test files, one e2e spec, four docs and two older specs

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | How this change meets it | Result |
|---|---|---|
| I. Scanning only reads | Untouched; removal and restore stay separate from the scan | PASS |
| II. Safe is an allowlist | Untouched; no rule changes. The FR-012 record is Needs review, so it never joins the automatic purge | PASS |
| III. Protected data is never offered | Restore can no longer move anything that was not in the quarantine into it, so a written run cannot pull a protected folder into the unprotected quarantine | PASS |
| IV. Removal is guarded and reversible | All changes stay in `packages/core/src/removal/`; a failed or uncertain check skips the item and says why; the object moved by mistake stays restorable; every step is logged (one `skip` or one `error` line per item) | PASS |
| V. Explain every item | Skipped and failed now mean what they say; the skip reason names the place with `~` and what to do | PASS |
| VI. Real home never a test subject | Every new test runs on fake homes; the legacy run with a replaced entry is written by the test into its fake home | PASS |
| VII. Open, local | The window's restore API and the main process's validation are unchanged; no new IPC | PASS |
| Workflow | Behaviour changes with its specs and docs in the same pull request: this spec, pointers in guarded removal and command line, SECURITY.md, `docs/cli.md`, `docs/architecture.md`, `clean-my-mac`; `yarn check`, `yarn smoke`, `yarn e2e` | PASS |

Result: pass before research; re-checked after the design below: pass.

## Project Structure

### Documentation (this feature)

```text
specs/20261219-235718-restore-safety/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── restore-and-outcomes.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/core/src/removal/
├── restore.ts          # no swap-aside; skip when anything stands at the place; whole run = origin removal only; no openFiles option; RestoreResult without replaced; (final review) parents made one level at a time and taken back, refusals logged as skip
├── restore.test.ts     # something at the place (folder, file, dangling link), written run naming an existing folder, restore twice, legacy replaced entry by itself
├── moves.ts            # moveEntry throws its refusals as a distinct refusal error
├── quarantine.ts       # refusals skipped; stillInPlace check after a rename error; skipped vs failed; put-back failure rewrites the record (FR-012); no error line for skipped items
├── quarantine.test.ts  # put back ok = skipped; put back fails = failed + Needs review record, restorable, not purged
├── guard.ts            # moveToTrash returns { items, aborted? }; log failure aborts; Trash error re-check; removePaths passes aborted on
├── guard.test.ts       # other disk / changed before move = skipped; Trash log failure aborted; Trash throws in place = skipped, gone = failed
├── apps.test.ts        # a data folder refused before its move is skipped and logged once
├── apps.ts             # (final review) the app bundle after its move: same bundle in place keeps the app, only nothing at its place (ENOENT) counts as gone
├── purge.ts            # (final review) an item back at its place with its stored entry gone is recorded as restored
└── index.ts            # exports unchanged apart from the RestoreResult shape
apps/cli/src/
├── core-removal.ts             # restore: no openFiles, replaced: []
├── commands/quarantine.ts      # drop the "recreated in the meantime" line
├── core-removal.test.ts        # restore <run-id> twice; skipped item without "failed:" prefix
apps/desktop/src/main/
├── removalService.ts           # restoreChecked: no openFiles
apps/desktop/src/renderer/src/
├── model/quarantine.ts         # bulkKeys: choices a run tick, group tick or Select all may tick (no replaced entries)
├── model/quarantine.test.ts
├── pages/QuarantinePage.tsx    # run tick, group tick and Select all use bulkKeys
apps/desktop/e2e/
├── fixtureHome.ts              # helper to write a legacy run with a replaced entry into the fake home
├── quarantine.spec.ts          # Select all leaves the replaced entry unticked; its own tick restores it or skips it with the reason
SECURITY.md                                      # manifest checked like any other input
docs/cli.md                                      # restore: whole run, skipped reason, replaced always []
docs/architecture.md                             # Features row; remove the put-back follow-up bullet
.claude/skills/clean-my-mac/SKILL.md             # restore skips an item whose place is taken
specs/20261127-160314-guarded-removal/           # spec.md pointers (done with this spec); plan.md, data-model.md, research.md, quickstart.md notes
specs/20261127-160114-command-line/spec.md       # User Story scenario 2 and FR-017 point here
```

**Structure Decision**: every file change stays in the removal module (Principle IV); the app and
the CLI only stop passing `openFiles` and stop printing replaced items; the window change is a
pure model function with unit tests plus one e2e test.

## Notes for implementation

- Logging: `removeFindings` (guard.ts) and `removeApp` (apps.ts) already write one `skip` line
  per skipped outcome. `quarantineEntries` and `moveToTrash` write an `error` line only for
  `failed` outcomes, so a reclassified item is logged once.
- `quarantineEntries` keeps writing manifest state `failed` with the reason for an item that
  never moved (shown as "Not moved"); only the result status changes.
- `readManifest` already promotes `pending`/`failed` to `moved` when the stored entry matches the
  record; the FR-012 record is written as `moved` with the stored object's identity, so it reads
  back as moved, and a later read that finds the stored entry gone handles it like any vanished
  entry.
- The renderer's result screen (`model/removalResult.ts`, `dialogs/RemovalDialog.tsx`) and
  `RemoveAppDialog.tsx` already show "Skipped: <reason>" and the failed note by status; no change
  there beyond what the statuses now say.

## Complexity Tracking

No violations.
