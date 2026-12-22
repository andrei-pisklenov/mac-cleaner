# Implementation Plan: Guarded removal

**Branch**: none (built before Spec Kit) | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Note**: written after the fact. Milestone 2: slices A (core module), B (the app) and C (Trash,
tool commands, removing apps) are recorded as built on 2026-11-27; later changes are
dated in [research.md](./research.md). Besides the fake-home tests, removal has run on a real home
through the app (Safe and Needs review items; checked 2026-12-04 in the app's own statistics).

## Summary

One core module (`packages/core/src/removal/`) is the only code that moves or deletes the user's
files. It takes finding IDs of the latest scan, runs each rule again, repeats the scanner's path
checks, compares identity, size, file count and newest change with the scan, takes one open-files
snapshot, and then renames each item into a journaled quarantine run on the same disk, moves it to
the Trash through an injected trasher, or runs the rule's own tool command. Purge deletes only
manifest entries inside the quarantine root; restore swaps aside whatever stands at the original
place (changes with [restore-safety](../20261219-235718-restore-safety/spec.md): restore leaves it there and skips the item). The Electron main process validates every window request again and queues all removal
work; the React window offers per-list buttons, confirmation dialogs, a result with Undo, the
Quarantine page, History and the retention setting.

## Technical Context

**Language/Version**: TypeScript 6.0 (`strict`, ESM) on Node 24 (Electron 45 bundles Node 24.22)

**Primary Dependencies**: Node `fs/promises` only in core; Electron `shell.trashItem` for the
Trash; system tools from fixed paths: `lsof` (open files), `docker`, `uv`, `pnpm`, `brew`

**Storage**: per-run `manifest.json` in the quarantine folder; append-only `actions.jsonl`;
`settings.json` in the app's data folder (see [data-model.md](./data-model.md))

**Testing**: Vitest on fake homes (`packages/core/src/removal/*.test.ts`, `removalService.test.ts`,
`settings.test.ts`, the CLI's `core-removal.test.ts`), `yarn smoke`, Playwright `yarn e2e`

**Target Platform**: macOS, APFS home volume

**Project Type**: desktop app (Electron) with a shared core library and a CLI

**Performance Goals**: a quarantine move is one rename, independent of size; one open-files
listing per run; the project rules' re-check reuses the last walk folder by folder

**Constraints**: never copy across disks; nothing moves when the journal, the log or the
open-files listing cannot be produced; tool commands time out after 20 minutes (brew uninstall
after 10); no shell, no PATH

**Scale/Scope**: up to 500 findings per request, 20,000 items per purge request

## Constitution Check

*GATE: checked against constitution 1.0.0 after the fact.*

| Principle | How the built design meets it | Result |
|---|---|---|
| I. Scanning only reads | Removal is a separate module acting only on IDs of the latest scan; the window never sends paths | PASS |
| III. Protected data is never offered | Re-check repeats the deny-list and path checks; manifests and restore targets are re-validated as untrusted; the quarantine and log are deny-listed | PASS |
| IV. Removal is guarded and reversible | ESLint confines file-changing calls to the module (exceptions below); every re-check of the principle runs per item; main actions are the Trash or quarantine; delete for good needs the tick (Safe) or Quarantine's typed confirmation; every step is logged | PASS |
| V. Explain every item | Buttons name exactly what they do; every skip carries a reason in the result and in History | PASS |
| VI. Real home is never a test subject | Tests, smoke and e2e run on fake homes; a fixture home counts only inside the temporary folder and outside the real home folder (`checkFixtureHome`; TMPDIR comes from the same environment); the e2e mode quits without a fixture home, and the packaged app quits in smoke mode without one, so environment variables cannot turn it into a hidden scan of the real home; a smoke run from source on the real home (screenshots) is read only: `RemovalService` and `SettingsStore` refuse every removal, restore, purge and settings change before core is reached; the smoke Trash is a folder in the fake home and Homebrew is disabled there; on a fixture home, Electron's `userData` and `sessionData` (Chromium's caches and storage) are set before the app is ready to the fixture's `Library/Application Support/Mac Cleaner` (`electronDataFolder` in `runMode.ts`), so a test run writes nothing into the real home's Application Support | PASS |
| VII. Open, local | The window talks through the typed preload API; the main process validates every message and trusts only IDs | PASS |

Principle II (the allowlist) is the scanner's; removal never widens a list (it reads list and
action from the rule, not from the report).

## Project Structure

### Documentation (this feature)

```text
specs/20261127-160314-guarded-removal/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/window-api.md
└── checklists/requirements.md
```

### Source Code (repository root)

