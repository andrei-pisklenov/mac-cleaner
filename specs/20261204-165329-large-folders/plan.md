# Implementation Plan: Large folders

**Branch**: none (built before Spec Kit) | **Date**: 2026-12-16 (retroactive) | **Spec**: [spec.md](./spec.md)

## Summary

A deny-aware folder walk in the core (`measureTree`) sizes the home folder level by level with
`lstat` and `readdir` only. The app's main process owns it (`LargeFoldersService`): one walk at a
time, never during a scan, folders known to the window only by opaque IDs, links to the latest
scan's findings, and a time-left estimate from the previous walk's count (`TimeLeftEstimator`),
whose home-folder count is kept across restarts in `large-folders.json`. The React view
(`pages/LargeFolders.tsx`) shows the levels, the path bar, the links and the progress. The decisions and
the measurements behind the estimate are in [research.md](./research.md).

## Technical Context

**Language/Version**: TypeScript 6.0 (`strict`, ESM), React in the renderer.

**Primary Dependencies**: Node's `fs` (`lstat`, `readdir`, `statfs`) only; the deny-list's
`walkAccess` and `SYNCED_TOP` from the core; Electron IPC and `shell.showItemInFolder`.

**Storage**: `large-folders.json` in the app's data folder (Electron `userData`,
`~/Library/Application Support/Mac Cleaner/`, deny-listed); in a smoke or e2e run, the same folder
inside the fake home; a smoke run on the real home keeps none. Everything else is in memory
([data-model.md](./data-model.md)).

**Testing**: Vitest for the core walk, the service, the estimator, the store and the progress text;
the smoke test (`smoke/exclusions.ts`) and one Playwright spec on fake homes.

**Target Platform**: macOS (APFS; the home folder's volume).

**Project Type**: desktop app feature (core + Electron main + renderer).

**Performance Goals**: a walk runs 32 `lstat`/`readdir` calls at once (`concurrency` default);
progress at most every 200 ms; a home folder of 16.7 million files took 4.4 to 5.6 minutes
(research).

**Constraints**: read only; never during a scan; one walk at a time; no absolute path to the
window; nothing stored but counts.

**Scale/Scope**: home folders of tens of millions of entries; three levels per walk.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | How the built design meets it | Result |
|---|---|---|
| I. Scanning only reads | The walk uses `lstat` and `readdir` only; the one write is `large-folders.json` in the app's own data folder; the view offers no removal (named in Principle I as a looking-only feature). | PASS |
| III. Protected data never offered | `walkAccess` (decision 2026-12-04): libraries and `.git` size-only, every other protected tree closed, closed by default for new entries; synced top-level folders not entered; never another disk, never a link; files with no blocks are counted, never read. | PASS |
| V. Explain every item | `≥` for partial sizes with a Full Disk Access hint; `–` and a note for folders not measured; counts of protected folders and cloud-only files inside; the time left is "about" and in coarse steps. | PASS |
| VI. Real home never a test subject | Unit tests on temporary trees; smoke and e2e on fixture homes; `walkCounts` in the fixture's data folder; a smoke run on the real home keeps no count. | PASS |
| VII. Open, local | Opaque IDs both ways; the main process checks each ID (string, at most 100 characters, known) and each sender; the window gets `~` paths only; the kept file has numbers and a date, no path. | PASS |
| Technology constraints | No system command is run; `statfs` is a Node call. | PASS |

Principles II and IV do not apply: the view proposes nothing and removes nothing. Re-checked after
design: no change.

## Project Structure

### Documentation (this feature)

```text
specs/20261204-165329-large-folders/
├── spec.md
├── plan.md              # this file
├── research.md          # decisions, measurements of the time-left estimate
├── data-model.md        # folder node, views, progress, large-folders.json
├── quickstart.md        # validation on fake homes
├── tasks.md             # the one open check (iCloud Desktop & Documents)
└── checklists/
    └── requirements.md
```

No `contracts/`: the view's part of the preload API (`largeFolders`, `cancelLargeFolders`,
`onLargeFoldersProgress`, `revealLargeFolder` and their types in `apps/desktop/src/shared/api.ts`)
is described in [data-model.md](./data-model.md).

### Source Code (repository root)

```text
packages/core/src/
├── measure/tree.ts            # measureTree, retotal, FolderNode, FolderAccess
├── measure/tree.test.ts
└── deny.ts                    # walkAccess, HOME_TREE_DEPTH, nameMayBeDenied, SYNCED_TOP (cloud folders at the top of the home folder)

apps/desktop/src/
├── shared/api.ts              # LargeFolderEntryView, LargeFolderView, LargeFoldersResult, progress, time left
├── preload/index.ts           # the four bridge functions
├── main/
│   ├── largeFoldersService.ts # one walk at a time, IDs, cache, links, estimate wiring
│   ├── largeFoldersService.test.ts
│   ├── timeLeft.ts            # TimeLeftEstimator, timeLeftStep, expectedEntries, inodesUsed
│   ├── timeLeft.test.ts
│   ├── walkCountStore.ts      # large-folders.json
│   ├── walkCountStore.test.ts
│   ├── ipc/largeFolders.ts    # IPC (large-folders:*); ipc/scan.ts refuses a scan while a walk runs
│   └── smoke/exclusions.ts    # smoke checks for the view
└── renderer/src/
    ├── pages/LargeFolders.tsx # the view
    ├── model/progress.ts      # timeLeftText, largeProgressText
    ├── model/progress.test.ts
    ├── App.tsx                # keeps the view's state across pages
    └── components/Sidebar.tsx # the sidebar entry

apps/desktop/e2e/
├── large-folders.spec.ts
└── fixtureHome.ts
```

**Structure Decision**: the walk lives in `packages/core` next to the deny-list it must respect
and is tested on temporary trees; the service, the estimate and the store are main-process code
because they hold state between window requests; the renderer only shows views and sends IDs.
