# Data Model: Mac Cleaner never follows a link in its own data folders

No file format changes. What changes is how each place is reached and what it must be.

## Data folders

| Folder (below home) | Who writes | Must be |
|---|---|---|
| `Library`, `Library/Application Support`, `Library/Logs` | macOS | plain folders (not links), any owner |
| `Library/Application Support/MacCleaner` and below (`Quarantine`, `<runId>`, `items`, `cli-plans`) | app, CLI | plain folders of the user's; created 0700, one level at a time |
| `Library/Application Support/Mac Cleaner` | app (settings, walk count), Chromium | plain folder of the user's; checked before Electron uses it |
| `Library/Logs/MacCleaner` | app, CLI | plain folder of the user's |

## Data files

| File | Written how | Read by | On a refused read |
|---|---|---|---|
| `Mac Cleaner/settings.json` | whole (temp + rename) | app start, CLI exclusions | app: defaults and no exclusions; CLI: exclusions unreadable, `remove` removes nothing |
| `Mac Cleaner/large-folders.json` | whole (was in place) | Large folders | no estimate |
| `Logs/MacCleaner/actions.jsonl` | append | History, statistics | no entries |
| `Quarantine/<runId>/manifest.json` | whole | Quarantine, purge, restore | run unrecorded (never purged automatically) |
| `Quarantine/<runId>/.lock` | new file only | purge, restore | left over (removed as an entry, never followed) |
| `cli-plans/<code>.json` | whole (was in place) | `remove` | plan cannot be read |
| `cli-plans/<code>.used` | new file only | — | — |
| `<name>.<hex>.tmp` | new file only, renamed or taken back | never | — |

## Validation rules (every operation)

1. The path contains a data folder as whole components; the home folder in front `stat`s as a
   folder, and `/.vol/<dev>/<ino>` of it is the same folder.
2. Each name below the home folder: one component, `lstat` through the parent's `/.vol` path is a
   folder, not a link; from the data folder on, owned by the user.
3. A data file opened with `O_NOFOLLOW|O_NONBLOCK`; `fstat`: regular file, owned by the user,
   `nlink === 1`.
4. A whole-file write: the old name is absent or passes rule 3 by `lstat`; the new temp name is
   created with `O_EXCL`.

## Refusal

`DataPlaceRefused` (an `Error`): `place` (the place with `~`), message per FR-006:
"`<place>` is a link, or not a plain file of yours (or folder). Mac Cleaner never follows links in
its own data folders. Move it away in Finder, then try again."
