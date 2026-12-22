# Data model: checked moves

No stored format changes: the run's `manifest.json` and `actions.jsonl` keep their fields. What
changes is what a move reports and how a removal records an object that is not the item.

## Checked move (one request to the move's process)

| Field | Meaning | Rules |
|---|---|---|
| `home`, `homeDevice`, `homeInode` | The home folder and its identity | absolute; the only path the process looks up |
| `from.steps`, `from.name` | Names from the home folder down to the item's folder, and the item's name there | each a plain name (no `/`, not `.` or `..`, not empty) |
| `to.steps`, `to.name` | The same for the destination folder and name | as above |
| `to.create` | How many of the last `to.steps` may be created when missing (restore; 0 for removal) | never the shared folder or above |
| `shared` | How many leading steps both ends share: the staging folder | `from.steps[i] === to.steps[i]` for every `i < shared` |
| `staging` | The staging name in the shared folder | `.MacCleaner-moving-<run>-<n>` or `.MacCleaner-restoring-<run>-<n>` |
| `device`, `inode` | The checked object | the object the guard or restore checked |

## Move outcome (what the caller gets)

| Status | Where the item is | Removal records | Restore records |
|---|---|---|---|
| `moved` | at the destination | state `moved` (as today) | state `restored` (as today) |
| `refused` | at its place; nothing moved | state `failed`, result `skipped` with the reason | `skip` line, item stays `moved` |
| `put-back` | at its place; it moved and was moved back | state `failed`, result `skipped` with the reason | `skip` line |
| `stranded` (`other: false`) | at the staging name (`where`) | state `failed`, result `failed`, reason names the place | result skipped, `error` line naming the place |
| `stranded` (`other: true`) | unknown; another object is at `where` (moved out to a fresh `.MacCleaner-other-<random>` name in the shared folder; or, when that could not be done, the destination or the item's place) | at the destination: state `failed` with FR-008's reason (never restored or purged); elsewhere: state `failed`, result `failed` | `error` line naming the place |

State transitions of a removal's item: `pending` → `moved` | `failed`. The restorable "stranded"
record (state `moved`, list `review`, FR-012 of restore safety) is no longer written; records that
older versions wrote keep working as before.