```text
packages/core/src/removal/
├── guard.ts          # removeFindings: request checks, re-checks, open files, Trash
├── quarantine.ts     # quarantineEntries (journaled run, renames, permanent purge), result types (isInUse is in paths.ts)
├── commands.ts       # tool commands: re-check, run, measure what they freed
├── find-again.ts     # runs each rule once per request for the re-checks
├── journal.ts        # quarantine paths, manifest read/write
├── lock.ts           # withRunLock: one purge or restore of a run at a time, across processes
├── log.ts            # the action log: logEvent, setLogSource, volumeFree
├── moves.ts          # moveEntry (one rename) and purgeEntry (inside the quarantine only)
├── purge.ts          # purgeItems, purgeExpired, repairVanished, purgeExpiredRuns (the automatic purge of the app and the CLI)
├── restore.ts        # restoreItems (no swap-aside since restore-safety)
├── apps.ts           # removeApp (the Caskroom check is caskIndex in apps/homebrew.ts)
├── index.ts
├── test-fixture.ts   # the tests' shared fake home
└── *.test.ts         # one per module: guard, commands, restore, purge, journal, apps, lock, log, moves, quarantine
packages/core/src/candidate-path.ts # checkCandidatePath, resolveRoots, reused by the re-check
packages/core/src/system/probe.ts # openFiles (lsof), runTool
apps/desktop/src/main/
├── removalService.ts             # validation, queue, fresh context, Review items split, history
├── trash.ts                      # finderTrash, fixtureTrash (smoke), refusingTrash
├── settings.ts                   # retention, atomic settings.json
├── ipc/removal.ts                # IPC for remove, restore, purge
├── window.ts                     # hold while removing
└── index.ts                      # startup purge of expired items
apps/desktop/src/shared/api.ts, settings.ts   # window contract, RETENTION_CHOICES
apps/desktop/src/renderer/src/
├── pages/FindingList.tsx         # per-list buttons
├── pages/FindingInspector.tsx    # "Removed by its own tool"
├── dialogs/RemovalDialog.tsx     # review, acknowledge, type, progress, result with Undo
├── dialogs/RemoveAppDialog.tsx   # the app flow (see app-inventory)
├── dialogs/PurgeDialog.tsx       # delete for good from Quarantine
├── dialogs/TypeToConfirm.tsx     # the typed word, CONFIRM_WORD
├── pages/QuarantinePage.tsx, HistoryPage.tsx, SettingsPage.tsx
├── components/MasterCheckbox.tsx # select-all checkbox
└── components/ProgressBar.tsx    # progress bar
apps/desktop/e2e/                 # safe-removal, review-dialog, review-trash, tool-command, app-removal, quarantine, history, settings, guard
eslint.config.js                  # FILE_CHANGING list, trashItem ban, removal module exception
```

**Structure Decision**: removal logic lives in `packages/core` so the app and the CLI share it;
the Trash is injected from the app because only Electron can reach Finder, which also makes the
CLI unable to use it.

## Notes on the built behaviour

- Six places disable the lint ban, each with a comment (Complexity Tracking below).
- No window text says that the open-files check is a snapshot; the Needs review confirmation says
  that anything in use is skipped (`dialogs/RemovalDialog.tsx`). The spec keeps the snapshot as an
  assumption.
- Restore checks the target path itself (absolute, inside the home folder, not denied) and that no
  existing folder on the way to it is a link (`restore.ts`, `targetProblem`).
- After a move to the Trash, the item counts as moved when its path is gone or holds an object
  with another inode (`guard.ts`, `moveToTrash`).
- The `command` line written for an app's `brew uninstall` carries no free space before and after
  (`apps.ts`, `removeApp`); tool commands of findings do.
- When the journal of a new run cannot be written, the guard removes the run folder it has just
  created, which no manifest lists yet and which holds nothing (`quarantine.ts`, `quarantineEntries`).
- App removal names data folders by their `~` place from the scan; the core looks them up in the
  latest inventory and checks them again (`apps.ts`, `removeApp`).

## Complexity Tracking

Constitution IV allows exceptions to the lint ban when each is disabled for one place with a
comment. They are listed so a reviewer can check each:

| Exception | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| `apps/desktop/src/main/trash.ts` (`shell.trashItem`; the fixture Trash's `rename`) | Only Electron can reach Finder's Trash; the guard calls it after all re-checks | Moving into `~/.Trash` by hand loses Put Back |
| `apps/desktop/e2e/fixtureHome.ts` (`rm`, also used by `scripts/smoke.mjs`) | Remove the temporary fake home the test created | Leaving fake homes in the temp folder |
| `packages/core/src/testing/fixture.ts` (`rm`) | After each unit test file, delete the temporary folders its `makeTempDir` calls created (direct children of the temp folder only) | Leaving thousands of fake homes in the temp folder |
| `apps/desktop/src/main/largeFoldersService.test.ts` (`rename`), `packages/core/src/measure/measure.test.ts` (`truncate`) | Change a fixture inside the test's own temporary folder | The behaviour under test needs the change |
