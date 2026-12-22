# Data Model: Restore never moves aside, and results say what really happened

The manifest format stays version 1 and the guarded removal
[data model](../20261127-160314-guarded-removal/data-model.md) still describes it. What changes is
how the fields are written and read. Two vocabularies stay apart: the manifest item's `state`
(what the run folder holds) and the removal result's `status` (what the user is told).

## Manifest item (changes only)

| Field | Change |
|---|---|
| `origin` | New runs only write `removal`. `replaced-on-restore` is still read and validated for older runs; such items take part in a restore only when named by number (CLI) or ticked by their own box (Quarantine page). |
| `state` | `failed` keeps meaning "never moved" (shown as "Not moved") and carries the reason; it is written for every item refused before or at its move, now reported as result status `skipped`. |
| `device`, `inode`, `kind`, `bytes`, `list`, `reason` | For a swapped object whose put-back failed (FR-012): the stored object's device, inode and kind, `bytes` its allocated size measured in the quarantine (a lower bound when parts cannot be read; 0 when it cannot be measured, and the reason then ends with "; its size is unknown"), `list` `review`, `state` `moved`, `movedAt` set, reason "Not the item that was checked; it is in Quarantine because it could not be put back". `findingId`, `ruleId`, `title`, `originalPath`, `origin` (`removal`) and `group` stay. |

### States (manifest)

```text
pending --move ok--> moved --restore--> restored
   |                   |
   +--refused / never moved--> failed            (result: skipped)
   +--swapped, put back--> failed                (result: skipped)
   +--swapped, put-back failed--> moved, review  (result: failed; record describes the stored object)
   +--swapped link, put-back failed--> failed    (result: failed; never restored or purged)
                       moved --purge ok--> purged
                       moved --purge fails--> purge-incomplete
                       moved --purge finds it back at its place--> restored   ("It was restored already")
```

A restore never adds items to a manifest any more.

## Item outcome (removal result `status`)

| Status | When |
|---|---|
| `moved`, `trashed`, `deleted` | Unchanged |
| `skipped` | The item never left its place: a re-check or request check refused it, open files, every refusal right before the move, an error from the move with the item still in place as the same object, a swapped object that was put back, a Trash move that returned or threw with the item still in place, every item of a request aborted as a whole (journal or Trash log line not written, no open-files list) |
| `failed` | Something may be gone or misplaced: a delete for good left partly deleted, a tool command that ended with an error or timed out, a swapped object that could not be put back, an item no longer at its place as the same object after a move error |

`aborted` on the request: unchanged, plus the Trash log failure.

## Restore result

| Field | Change |
|---|---|
| `restored` | Unchanged |
| `replaced` | Removed from core's `RestoreResult`; the CLI's `mac-cleaner.restore` JSON keeps `replaced: []` |
| `skipped` | Adds "Something now stands at its original place (~/…); move it away, then restore again." as a `skip` log line (no longer an `error` line) |

## Quarantine page ticks (window only)

- `choicesOf(run)`: unchanged, every item that can be ticked (`moved` or `purge-incomplete`).
- New: the keys a bulk tick covers (run tick, group tick, Select all) are `choicesOf` without
  items whose `origin` is `replaced-on-restore`.

## Action log

No new events or fields. Restore stops writing `replaced` lines (History keeps its label for
older lines). Per removal item: one `skip` line for `skipped`, one `error` line for `failed`.
