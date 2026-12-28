# Research: Home, one map of the disk

Measured on 2026-12-28 on macOS 27.3, Node 24.22.2, Electron 45.4.1, load average 15 to 18 on 11
cores. A read that never answers was made for real with a named pipe nobody writes to: opening it
blocks a thread of the process as a folder read held by macOS does.

## 1. What a blocked read does to a process

| Case | Result |
|---|---|
| Node, default 4 threads, 3 blocked reads | A healthy read still answers |
| Node, default 4 threads, 4 blocked reads | Every other file read of the process waits for ever |
| Node, 64 threads, 40 blocked reads | A healthy read answers at once |
| `process.exit()` with one or more blocked reads | The process does not end (stopped after 5 s) |
| `SIGKILL` with blocked reads | Ends in about 0.1 s |
| Electron utility process, 40 blocked reads, `kill()` or `SIGKILL` | Ends in about 10 ms; the app then quits normally |
| Tool started from an Electron utility process | Works |

A time limit around a promise is therefore not enough: the thread stays taken, four of them stop the
whole app, and the app cannot quit.

- **Decision**: rules, app list and map run in a **scan process** of their own, which can be killed.
  The main process of the app and of the command line does no scan reads.
- **Removal too**: before a removal the guard runs the item's rule again, with the same project walk,
  in the main process today. That could block the app in the same way, so this "find again" step runs
  in a scan process as well (`FindAgain` in `find-again.ts` is already a separate function). Only the
  last checks of each chosen item stay in the main process. They touch a folder that answered a moment
  before; a block there is unlikely, not impossible, and is not solved by this feature.
- **Stop**: the process is killed at once; Stop and quitting never wait for it to be gone. A tool the
  scan started (`docker system df`) ends by itself, as before this change.
- **Not verified**: a named pipe shows what blocked threads do. Whether a process whose folder read
  macOS itself holds up also ends at once on `SIGKILL` is not known; hence the line above.
- **Alternatives considered**: time limits in the main process (above); worker threads (they share
  the process's file threads and cannot be ended while a read blocks); a process per rule (46 starts
  and no shared project walk).

## 2. Limits inside the scan process

- **Decision**: all scan code reads the disk through one module, `reads.ts`, `realPath` included. A
  read's clock starts when a thread can have taken it, not when it is queued: the project walk queues
  tens of thousands of `lstat` calls, which would otherwise time out while only waiting their turn.
  Threads take reads in order, so with N threads only the N oldest open reads can be running.
- **No limit on reads at once.** It was tried and rejected: 19,950 `lstat` calls took 174 to 244 ms
  through a gate of 16 instead of 89 to 314 ms (4 threads), and 561 to 860 ms instead of 200 to
  282 ms (64 threads).
- **16 threads**, three runs of four rounds each for 19,950 `lstat` calls on a busy Mac:

  | Threads | Milliseconds |
  |---|---|
  | 4 (today) | 43 to 86 |
  | 8 | 62 to 111 |
  | 16 | 88 to 150 |
  | 32 | 105 to 183 |

  For 89,000 folders that is roughly 0.25 seconds more than today. It leaves room for 12 blocked
  reads; beyond that the rest of the scan is reported as not checked.
- **At 5 seconds** the process reports the folder it waits for; **at 20 seconds** it rejects the read
  with `ScanTimeoutError` and adds the folder to the scan's skip list. Later reads of it or below it
  fail at once. After 60 seconds of such waiting in one scan, the limit is 1 second.
- **Enforced by lint**: `node:fs` reads are not allowed in the scanner, rules, apps and measuring,
  except in `reads.ts` and `realpath.ts`. About 40 files change their import.
