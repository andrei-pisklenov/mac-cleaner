# Implementation Plan: Home, one map of the disk

**Branch**: `claude/peaceful-elgamal-965369` | **Date**: 2026-12-28 | **Spec**: [spec.md](./spec.md)

## Summary

Scans move out of the app's main process into a scan process that can be killed, and every read in it
has a limit. That fixes the stuck scan and is delivered first. The map is a new walk that puts each
file into one group; it runs in the existing measuring processes after the cleanup scan. The scan's
findings become claims, each byte counted once, which the new Home page adds up per group. Home
replaces the Overview. The reasons and measurements are in [research.md](./research.md).

## Technical Context

**Language/Version**: TypeScript 6.0 (`strict`, ESM), Node 24, React in the renderer.

**Primary Dependencies**: Node's `fs`; Electron `utilityProcess` (app) and Node `fork` (command
line). No new package.

**Storage**: `disk-map.json` in the app's own data folder; the rest in memory.

**Testing**: Vitest on temporary trees, with a named pipe for reads that never answer; smoke;
Playwright on fake homes.

**Target Platform**: macOS on APFS.

**Project Type**: desktop app and command line on one core.

**Performance Goals**: a first cleanup scan no slower than today (scanner SC-005); a repeated project
walk in about 1.4 s instead of 0.55 s, which is slower and accepted (research, section 4); the kept
map on screen within 1 second; a map of a 488 GB home folder in no more than the 5.6 minutes Large
folders took, plus at most 2 minutes for temporary system files.

**Constraints**: Stop within 1 second; read only; deny-list respected; no path to the window except
with `~`; no administrator rights.

**Scale/Scope**: home folders with tens of millions of files; about 40 core files change their
import of file reads.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | How the design meets it | Result |
|---|---|---|
| I. Scanning only reads | The new processes only read. The one write is `disk-map.json` in the app's own data folder. Home offers no removal. | PASS |
| II. Safe is an allowlist | No new rule. Groups and advice never make anything removable. | PASS |
| III. Protected data | The map runs the full deny-list check for every folder outside the home folder, not Large folders' shortcut (research, section 5); libraries and `.git` are sized only; no other disk, no link followed. No file is opened except `.git` pointer files, as the project rules do today. | PASS |
| IV. Guarded removal | Every item is still checked fresh right before it moves. Running its rule again happens in a scan process; the last checks of the item itself stay with the guard. A read that times out makes the guard skip the item. | PASS |
| V. Explain every item | Skipped folders are named; Not measured is labelled as calculated; lower bounds show "≥"; the headline says "up to". | PASS |
| VI. Real home | All tests on fake homes. The one real measurement is read only and after the user's yes. | PASS |
| VII. Open and local | The window sends no path; every message between processes is checked; the kept map has names and numbers only. | PASS |
| Technology constraints | No native module and no new dependency. The scan process is on the list of files that may start programs, which lint checks. | PASS |

Re-checked after design: no change.

## Delivery

Three pull requests, each complete and tested on its own (one topic each):

1. **Folders that do not answer** (story 1): `reads.ts`, scan process, measuring processes, skip list,
   progress and Stop, Large folders, "find again" before a removal, command line. Updates the scanner,
   Large folders and guarded removal specs.
2. **The map and claims in the core and main process** (story 2, part of 3 and 5): groups, walk,
   claims, kept map. Not visible yet.
3. **Home** (stories 2 to 5 in the window): the page, sidebar sizes, smoke and end-to-end tests, README
   screenshots. Updates the findings report and app inventory specs and `docs/architecture.md`.

## Project Structure

### Documentation (this feature)

```text
specs/20261228-144920-home-disk-map/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── scan-process.md
│   └── window-api.md
├── checklists/requirements.md
└── tasks.md             # next: /speckit-tasks
```

### Source Code (repository root)

```text
packages/core/src/
├── reads.ts                     # new: every scan read, limits, skip list
├── scan-process/                # new: protocol, serve (child), run (parent), fork (command line)
├── scanner.ts                   # a rule that met a blocked folder is not checked
├── removal/{find-again,apps}.ts # the fresh look runs in a scan process
├── measure/{measure,tree}.ts    # one timer for blocked reads
├── measure/{pool,protocol,worker,fork}.ts   # blocked folders, map pieces
├── disk-map/                    # new: groups, walk (measureMap), claims
├── rules/shared/projects/walk.ts            # walk handed over between processes
└── rules/**, apps/**, trash.ts  # read through reads.ts

apps/desktop/src/
├── main/scanProcess.ts, scanWorker.ts       # new: utility process and its entry
├── main/scanService.ts, largeFoldersService.ts, removalService.ts   # run jobs in it; Stop
├── main/diskMapStore.ts         # new: disk-map.json
├── shared/api/scan.ts, diskMap.ts           # progress, claims, map
└── renderer/src/
    ├── pages/Home.tsx           # new; replaces pages/Overview.tsx
    ├── model/homeView.ts        # new: rows, split, Not measured; replaces overview.ts
    ├── model/groupAdvice.ts     # new: hand-written texts per group
    └── components/{Sidebar,ScanControls}.tsx

apps/cli/src/main.ts, excluded-scan.ts       # scan in a scan process
eslint.config.js                 # reads only through reads.ts
```

**Structure Decision**: reading, grouping and claims are core code, tested on temporary trees and
shared with the command line where it needs them. The main process owns processes and the kept map.
The window only adds up numbers.

## Risks

| Risk | Answer |
|---|---|
| macOS gives the scan process fewer rights than the app | The measuring processes already rely on the app's Full Disk Access; still to be checked once on a packaged build that has the permission: the tests can only show that the scan process starts from the package |
| 40 changed imports hide a mistake | Mechanical change in a commit of its own; same fixture reports before and after |
| A rule takes a read that timed out as "not there" and offers too much | Any such read makes the whole rule "not checked"; tests for a Safe rule, app leftovers and project activity |
| macOS does not end a process whose read it holds | Stop and quitting never wait for it; checked if a real case turns up |
| A busy Mac makes healthy reads time out | Only "not checked", never offered; the limit is adjusted if a real case turns up |
| The map makes a scan on Home long | The cleanup results show first; the map can be stopped on its own |

## Complexity Tracking

| Addition | Why needed | Simpler alternative rejected because |
|---|---|---|
| A scan process | Four blocked reads stop the app and keep it from quitting | Time limits alone leave the threads blocked (research, section 1) |
| Passing measuring processes through main | Only Electron's main process can start them | Measuring inside the scan process loses the parallel speed (scanner SC-005) |
