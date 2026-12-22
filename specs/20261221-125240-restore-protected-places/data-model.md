# Data model: restore and protected places; deletes that deleted nothing

## Protected place (protected-places.ts)

| Field | Meaning |
|---|---|
| `folder` | Relative to the home folder, e.g. `Library/Containers` |
| `kind` | `data` (app and system data) or `own` (Desktop, Documents, Downloads) |

## Restore shape

| Field | Meaning |
|---|---|
| `ruleIds` | The rules (and `apps/remove-app`) whose items may go back there |
| `folder` | The protected data place, or the folder inside it, the items lie directly in |

## Delete answer (delete-walk.ts reply)

`{ ok: true }` | `{ ok: false, kind: 'changed', deleted }` | `{ ok: false, kind: 'problems', path, code, more, deleted }`,
with `deleted` a whole number, 0 or more. Before any request the process sends `{ ready: true }` once;
a request is sent only after it. On the caller's side `DeleteOutcome` gains
`nothingDeleted: true` for `deleted === 0` and for a process that could not start.

## Item states after a purge

| Delete | State | Restorable | Reason |
|---|---|---|---|
| done | `purged` | no | as today |
| deleted nothing (FR-006) | `moved` (unchanged) | yes | "Not deleted for good: <reason>; it is still in Quarantine" |
| deleted something, or unknown (FR-007) | `purge-incomplete` | no | as today |

## Stored name (re-review 2)

`ManifestItem.storedName` (optional): the stored entry's name in the run's `items` folder when it
is not `n`, only of the form `.MacCleaner-held-<16 hex>`; any other value makes the run untrusted.
When the recorded entry does not hold the recorded object, restore and purge (`adoptStored` in
moves.ts) take `<n>` or the held-form name that does, and record it. A right record is kept; the
`items` folder is read at most once per call (held names indexed by device and inode), never through a link.

## Restore confirmation (review A fixes)

| Field | Meaning |
|---|---|
| `n` | The item's number in the run |
| `token` | sha256 of (run, n, original place, stored device, stored inode) when the question showed it |

The main process keeps the tokens of the last question per run (one restore, ten minutes) and maps
the window's confirmed numbers to them; core restores a protected item only when its record still
gives the same token.
