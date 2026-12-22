# Implementation Plan: Deleting a quarantine entry for good never follows a link swapped in during the delete

**Branch**: `claude/final-removal-fixes` | **Date**: 2026-12-20 | **Spec**: [spec.md](./spec.md)

## Summary

`purgeEntry` (`packages/core/src/removal/moves.ts`) stops calling Node's recursive `rm`. After
today's checks it hands the stored entry, as the names from the home folder down to it, to a
deleting process: a child process of its own that
walks the entry with `process.chdir` and confirms by device and inode, after every step into a
folder and every step back up, that it stands where it looked. It deletes only by name relative
to that confirmed folder (`unlinkSync`, `rmdirSync`), so it never follows a link, and it stops the
entry at the first mismatch. The process is started like the scanner's measuring processes:
Node's `fork` in the command line and the tests, Electron's `utilityProcess` in the app (the
packaged app cannot fork itself as Node). One deleting process serves a whole purge call and ends
with it; each entry has a 10-minute limit. The purge outcomes, the journal and the log stay as
they are; only the reasons of a partly deleted item gain two texts (a folder changed, the time
limit). SECURITY.md, `docs/architecture.md` and the guarded removal and restore safety specs
follow.

## Technical Context

**Language/Version**: TypeScript 6.0 (`strict`, ESM) on Node 24 (Electron 45)

**Primary Dependencies**: none new; Node `fs` (sync calls) and `child_process.fork` in core,
Electron `utilityProcess` in the app

**Storage**: unchanged: the per-run `manifest.json` (state `purge-incomplete` with `reason`) and
`actions.jsonl`; see [data-model.md](./data-model.md)

**Testing**: Vitest on fake homes in the temporary folder (`packages/core/src/removal/delete-walk.test.ts`:
the race through the forked process, the walk's deterministic cases in the test process, which
Vitest's default forks pool allows, restoring its folder after each test; `purge.test.ts`, `moves.test.ts`, `quarantine.test.ts`), `yarn smoke`
and `yarn workspace @mac-cleaner/desktop smoke:packaged` (the smoke run purges one item, so the
utility process deletes it), `yarn e2e` (Delete for good in the window)

**Target Platform**: macOS, APFS home volume

**Project Type**: desktop app (Electron) with a shared core library and a CLI

**Performance Goals**: SC-004: 20,000 files and 1,000 folders deleted in under 10 seconds; one
process start per purge call, not per item

**Constraints**: all deleting stays in `packages/core/src/removal/`; the child-process allow-list
in `eslint.config.js` grows by exactly the one file that forks; no native module, no binary; the
deleting process gets no environment from its parent (constitution: system commands run with a
minimal environment and a timeout); the process keeps the app's macOS privacy responsibility (no
disclaim), so Full Disk Access still covers the quarantine

**Scale/Scope**: four new files in core's removal module, two in the app's main process, changes
in `moves.ts`, `purge.ts`, `index.ts`, `package.json` exports, `electron.vite.config.ts`, the app's
`index.ts`, `eslint.config.js`; three docs and two older specs

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | How this change meets it | Result |
|---|---|---|
| I. Scanning only reads | Untouched | PASS |
| II. Safe is an allowlist | Untouched; no rule changes | PASS |
| III. Protected data is never offered | A purge can no longer be steered into a protected folder through a swapped link, so the quarantine cannot become a way to erase data that Full Disk Access protects | PASS |
| IV. Removal is guarded and reversible | Deleting stays in `packages/core/src/removal/` (the walk, its process entry and the fork); the check right before the delete is today's plus the identities; a mismatch stops and says why; every purge is logged as today | PASS |
| V. Explain every item | A partly deleted item says why: the folder that changed, the first part that could not be deleted, or the time limit | PASS |
| VI. Real home never a test subject | The race test and every other test run in fake homes in the temporary folder; the "outside" folder is also in the temporary folder | PASS |
| VII. Open, local, built from source | Pure TypeScript, no binary; the app's utility process runs a file the app builds; no new IPC to the window | PASS |
| Technology constraints | No native module; the child process starts from a fixed entry, without a shell, with an empty environment and a time limit per entry; the app never runs as root | PASS |
| Workflow | This spec, pointers in guarded removal (FR-015) and restore safety (FR-013), SECURITY.md and `docs/architecture.md` in the same change; `yarn check`, `yarn smoke`, `yarn e2e`, the packaged smoke run | PASS |

Result: pass before research; re-checked after the design below: pass.

## Project Structure

### Documentation (this feature)

```text
specs/20261220-225901-purge-never-follows-links/
├── plan.md              # This file
├── research.md          # Phase 0: why not rm, Node rm, perl or a native helper; the walk; evidence
├── data-model.md        # Phase 1: the delete request and reply, the purge outcome mapping
├── quickstart.md        # Phase 1: how to see it work
├── contracts/
│   └── delete-process.md  # Phase 1: the messages, the walk's steps, the reasons
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
packages/core/src/removal/
├── delete-walk.ts        # new: the walk (runs only inside the deleting process): chdir, confirm, unlink, rmdir
├── delete-walk.test.ts   # new: the race test (forked process), the walk's own cases (in the test process)
├── delete-serve.ts       # new: serveDeletes (process side) and the types; the only module behind
│                         #      @mac-cleaner/core/delete-process
├── delete-protocol.ts    # new: parseReply, openDeleter (purge side, one process per purge,
│                         #      10-minute limit), setDeleteProcess (which spawner the app uses)
├── delete-fork.ts        # new: the Node fork of delete-worker.ts (the only file here that imports child_process)
├── delete-worker.ts      # new: the forked process's entry (IPC channel to serveDeletes)
├── moves.ts              # purgeEntry: today's checks + identities, then the deleting process
├── purge.ts              # purgeLocked opens one deleter per call and closes it at the end
└── index.ts              # exports setDeleteProcess

packages/core/package.json          # export "./delete-process" -> src/removal/delete-serve.ts
apps/desktop/src/main/
├── deleteProcess.ts      # new: utilityProcess.fork of deleteWorker.js, empty environment
├── deleteWorker.ts       # new: the utility process's entry (parentPort to serveDeletes)
└── index.ts              # setDeleteProcess(spawnUtilityDeleteProcess) at start, before any purge
apps/desktop/electron.vite.config.ts  # build input deleteWorker
eslint.config.js                       # CHILD_PROCESS_FILES gains packages/core/src/removal/delete-fork.ts;
                                       # only deleteWorker.ts and deleteProcess.ts may import the subpath

SECURITY.md, docs/architecture.md, specs/20261127-160314-guarded-removal/spec.md (FR-015),
specs/20261219-235718-restore-safety/spec.md (FR-013)
```

**Structure Decision**: the measure-worker pattern (`packages/core/src/measure/fork.ts`,
`worker.ts`, `protocol.ts`; `apps/desktop/src/main/measureProcess.ts`, `measureWorker.ts`) is
copied for deleting, with the code that deletes in the removal module. The app's two new files
only start a process and connect its port to core's `serveDeletes`; they delete nothing
themselves.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| A second child-process file in core (after `system/probe.ts` and `measure/fork.ts`) | `process.chdir` changes the whole process's folder, so the walk must not run in the app's main process or the CLI's | `/bin/rm -rf` and Node's `rm` follow a swapped link (research.md 1); a native helper breaks "no native Node modules" and "no binaries" (research.md 3) |
