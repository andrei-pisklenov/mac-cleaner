# Research: Deleting a quarantine entry for good never follows a link swapped in during the delete

All experiments ran on macOS 27.3 (build 26C62), APFS, Node 24, in folders made by
`tempfile.mkdtemp()` in the temporary folder (`/var/folders/…/T/`), never in a home folder.

## The race harness

A tree of 3,000 folders (`tree/s0` … `tree/s2999`, 20 small files each) and a victim folder with
200 files, both in a new temporary folder. The deleter under test starts on `tree`; 10 to 200 ms
later a second process goes through `s0` … `s2999` and, for each one that still exists, renames it
into a third folder and puts a symbolic link to the victim folder in its place. The count of victim
files afterwards shows whether the deleter followed a link. Every deleter also ran once without the
swaps (control): all 200 victim files stayed and the tree was gone.

| Deleter | Runs with swaps | Victim files left (of 200) |
|---|---|---|
| `/bin/rm -rf -- tree` | 7 (delays 50, 50, 10, 30, 50, 100, 200 ms) | 0, 0, 0, 0, 0, 200, 0 |
| Node 24 `fs.promises.rm(tree, { recursive: true })` (today's purge) | 6 (delays 50, 10, 30, 50, 100, 200 ms) | 0, 0, 0, 0, 0, 200 |
| `/usr/bin/perl` 5.34, `File::Path::remove_tree` 2.18 | 6 (same delays) | 200 in every run (it stopped with "directory changed") |
| Prototype of the walk below (Node 24, `process.chdir`) | 5 (delays 10, 30, 50, 100, 200 ms) | 200 in every run (it stopped with "parent changed") |

## 1. Why not `/bin/rm -rf`, and why today's `rm` is not safe

- **Decision**: neither. Both follow a folder swapped for a link during the delete.
- **Evidence**: the harness above. Apple's `rm` (`file_cmds`, `rm/rm.c`) walks with
  `fts_open(argv, FTS_PHYSICAL | FTS_NOSTAT, …)` and deletes each entry by its `fts_accpath`
  relative to the folder fts changed into; `FTS_NOCHDIR` is not set. `man rm`: "The rm utility
  removes symbolic links, not the files referenced by the links", which holds for a link that is
  already there when fts looks at it. Apple's fts (`Libc`, `gen/fts.c`, derived from OpenBSD
  fts 1.51) opens each folder in `open_directory` with `O_RDONLY | O_NONBLOCK | O_DIRECTORY |
  O_CLOEXEC`, without `O_NOFOLLOW`, and in `fts_safe_changedir` the comparison of the opened
  folder's device and inode with the ones fts saw is inside `#if 0`, with a comment that it broke
  descending into automounts. fts looks at all entries of a folder when it lists the folder and
  enters each child much later, so a child swapped for a link in between is opened through the
  link, listed and emptied. `man fts` (BUGS) adds that fts turns on `FTS_NOCHDIR` (walking by full
  path) when it cannot open the current folder. (The source facts were read through a summarising
  fetch of the published source; the harness result is the primary evidence.)
- Node's `rm` (its JavaScript rimraf) `lstat`s a child, tries `rmdir`, and on ENOTEMPTY lists and
  descends by joined path: the same window, narrower, still hit in 5 of 6 runs (rm: 6 of 7).
- **Alternatives considered**: `rm -x` (only mount points), `-P` (secure overwrite through
  `removefile`, no effect on links), `/usr/bin/find -delete` (the same fts).

## 2. The walk: confirm where it stands after every step

- **Decision**: Mac Cleaner's own walk in a process of its own, for the stored entry `name` in its
  `items` folder, reached from the home folder:
  1. `chdir(home)` by absolute path (the only path lookup; a user cannot rename their own home
     folder); `stat('.')` must be the identity the purge saw for it. Then for each name down to
     `items` (the quarantine folder's components, the run, `items`): `lstat` it (a plain folder on
     the same volume, not a link), `chdir` into it, and `stat('.')` must equal that `lstat`.
     (The first version started with `chdir(<absolute path of items>)` and compared identities the
     purge took by path after its real-path check; a run folder swapped for a link between the two
     sent the delete to `<target>/items/<n>`: final review M1.)
  2. `lstat(name)` must be the device and inode the purge saw for the entry. A file or link:
     `unlink(name)`, done.
  3. A folder `D` with identity `d`, entered from a confirmed folder with identity `p`:
     `chdir(name)`; `stat('.')` must equal `d`; otherwise stop. List `.` with each entry's type; a
     folder (or an entry of unknown type) is `lstat`ed and, if it is a folder on the entry's
     volume, walked the same way (step 3), a folder on another volume is noted (EXDEV) and left;
     anything else is `unlink`ed by name. Then `chdir('..')`; `stat('.')` must equal `p`;
     otherwise stop. Then `rmdir(name)`. The walk keeps its folders on a list of its own, not on
     the call stack, so depth has no limit: 5,000 levels were deleted by hand (temp folder; macOS
     itself takes about 80 s to build or delete a tree that deep, so the unit test uses 300).
  4. A `chdir` that fails is followed by `stat('.')`, which must still be the folder the walk
     stood in; otherwise it stops (it does not rely on how `process.chdir` reports errors).
- **Rationale**: `chdir` follows a link, so the walk may stand for a moment in a folder it did not
  look at; it lists and deletes nothing there before `stat('.')` has confirmed the folder, and it
  stops the entry on a mismatch without another step. Names are resolved by the kernel against the
  process's current folder (a reference to the folder, not a path), so renaming or swapping any
  folder above cannot redirect them; the walk's way back up is confirmed the same way. `unlink` on
  a name swapped for a link removes the link; on a name swapped for a folder it fails (EPERM);
  `rmdir` on a link fails (ENOTDIR). No path grows with depth, so `PATH_MAX` does not apply.