- **A swallowed time-out must not hide.** Rules and the app list have about 100 places that catch a
  failed read, and some take it as "not there". Such an answer can make an item look more removable:
  "this app is not installed", "no project uses this version". The evidence often lies outside the
  rule's own folders, so comparing folders is not enough. Instead `reads.ts` counts time-outs and hits
  on the skip list while a rule runs (rules run one after another). **Any hit makes the rule "not
  checked"**, unless the rule says that it handles this for each item itself. The shared project walk
  keeps its own mark, which every rule that uses it inherits.
- **Not verified**: whether a healthy read stays below 20 seconds at the load of the stuck scan (45
  to 98). A false time-out only costs a "not checked". Time in
  which the scan process itself did not run (the Mac slept) is not counted.

## 3. Measuring processes

Measuring one tree of 17,622 entries, five interleaved runs, milliseconds:

| Threads, reads at once | Runs | Median |
|---|---|---|
| 8, 32 (today) | 149 203 89 130 201 | 149 |
| 64, 16 | 184 212 146 183 202 | 184 |
| 64, 8 | 290 188 213 226 213 | 213 |
| 64, 32 | 217 274 204 276 289 | 274 |

The Mac was busy, so only the direction counts: more threads do not help and probably cost speed.

- **Decision**: measuring processes keep 8 threads and 32 reads. One timer per process checks the
  running reads (a timer per read would cost too much with millions). Only the 8 oldest reads can be
  the blocked ones, because threads take reads in order; the others are only waiting.
- When a read times out, the measurement fails: the item would not be offered anyway, so its size is not
  needed. The scan kills that process and skips the folder.
- What a measuring process could not read is measured again in the scan process, except such a folder,
  which would block again. For the map this is switched off: most system folders have unreadable parts,
  so nearly everything would be walked twice.
- A forked measuring process ends itself with `SIGKILL` when its parent goes, not `process.exit()`,
  which a blocked read would hold up.
- Only Electron's main process can start utility processes, so in the app the scan process asks for
  measuring processes and the main process passes the messages on. The command line's scan process
  forks them itself.

## 4. Keeping the fast second walk

The project walk is reused by the next scan and by the check right before a removal (scanner SC-006:
0.55 s instead of 6.3 s). It lives in memory, which a killed process loses.

- **Decision**: at the end the scan process hands the walk to the main process as text. Main keeps
  them unread and gives them to the next scan process, also for "find again" before a removal.
- **Cost**, measured with 89,000 made-up folders: 19 MB, 141 ms to write, 591 ms to read. Main never
  reads them, so the window does not stall. A repeated walk then takes about 0.55 s (today) + 0.6 s
  (reading) + 0.25 s (more threads) = about 1.4 s instead of 0.55 s. Still far below the 6.3 s of a
  first walk, but slower: scanner SC-006 is restated with the measured value in the first pull request.
- After a stopped scan the previous walk stays.
- **Measured with the finished code** (T001; a fake home with 60 projects and about 23,000 folders,
  8 rules, load 12 to 21, milliseconds; both versions gave the same 60 items and bytes):

  | | First scan | Later scans |
  |---|---|---|
  | Before, run 1 (too busy to show the reuse) | 2450 | 2376 2489 2386 |
  | Before, run 2 | 2810 | 1007 807 788 |
  | After, run 1 | 2833 | 1328 1371 1196 |
  | After, run 2 | 2881 | 1182 1360 1256 |

  A first scan is about as fast; a later one takes about 0.4 seconds more.

## 5. The map's walk

- **Decision**: a new walk, `measureMap`, cut into pieces: each folder two levels below the home
  folder, and each top folder of the other places. The pieces run in the existing measuring
  processes. A blocked piece is measured again alone, not the whole map.
- Hard-linked files are counted once across pieces: each piece returns its files with links it did
  not see, and the scan process removes the doubles.
- `measureTree` (Large folders) stays as it is, but runs in a scan process too, so that its Stop and
  limits work the same.
- **Speed**: Large folders walked 488 GB in 4.4 to 5.6 minutes in one process. Several processes
  should be faster; this is not measured yet, and the 2 minutes for temporary files come on top.
