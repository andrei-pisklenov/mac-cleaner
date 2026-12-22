# Data Model: Deleting a quarantine entry for good never follows a link swapped in during the delete

No stored format changes. The manifest item's `state` and `reason`, the `purge` and `error` log
lines and the purge result keep the shapes of the
[guarded removal data model](../20261127-160314-guarded-removal/data-model.md).

## Delete request (purge to deleting process)

| Field | Type | Rule |
|---|---|---|
| `id` | number | Unique per deleter; the reply must carry it |
| `home` | string | The home folder, absolute: the only path the deleting process looks up |
| `homeDevice`, `homeInode` | number | `stat` of `home` right before the request |
| `steps` | string[] | The names from `home` down to the stored entry's folder (`<QUARANTINE_FOLDER>/<run>/items`, split into single components); at least one, each a single path component (no `/`, not `.` or `..`) |
| `name` | string | The stored entry's name in its folder (a single path component) |
| `device`, `inode` | number | `lstat` of the stored entry right before the request; never a link |

## Delete reply (deleting process to purge)

| Variant | Fields | Meaning |
|---|---|---|
| done | `{ id, ok: true }` | The walk finished with no problem |
| changed | `{ id, ok: false, kind: 'changed' }` | An identity check failed; the walk stopped the entry (spec FR-003) |
| problems | `{ id, ok: false, kind: 'problems', path, code, more }` | The walk finished but `1 + more` parts could not be deleted; `path` is the first one, relative to the stored entry, `code` its error code (spec FR-004) |

The purge trusts a reply only after `parseReply` has rebuilt it field by field (as the measuring
processes' replies).

## Purge outcome per item (unchanged states, new reasons)

| Delete outcome | Stored entry afterwards | Manifest item | Reason |
|---|---|---|---|
| done | gone | `purged` | none |
| done | still there (something new appeared) | `purge-incomplete` | "Could not delete it completely" |
| changed | still there | `purge-incomplete` | research.md 6, folder changed |
| changed, time limit or process stopped | gone | `purged` | that reason, on the item and its `purge` log line (spec FR-011) |
| problems | still there | `purge-incomplete` | research.md 6, could not delete |
| time limit | still there | `purge-incomplete` | "Deleting took longer than 10 minutes" |
| process could not start or ended | still there | `purge-incomplete` | "The deleting process stopped before it finished (…)" |
| refused before the request (today's checks) | unchanged | `purge-incomplete` | today's refusal text |

"Gone" is decided by `lstat` of the stored entry's path after the reply (ENOENT), as today's purge
decides an entry that is already gone.
