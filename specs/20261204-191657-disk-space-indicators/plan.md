# Implementation Plan: Disk space indicators

**Branch**: none (built before Spec Kit) | **Date**: 2026-12-16
(retroactive) | **Spec**: [spec.md](./spec.md)

## Summary

The main process reads the disk with `statfs` (free = `bavail × bsize`, total = `blocks × bsize`)
and, on the real home only, the space "available for important usage" through `/usr/bin/osascript`
(JavaScript for Automation, one Foundation volume property) and the Time Machine local snapshot
dates through the core's system probe (`tmutil listlocalsnapshotdates /`, amendment 2). It reads the Trash with the core's
`listTrash`/`sizeTrash` and the held quarantine space from the removal service. Two notifiers push
fresh numbers to the window after every change and once more 2 s later. The sidebar
(`components/Sidebar.tsx`) shows the bar, the disk lines (`diskLines` in `model/disk.ts`: "N free of M",
or with purgeable space "N available of M" and "X free · Y purgeable") and the two held-space lines. The
decisions are in [research.md](./research.md).

## Technical Context

**Language/Version**: TypeScript 6.0 (`strict`, ESM), React in the renderer.

**Primary Dependencies**: Node's `fs.statfs` and `child_process.execFile`; `/usr/bin/osascript`
(`-l JavaScript`); the core's `createMacSystemProbe(home).localSnapshotDates` (`/usr/bin/tmutil`); the core's `listTrash` and `sizeTrash`; the removal service's quarantine
listing; Electron IPC and `shell.openPath`.

**Storage**: none; all readings are in memory.

**Testing**: Vitest (`diskSpace.test.ts`, `heldSpace.test.ts`, `disk.test.ts`) and the smoke
test on a fixture home. No Playwright spec checks these lines.

**Target Platform**: macOS; `NSURLVolumeAvailableCapacityForImportantUsageKey` is a Foundation
volume property.

**Project Type**: desktop app feature (Electron main + renderer).

**Performance Goals**: `osascript` limited to 2 s (killed with `SIGKILL`), output capped at 4096
bytes, overlapping reads shared and a result reused for 500 ms; a late read 2 s after each change
(`DISK_REREAD_MS`); a held-space reading waits at most 300 ms for the Trash (`TRASH_WAIT_MS`).

**Constraints**: read only; the app never empties the Trash; on a fake home nothing beyond
`statfs`; numbers only to the window.

**Scale/Scope**: one volume (the home folder's), one Trash (`~/.Trash`).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | How the built design meets it | Result |
|---|---|---|
| I. Scanning only reads | `statfs`, one read-only volume property, the local snapshot dates (`tmutil listlocalsnapshotdates /`), `readdir`/`stat` of `~/.Trash` and the core's `measure`; nothing is written. | PASS |
| III. Protected data never offered | The Trash is measured with the core walker (`lstat`, no links, one disk); nothing here is offered for removal. | PASS |
| IV. Guarded and reversible | The app never empties the Trash; the Trash line only opens Finder (decision 2026-12-04). | PASS |
| V. Explain every item | "Free" is labelled as `df` shows it; with purgeable space the block leads with "available" as Finder and System Settings show it and splits it into free and purgeable, with a tooltip on local snapshots; the Trash tooltip says when it may hold more and that other drives are not counted. | PASS |
| VI. Real home never a test subject | With a fixture home, `availableBytesReader` is not created (`diskSpaceReader(home, null)`), and a smoke run refuses to open the Trash. | PASS |
| VII. Open, local | `DiskSpace` and `HeldSpace` carry numbers only; every handler checks the sender (`assertTrusted`). | PASS |
| Technology constraints | `osascript` runs from a fixed path, without a shell, with a 2 s timeout and a minimal environment (`PATH`, `HOME`, `LANG`, as the core system probe in `packages/core/src/system/probe.ts`), never the app's own (`availableBytesReader` in `apps/desktop/src/main/diskSpace.ts`; [T001](./tasks.md)). | PASS |
| Technology constraints (amendment 2) | The snapshot hint reads `tmutil listlocalsnapshotdates /` through the core's `createMacSystemProbe` (fixed path, no shell, minimal environment), never on a fake home, and the disk numbers wait for it at most 2 s (`diskSpaceReader`). | PASS |

Principle II does not apply: nothing is proposed for removal. Re-checked after design: the gap
above is the only finding. It is not an accepted exception, so there is no Complexity Tracking
entry; it is a defect to fix.

## Project Structure

### Documentation (this feature)

```text
specs/20261204-191657-disk-space-indicators/
├── spec.md
├── plan.md              # this file
├── research.md          # decisions and their dates
├── data-model.md        # DiskSpace, HeldSpace, the readers' in-memory state
├── quickstart.md        # validation on fake homes
├── tasks.md             # the open environment gap
└── checklists/
    └── requirements.md
```

No `contracts/`: the bridge functions (`info().disk`, `onDiskSpace`, `heldSpace`,
`onHeldSpace`, `openTrash`) and their two types are described in
[data-model.md](./data-model.md).

### Source Code (repository root)

```text
apps/desktop/src/
├── shared/api.ts              # DiskSpace, HeldSpace, the bridge functions, IPC names
├── preload/index.ts           # onDiskSpace, heldSpace, onHeldSpace, openTrash
├── main/
│   ├── diskSpace.ts           # readDiskSpace, availableBytesReader (osascript), diskSpaceReader (+ snapshot dates)
│   ├── changeNotifier.ts      # pushes after a change and once more 2 s later
│   ├── diskSpace.test.ts
│   ├── heldSpace.ts           # trashMeter, heldSpaceReader
│   ├── heldSpace.test.ts
│   ├── index.ts               # wiring: readers, notifiers, refresh moments, window focus; IPC in ipc/space.ts
│   └── smoke/pageChecks.ts    # disk pushes after purge, held-space lines
└── renderer/src/
    ├── components/Sidebar.tsx # "Your disk", held-space lines
    ├── model/disk.ts          # purgeableBytes, diskLines, tooltips
    ├── model/disk.test.ts
    └── App.tsx                # first reads and subscriptions

packages/core/src/rules/safe/trash.ts   # listTrash, sizeTrash (shared with the Trash rule)
```

**Structure Decision**: all reading happens in the main process, which owns file access and system
commands; the renderer gets numbers through two push channels and one pull, and only decides what
to show (the 1 GB minimum, hidden empty lines).
