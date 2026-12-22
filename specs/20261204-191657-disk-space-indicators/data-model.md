# Data Model: Disk space indicators

Nothing is stored. Two value types travel from the main process to the window; the readers keep a
little state in memory. Field names are from `apps/desktop/src/shared/api.ts` and
`apps/desktop/src/main/`.

## DiskSpace

| Field | Meaning |
|---|---|
| `freeBytes` | `bavail × bsize` from `statfs` of the home folder: blocks no file uses now (what `df` reports) |
| `totalBytes` | `blocks × bsize` |
| `availableBytes` (optional) | What macOS can make free for important use (free plus purgeable). Present only when read, a whole positive number, above `freeBytes` and not above `totalBytes`; never on a fake home |
| `localSnapshots` (optional) | `{ count, oldest }`: how many Time Machine local snapshots `tmutil listlocalsnapshotdates /` lists and when the oldest was taken (ISO time). Present only with `availableBytes`, with at least one snapshot, and when the list came within 2 s; never on a fake home |

The whole value is `null` when `statfs` fails; the window then shows no disk block.

Window rule (`purgeableBytes` in `model/disk.ts`): purgeable = `availableBytes − freeBytes` when that
is at least 1e9 bytes, else 0. The bar shows used = `totalBytes − freeBytes − purgeable`, then the
purgeable segment. Lines (`diskLines` in `model/disk.ts`): with purgeable 0, one line "N free of
M" (`freeBytes`, `totalBytes`); otherwise "N available of M" (`freeBytes + purgeable`) and below
it "X free · Y purgeable" (`freeBytes`, `purgeable`). Each number is rounded on its own, so X + Y
can differ from N by the last digit. With a second line and `localSnapshots`, a third: "N Time
Machine snapshots since <month day of the oldest>" (`snapshotLine`).

## HeldSpace

| Field | Meaning |
|---|---|
| `trash` | `{ items, bytes, partial }` for `~/.Trash`, or `null` when it cannot be read (no Full Disk Access) or its first measurement still runs. A missing or empty Trash is `{ items: 0, bytes: 0, partial: false }`. `items` counts top-level entries without `.DS_Store` and `.localized` |
| `quarantineBytes` | Bytes still in quarantine: the Quarantine page's held space |

The window shows the Trash line when `trash.items > 0` and the quarantine line when
`quarantineBytes > 0`. The pull (`heldSpace()`) answers `{ trash: null, quarantineBytes: 0 }` when
the reading fails.

## Reader state (memory only)

- **Available-space reader**: the read in flight, shared by overlapping callers, and the last
  result with its time, reused for 500 ms.
- **Notifier** (one for disk, one for held space): the pending late-read timer and a ticket number,
  so a reading that finishes after a newer one is dropped.
- **Trash meter**: the cached `{ signature, value }` and the running measurement with its signature
  and abort controller. The signature is the folder's modification time plus its sorted names. A
  reading with the same signature returns the cache or waits for the running measurement; a
  different signature aborts the running one, whose result is then not cached.
- **Held-space reader**: the last Trash value, returned when a reading cannot wait for the Trash.

## Bridge

| Function | Direction | When |
|---|---|---|
| `info()` → `disk` | pull | at start |
| `onDiskSpace(listener)` | push | every refresh moment, and 2 s later |
| `heldSpace()` | pull | at start |
| `onHeldSpace(listener)` | push | the same moments, and when a late Trash measurement ends |
| `openTrash()` | action | the Trash line's click; `false` in a smoke run |

The window keeps a pushed value that arrived before the answer to its first pull.
