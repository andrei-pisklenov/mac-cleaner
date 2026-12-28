# Contract: the scan process

One process per scan, Large folders walk or "find again" before a removal. Both sides check every message field by field, as the
measuring protocol does.

## To the scan process

| Message | Content |
|---|---|
| `start` | Job (`scan` or `find-again` with rule IDs, `app-again`, `tree`; `map` comes with story 2), home, user ID, environment, display locale, time of the scan, thresholds, app folders, Caskroom folders, system root, isolation flags, the last project walk as text or null |
| `worker-message`, `worker-exit` | App only: what a measuring process answered, by number |

## From the scan process

| Message | Content |
|---|---|
| `progress` | Scan progress |
| `waiting` | Folder waited for, or null when it answered |
| `worker-start`, `worker-send`, `worker-kill` | App only: requests for measuring processes, by number |
| `done` | The job's result and the new project walk as text |
| `failed` | Message; the main process replaces the home folder with `~` |

## Rules and tests

Rules contain functions and cannot be sent: the process loads the project's rules itself, and the
smoke test's custom rule on a fixture home (`isolated`). Unit tests that bring their own rules use the same
runner in the same process, through one interface (`ScanRunner`).

## Guarantees

- The parent settles a stopped job within 1 second, whatever the process does.
- A process that ends without `done` or `failed` fails the job; earlier results stay.
- The parent kills the process and its measuring processes when the job ends, and never waits for
  them to be gone.
- `find-again` answers with each rule's outcome and its checked folders, so the guard does not walk
  again to find them.
- The parent does not read the project walk; it only stores it.
- The process gets paths only from the parent, never from the window, and changes nothing on disk.

## Measuring process (extended)

- Request: adds `limitMs`, the limit now in force. Story 2 adds the kind `map-piece`.
- New message `waiting`: the folder waited for, or null.
- A folder that did not answer ends the measurement with the code `ETIMEDOUT` and its `path`. The
  parent kills the process, skips the folder and drops the item. It is not measured again.
