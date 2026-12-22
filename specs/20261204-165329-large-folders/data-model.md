# Data Model: Large folders

One small file is kept on disk; everything else lives in the main process's memory for as long as
the app runs. Field names are from the code.

## FolderNode (core, `packages/core/src/measure/tree.ts`)

One folder of a walk, by real path.

| Field | Meaning |
|---|---|
| `name`, `path` | Folder name and real path (never sent to the window) |
| `access` | `enter` (listed and measured), `size-only` (measured, contents never listed), `closed` (protected: not entered, not measured), `synced` (a cloud service's folder at the top of the home folder: not entered) |
| `bytes`, `files`, `folders` | Totals for everything inside; allocated bytes, a hard-linked file once per walk |
| `ownBytes`, `ownFiles` | Files directly in this folder, not in a listed subfolder |
| `unreadable` | Entries that could not be read; the size is then a lower bound |
| `closedInside` | Protected or synced folders deeper inside that were not entered |
| `notOnDisk` | Files with content but no blocks on disk (cloud files not downloaded) |
| `otherDisks` | Folders on another disk mounted inside; skipped |
| `newestChangeMs` | Newest modification time seen inside |
| `createdMs` | Birth time of the folder itself; 0 when unknown or not entered |
| `own` | The same counts without the listed subfolders, so `retotal` can work the totals out again |
| `children` | Subfolders, largest first (ties by name), when listed within the depth; else `null` |

Rules: the root must be the home folder or strictly inside it, a real folder (not a link) and
`enter` by `walkAccess`; otherwise `measureTree` throws. `depth` (default 3) and `concurrency`
(default 32) must be positive integers. Inside a `size-only` folder everything is measured and
nothing listed, at any depth.

## Window views (`apps/desktop/src/shared/api.ts`)

- **LargeFolderEntryView**: opaque `id`, `name`, `displayPath` (with `~`), `access`, `bytes`,
  `files`, `partial` (`unreadable > 0`), `closedInside`, `notOnDisk`, `newestChange` (ISO or
  null), `created` (ISO or null), `finding` (`{ id, list, title }` of a finding whose path is exactly this folder, or null),
  `covered` (`{ items, bytes }` of findings at or inside this folder, bytes capped at the folder's).
- **LargeFolderView**: `folder` (named "Home" for the home folder), `trail` (Home down to the
  parent, as `{ id, name }`), `children`, `looseFiles` (`{ items, bytes }` of files directly in it),
  `measuredAt`, `scanned` (false before the first scan).
- **LargeFoldersResult**: `done` with a view, `cancelled`, `busy` (a scan or another walk runs), or
  `failed` with a message in which the home folder is `~`.
- **LargeFoldersProgress**: `files`, `folders`, `bytes`, `elapsedMs`, `fraction` (share done, at
  most 0.99; null on a first walk), `timeLeft` (seconds as a step, `'almost'`, or null).

Bridge functions: `largeFolders(id | null, fresh)`, `cancelLargeFolders()`,
`onLargeFoldersProgress(listener)`, `revealLargeFolder(id)`. `null` means the home folder; `fresh`
measures again instead of answering from memory.

## Main-process state (`apps/desktop/src/main/largeFoldersService.ts`)

- **IDs**: `f1`, `f2`, … handed out per real path, in both directions. An ID from the window must
  be a string of at most 100 characters that maps to a known path; nothing else is accepted.
- **Nodes**: the latest measured node per real path, with when it was measured and the facts of
  the walk that measured it (`WalkFacts`: used inodes at its start, average speed in entries per
  millisecond).
- **Running walk**: at most one, with its abort controller; `busy` while it runs.

### Opening a folder

```text
open(id, fresh)
  unknown id ------------------------------> failed
  cached and listed and not fresh ---------> done (no walk)
  a walk or a scan runs -------------------> busy
  real path changed (moved, now a link) ---> failed
  walk ------------------------------------> done | cancelled | failed
```

## Kept walk count: `large-folders.json`

Where: the app's data folder (Electron `userData`, `~/Library/Application Support/Mac Cleaner/`),
which the deny-list closes. Written only after a walk of the home folder, in place.

| Field | Meaning |
|---|---|
| `version` | 1 |
| `entries` | Files and folders the walk found |
| `inodes` | The disk's used inodes (`files - ffree` from statfs) when the walk started, or null |
| `ms` | How long the walk took, or null (files from before the duration was kept) |
| `measuredAt` | When the walk ended (ISO date) |

Validation on read (`sanitizeWalkCount`): `version` must be 1, `entries` a positive safe integer,
`measuredAt` a parseable date; `inodes` and `ms` that are not positive safe integers become null.
Anything else, or a missing or broken file, reads as no count: that walk shows no estimate.

## Estimate inputs (`apps/desktop/src/main/timeLeft.ts`)

- **Expected entries**: the previous count, times `inodesNow / inodesThen` limited to 0.5–2; the
  previous count alone when either inode reading is unknown.
- **Previous speed**: from the node in memory, or `entries / ms` of the kept file.
