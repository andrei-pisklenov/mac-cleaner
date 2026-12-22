# Research: checked moves

Every experiment ran on fake homes in the temporary folder (scripts in the session scratchpad,
`checked-moves/`), with Node 24.22 on macOS 27 (APFS). None touched the real home folder.

## R1. Is there a pure TypeScript "rename relative to an open folder"?

**Decision**: no; build on the current folder and on `..`.

**Findings**:
- Node 24 has no `renameat`, `openat` or `fs.*At` call, and no FFI (`node:ffi` is not a built-in:
  `ERR_UNKNOWN_BUILTIN_MODULE`). The constitution forbids native modules and the brief forbids
  shipped binaries.
- `/dev/fd/<fd>/<name>` does not reach into an open folder on macOS: `stat('/dev/fd/N')` answers for
  the folder, but `lstat` and `rename` on `/dev/fd/N/x` fail with `ENOENT` (e1-primitives.mjs, E1).
- `/.vol/<dev>/<ino>/<name>` paths were not used here. They were later proven to pin a folder by
  identity by the data-files work (specs/20261221-122204-data-files-no-links/research.md: 0
  redirects through `/.vol` in a rename race where plain paths were redirected; Apple QA1113). A
  single rename between two `/.vol`-pinned folders would replace the two steps and the staging
  name; that change is left as a decision for the owner (it needs its own review).
- A system tool (`/bin/mv`) calls `rename` with paths: the same flaw.

**Alternatives considered**: a native addon or a small helper binary (`renameatx_np`): ruled out by
the constitution ("No native Node modules") and by the brief ("no native code, no binaries").

## R2. What does the current folder pin, and where does `..` lead?

**Decision**: a name relative to the current folder is looked up in that folder, whatever happens
to the path above it (the delete walk's foundation, purge spec research). `..` leads to the
folder's real parent, never through a link.

**Finding** (E2): with the current folder in `A/P`, `A` was moved to `other/A2` and a link to
`other` put at `A`'s old name. `rename('item', '../tmp-up')` put the item in `other/A2/tmp-up`,
the real parent, not in `other/` where the link at the old path points.

**Consequence**: from a confirmed folder, `name` and `../../name` are both free of any link above.
A path that goes down by name through folders not confirmed at that moment is not.

## R3. One step or two? (prototype, proto.mjs and race.mjs)

**Decision**: two steps through the deepest folder shared by both ends: first from the confirmed
source folder to `<..×k>/<staging>`, then, from the confirmed destination folder, from
`<..×m>/<staging>` to the destination name. Both renames use only the current folder, `..` and a
final name.

**Evidence** (300 attempts each, a Python process swapping a folder and a link with
`renamex_np(RENAME_SWAP)` as in the reviewer's swapper):

| Design | Attack | Protected objects moved | Items planted in the protected folder | Outcomes |
|---|---|---|---|---|
| one step (cwd = source folder, destination by `..` then names) | source folder swapped | 0 | 0 | moved 170, refused 130 |
| one step | run's `items` swapped | 0 | **132** | moved 300 |
| two steps | source folder swapped | 0 | 0 | moved 127, refused 173 |
| two steps | run's `items` swapped | 0 | 0 | moved 100, refused 175, put back 25 |

Pinning only the source end fixes the reviewer's finding but leaves the quarantine side open: the
names from the shared folder down to `items` are looked up again, so a swapped `items` plants the
user's item in the protected folder in 132 of 300 attempts. With two steps, no name below a
folder confirmed at that moment is looked up.

**Alternatives considered**:
- One step with a random destination name and an after-check: still plants (only the name
  changes), and the item is lost where the link pointed.
- Two cooperating processes (one parked in each end's folder): the same guarantee, but two
  processes per move and a protocol between them; re-entering an end by name from the home folder,
  with every folder confirmed again, gives the same result with one process.
- Moving the quarantine into a protected place: Mac Cleaner has no container of its own; out of
  scope (F3 is another agent's finding).

## R4. What a rename does to something standing at its destination (E3, E5, E6)

| Source | Destination | Result |
|---|---|---|
| file | file | replaced |
| file | folder | `EISDIR` |
| file | link | the link is replaced (not followed) |
| folder | file | `ENOTDIR` |
| folder | empty folder | replaced |
| folder | folder with content | `ENOTEMPTY` |
| folder | link | `ENOTDIR` |

`link()` and `mkdir()` refuse any existing name, also a link that points nowhere (`EEXIST`).

**Decision**: every step checks with `lstat` right before its rename that nothing stands at the
destination name, inside a confirmed folder, with only synchronous calls in between. What can
appear in that instant is replaced only when it is a file, a link or an empty folder put there in
that instant; on the quarantine side that is only another program's entry in the run's own folder,
on the restore side only something put at the original place in that instant. This is not wider
than today's window (today the same check runs by full path). Exclusive placement with `link()`
(files) or an `mkdir` placeholder (folders) was considered; it adds a second name or folder that
must be cleaned up after a crash, for an instant no user action can hit. Documented in the spec's
edge cases.

## R5. Staging name

**Decision**: fixed names, `.MacCleaner-moving-<run>-<n>` (removal) and
`.MacCleaner-restoring-<run>-<n>` (restore), in the deepest shared folder. Something standing
there refuses the move (`lstat` first). The name lets the app (FR-007) and the user find an item
left there if the process stops between the two steps. A random name would not stop another
program that watches the folder, and would make the item harder to find.

## R6. The move's process

**Decision**: the deleting process of the purge (delete-protocol.ts: `fork` in the command line
and tests, Electron's utility process in the app) also serves move requests, tagged `op: 'move'`.
The walk lives in `removal/move-walk.ts`, synchronous only, with test hooks like the delete walk.
The app's `deleteWorker.ts` and `deleteProcess.ts` stay unchanged (they pass messages through), so
packaging and `smoke:packaged` already cover the new request. One process serves a whole removal
or restore call; each move has a one-minute limit (a move is a handful of system calls).

## R7. The Trash

**Decision**: keep Finder's move (`shell.trashItem`, Put Back). Narrow and detect:
- Right before it, synchronously: `realpathSync.native(dirname) === dirname` and `lstatSync` of
  the item equal to the checked object. No `await` between the check and the call to Finder.
- After a reported success: the checked object must be gone from its place, the folder must still
  resolve to itself, and when `~/.Trash` can be read and the item is on the home folder's volume,
  `~/.Trash` must hold an entry with the checked device and inode (Finder renames on a name clash
  but keeps the object). Otherwise: failed, with a reason that sends the user to the Trash.

**What cannot be pinned**: Finder looks the path up itself, after the check. A swap in that instant
moves another object to the Trash. Finder records where it came from, so Put Back works, and
nothing is deleted; the after-check reports it. Closing it fully means the app's own checked move
into `~/.Trash` (no Put Back): a decision for the owner, listed in the report and SECURITY.md.

**Alternatives considered**: quarantine first, then trash from there: `trashItem` still takes a
path through the quarantine's folders, which another program can swap, so it pins nothing.
