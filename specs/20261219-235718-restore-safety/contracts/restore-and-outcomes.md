# Contract: restore and removal outcomes

What the tests, the window and the command line rely on. Shapes not listed here are unchanged
from the guarded removal [window API](../../20261127-160314-guarded-removal/contracts/window-api.md)
and [docs/cli.md](../../../docs/cli.md).

## Core: `restoreItems(home, runId, { items?, io? })`

- No `openFiles` option. The result is `{ restored: string[]; skipped: { findingId, reason }[] }`.
- `items` left out: every item with `origin: 'removal'` and `state: 'moved'` is restored.
  `replaced-on-restore` entries are passed over without being listed as skipped (FR-004), and so
  are items already restored or purged. A removal item left partly purged is listed as skipped
  with "Partly purged; it cannot be restored as a whole", as today.
- `items` given: every named item, whatever its origin; a named item that is restored or purged
  is skipped with "already restored" / "already deleted for good", as today.
- For each item in `moved` state, in this order: the place is allowed (inside the home folder, not
  denied, no link on the way) → the stored entry is the recorded object (gone: skipped with "It is
  no longer in quarantine") → nothing stands at the original place (`lstat` finds nothing, not even
  a link) → missing parents created one level at a time, each checked to be a plain folder at its
  path → one rename back. When the move does not happen, the folders restore created are removed
  again, each only while it is still that folder (same device and inode).
- Every refusal before the move (each check above, and a refusal of `moveEntry`) is skipped with
  one `skip` log line; nothing moved.
- Anything at the original place: skipped with
  `Something now stands at its original place (~/<path>); move it away, then restore again.`,
  one `skip` log line with `runId`, `findingId`, `path`, `reason`. Nothing is moved, renamed or
  added to the manifest.
- An error during the final rename: skipped with the error's text and one `error` line, as today.

## Window API

- `restore(runId, items?)`: unchanged shape (`{ restored: number; skipped: string[] }`). Left out
  `items` (Undo, Restore its data) means the whole run as above.
- Quarantine page: the run checkbox, a group checkbox and "Select all" never tick an item whose
  `origin` is `replaced-on-restore`; that item's own checkbox (`Select <path>`) does. The note
  after Restore lists the skip reason with `~`.
- Result screen and list rows: `status: 'skipped'` shows under "Skipped · <n>" and as
  `Skipped: <reason>` on the row; `status: 'failed'` under `data-testid="failed-items"` with
  "Did not finish, part of it may be gone; scan again".

## Command line

- `restore <run-id>`: whole run as above. `restore <run-id> <n|id|group-id>...`: named items.
- Text: no "recreated in the meantime" line. A skipped item prints its reason without the
  `failed:` prefix; a failed removal item keeps `failed: <reason>`.
- `mac-cleaner.restore` JSON (schemaVersion 1): `runId`, `restored`, `replaced` (always `[]`),
  `skipped`. Exit 3 when nothing was restored and something was skipped; exit 0 when nothing was
  restored and nothing was skipped (a run restored before).

## Removal outcome per item

| Case | `status` | `reason` | Log |
|---|---|---|---|
| Changed since the scan, a link, other disk, destination exists, neither end in quarantine, outside the home folder (right before the move) | `skipped` | the refusal | `skip` |
| Any other error before the rename or Finder's move is started (the item vanished, an `lstat` error) | `skipped` | the error | `skip` |
| The rename reports an error, item still in place as the same object | `skipped` | the error | `skip` |
| The rename reports an error, item not in place as the same object | `failed` | the error | `error` |
| Swapped object put back | `skipped` | `The moved item was not the one checked; it was put back` | `skip` |
| Swapped object, put-back failed | `failed` | `Not the item that was checked; it is in Quarantine because it could not be put back` | `error` |
| Swapped object is a link, put-back failed | `failed` (record state `failed`, shown "Not moved"; restore and purge never touch it) | `Not the item that was checked but a link, in Quarantine because it could not be put back. Mac Cleaner never restores or deletes a link: remove it in Finder` | `error` |
| Trash log line not written | `skipped` (request `aborted`: `Could not write the action log, so nothing was moved to the Trash (…)`) | `Nothing was removed` | `skip` + `abort` |
| Finder's move throws or returns, item still in place as the same object | `skipped` | the error, or `It is still in its place after moving it to the Trash` | `skip` |
| Finder's move throws, item not in place as the same object | `failed` | the error | `error` |
| Delete for good left partly deleted | `failed` | `Partly deleted; the rest stays in Quarantine…` | as today |
| Tool command ended with an error or timed out | `failed` | as today | as today |

The app bundle of Remove app is not a removal item and follows a stricter rule (spec Edge Cases,
Remove app): after its move it counts as gone only when `lstat` of its place answers ENOENT.
The same bundle, another object or any other `lstat` error keeps the app (`app: 'kept'`, one
`error` line) and every data folder stays in place.

## Core: purge (`purgeItems`, `purgeExpired`)

- An item in state `moved` whose stored entry is gone while the recorded object (same device and
  inode, not a link) stands at its original place is recorded as `restored` and reported as
  skipped with "It was restored already": never `purged`, never counted as freed space.