- **The deny-list outside the home folder**: Large folders skips the full deny-list check for folders
  more than 3 levels away from the home folder. Seen from there, `/Library/Keychains` is 4 levels away
  and `/private/var/db` 5, so with that shortcut the walk would enter both. `measureMap` therefore runs
  the full check (`walkAccess`) for every folder outside the home folder. Tests cover both paths; a
  fixture's stand-in for `/` is translated back first, or the entries would not match.
- **System data**, sized read only as a normal user:

  | Folder | Size | Refused | Time |
  |---|---|---|---|
  | `/Library` | 16.4 GB | 19 | 5 s |
  | `/opt/homebrew` | 1.8 GB | 0 | not timed |
  | `/private/var/vm` | 2.1 GB | 0 | under 1 s |
  | `/private/var/log` | 0.1 GB | 0 | under 1 s |
  | `/private/var/folders` | not known | not known | stopped after more than 4 minutes |

  `/private/var/folders` (temporary files) was also being read by another program at the time. It is
  measured last, with a budget of 2 minutes; after that its size so far shows as a lower bound.

## 6. Which group a file belongs to

One pure function, `groupOf(path, flags)`, decides by location and folder names. First match wins:

| # | Group | What matches |
|---|---|---|
| 1 | Trash | `~/.Trash` (size from the existing Trash reading) |
| 2 | Quarantine | Mac Cleaner's own number; the folder is never walked |
| 3 | `node_modules` | A folder of that name outside `~/Library`, `~/Applications` and top-level dot-folders |
| 4 | Docker | Docker Desktop's container and group container, `~/.docker` |
| 5 | AI models | The folders of the Ollama, Hugging Face and LM Studio rules |
| 6 | Games | `~/Library/Application Support/Steam`; parts are `steamapps/common/*` |
| 7 | Developer caches and tools | The folders the developer rules speak for, `~/Library/Developer`, `/opt/homebrew`, tool dot-folders |
| 8 | Applications | `/Applications`, `~/Applications`, and in `~/Library`: Application Support, Containers, Group Containers |
| 9 | Other caches | `~/Library/Caches`, `~/.cache` |
| 10 | Projects | A folder with a `.git` entry, and everything in it |
| 11 | Pictures; Music and movies; Documents and downloads | The home folder's own folders of these names, and photo or music libraries |
| 12 | System data | `/Library`, `/private/var` |
| 13 | Other files | Everything else in the home folder |

- **Projects** was added to the spec here: without it, source code, build output and git history of
  every project would be "Other files", often one of the largest rows.
- A `.git` **file** marks a worktree or submodule; the existing `gitInfoOf` tells them apart, once per
  repository.

## 7. Counting each byte once

- **Decision**: main turns each scan into **claims**: finding or app part, kind, group and bytes. In
  the order Safe, Needs review, Unused apps, a folder inside an already claimed one adds nothing, and
  a folder around claimed ones adds only the rest. Report-only, hidden and counted-elsewhere items
  make no claim, nor do app parts marked as holding data (Docker's disk).
- Tool items without a path (Docker images) get their group from a small table by rule. A group's
  claims are capped at the group's size.
- The window adds the claims up itself, leaving out what was removed since. So cards and bars follow
  a removal at once, and the "unused after N days" slider works without a new scan.
- Not measured is worked out in the window from the current used space, so it always agrees with the
  sidebar; with an old map, what changed since shows there.

## 8. Keeping the map

- **Decision**: `disk-map.json` in the app's own data folder, written and read with core's checked
  data-files helper, like `large-folders.json`. Every field is checked on load; anything wrong means
  "no earlier map". Parts are names only ("Stellaris"), without a path.
- After a removal, restore or purge the main process adjusts the kept map's groups. The window's own
  list of removed items is emptied by every new scan and by a restart, so without this an old map would
  count removed files again.