- **Why a process of its own**: `process.chdir` changes the folder of the whole process; in the
  app's main process or the CLI it would change every relative path elsewhere, and Node's worker
  threads cannot call it. A child process per purge call keeps it apart and is killed at the time
  limit.
- **Volumes**: a stored entry gets into the quarantine with one `rename`, which fails across
  volumes, so every legitimate part of it is on the entry's volume; a folder with another device
  was mounted later (a disk image or share mounted on a folder the attacker owns) and is never
  entered, like `rm -x`.
- **Tests that can fail**: the race through the forked process shows the walk is safe against one
  swapper, but a final review found it never hit the check after entering. Two in-process tests
  add a worker thread that keeps flipping every folder between itself and a link to the outside
  folder, which holds files named like the entry's folders: one with empty folders and a hook that
  waits a millisecond between the walk's look at a folder and its `chdir` (aimed at the check after
  entering), one with folders full of files parked in the outside folder (aimed at the way up).
  Removing the check after entering failed the first in 5 of 5 rounds, removing the way-up check
  the second in 5 of 5; the real walk passed 10 of 10. The re-review found the checks on the way
  down, the three volume checks and the check after a failed `chdir` still untested; test-only
  hooks now reach each of them (a swap between the look at a folder above the entry and the
  `chdir`, a reported device, a `chdir` that moves and then fails), and each test fails when its
  check is removed (altered copies, tasks T025 to T027).
- **Stop or go on**: a part that cannot be deleted (EACCES, EPERM, a folder that cannot be listed
  or entered) is passed over and counted, and the walk goes on with its siblings, as `rm -rf`
  does; only an identity mismatch stops the entry, since after one the walk no longer knows where
  it stands.
- **Alternatives considered**: re-`lstat` before each step in the main process (narrows the
  window, does not close it: the review's "cheaper mitigation"); moving the entry to a private
  place first (any user process can write every place the user can).

## 3. Why not perl or a native helper

- **perl `File::Path::remove_tree`**: it passed the harness, because it does what step 2 does:
  its source (`perldoc -m File::Path`, 2.18) `lstat`s a folder before `chdir`, `stat`s it after,
  and aborts with "directory … changed before chdir" on a mismatch (the harness runs ended with
  that message). Rejected: Apple's macOS Catalina 10.15 release notes deprecate the scripting
  runtimes it ships (Python, Ruby, Perl) and say future macOS versions will not include them by
  default (recalled, the page could not be fetched here; perl 5.34 is still in `/usr/bin` on macOS
  27.3), so the purge could break on an update; and `remove_tree` changes permissions (`chmod`,
  `fchmod`) to delete what it cannot, which Mac Cleaner does not want.
- **A native helper** (`openat(O_DIRECTORY | O_NOFOLLOW)`, `fdopendir`, `unlinkat`): the cleanest
  primitive and the review's first suggestion. Rejected by the constitution: "No native Node
  modules" and "No binaries are published"; a helper compiled at build time would also need the
  Xcode tools on every user's Mac.
- **Node APIs**: Node has no `openat`, `unlinkat`, `fchdir` or `fdopendir`; `fs.opendir` opens by
  path. The walk above needs none of them.

## 4. Starting the process

- **Decision**: copy the measuring processes: `fork` of a TypeScript entry in core for the CLI and
  tests (Node 24 strips the types), `utilityProcess.fork` of a built entry in the app. The app
  sets its spawner once at start (`setDeleteProcess`), before any purge; core's default is the
  fork. Both get an empty environment (`env: {}`), no flags (`execArgv: []`), no standard input or
  output. The utility process stays the app's responsibility for macOS privacy (no disclaim), so
  the app's Full Disk Access covers the quarantine as before.
- **Rationale**: the packaged app's `runAsNode` fuse is off, so it cannot fork itself as Node;
  `utilityProcess` is how the scanner already does it, and the smoke run checks that it works
  packaged.
- **One process per purge call**: `purgeItems` opens one deleter, sends one request per item and
  closes it at the end; starting costs about 50 to 100 ms, so a process per item would make a
  purge of many items slow.
- **Time limit**: 10 minutes per entry (spec FR-005); at the limit the process is killed, the item
  is partly deleted, and the next item starts a new process.

## 5. Speed (SC-004)

On the same Mac, under a load average of about 7 (other builds running), 20,000 files in 1,000
folders took 4.85 s with the walk through the forked process and 4.83 s with `/bin/rm -rf`: the
time is the file system's `unlink`, not the walk. The walk uses the listing's entry types
(`readdirSync` with `withFileTypes`) and `lstat`s only folders (and entries of unknown type), for
the identity it checks after entering them. The unit test compares the walk with Node's `rm` on an
equal tree, so a busy machine slows both.

## 6. Reasons

- A folder changed: "A folder inside changed while it was being deleted (another program may have
  swapped in a link)".
- Parts that could not be deleted: "Could not delete <path inside the entry> (<error code>)",
  with " and <n> more" when there were more; the path is relative to the stored entry, so the
  reason holds no absolute path. (Today's reason was Node's message with the absolute path.)
- The time limit: "Deleting took longer than 10 minutes" (the configured limit; 10 minutes in the app
  and the command line).
- The walk finished but the stored entry is still there (something new appeared in it): "Could not
  delete it completely".
- The process could not start or ended early: "The deleting process stopped before it finished
  (<signal or code>)".
