# Research: Mac Cleaner never follows a link in its own data folders

All experiments ran on macOS 27.3 with Node 24.22.2 in temporary folders (scripts in the session
scratchpad, `harden-b/`), never on the real home.

## R1 - How to keep a swapped parent folder from redirecting a write

**Decision**: reach each folder once by a name-by-name walk, then address it only by identity:
`/.vol/<st_dev>/<st_ino>/<name>`. Every later open, mkdir, rename, unlink, rmdir and listing in
that folder goes through that path.

**Rationale**:
- `O_NOFOLLOW` stops a link only at the last name; every folder above is still looked up by path,
  and `rename(2)` looks the source and the target up separately. Experiment `race2.mjs`: a
  victim writes a temp file and renames it over `settings.json` in its folder while a racer swaps
  that folder with a link to a "protected" folder that holds `settings.json` (`renamex_np`
  `RENAME_SWAP`, as the review's `swapper.py`). By absolute path: 23 protected files replaced in
  3,633 renames (an earlier run: 6 in 3,526). Through `/.vol`: 0 replaced and 0 other names
  created in 20,000 renames, and no write failed (the swap no longer matters).
- `/.vol` works without privileges for open, mkdir, rename and readdir, on Node 24 and inside
  Electron 45's Node (`ELECTRON_RUN_AS_NODE=1`), on APFS (`vol.mjs`). It is macOS's long-standing
  volfs interface (Apple Technical Q&A QA1113); Electron's minimum macOS is 13.
- A folder reached by identity cannot be swapped: if another program moves Mac Cleaner's folder
  away, the write lands in that folder at its new place, still Mac Cleaner's own.

**Alternatives considered**:
- `/dev/fd/<dirfd>/<name>` as an `openat`: macOS's fdesc does not look up names below a
  descriptor (`devfd.mjs`: ENOENT).
- `O_NOFOLLOW_ANY` (0x20000000, macOS 11+; Node passes it through, `nofollowany.mjs`: ELOOP
  through a linked folder): closes the window for `open` only; `mkdir`, `rename` and `unlink`
  have no such flag, so the rename race above stays. Not needed once `/.vol` is used.
- Identity checks before and after a path-based rename: notices the swap only after the protected
  file was replaced.

## R2 - Why not `process.chdir`

**Decision**: no `chdir` in the app's or the CLI's process.

**Rationale**: the current folder belongs to the whole process; Electron's process launcher and
other threads keep running while the main thread works, and the delete walk's own design keeps
`chdir` in a process of its own for that reason (`delete-walk.ts` header). The relative rename
did hold under the racer (0 in 3,218, `rename-race.mjs rel`), but `/.vol` gives the same identity
anchor without changing global state.

**Alternatives considered**: a helper process per write or a long-lived one (a process start per
settings save, a new packaged utility-process entry, a new way for every save to fail).

## R3 - Hard links, named pipes, owner

**Decision**: after opening a data file, `fstat` must show a regular file, owned by the user,
with `nlink === 1`; every open uses `O_NONBLOCK`. Before a whole-file write, the name being
replaced must be absent or pass the same test (`lstat` through `/.vol`).

**Rationale**: `O_NOFOLLOW` does not stop a second name (a hard link) for another file, and an
append would change that file. A named pipe would block an `open` for reading forever, at app
start; `O_NONBLOCK` makes it return at once (and `O_WRONLY` gives ENXIO without a reader), and
`fstat` then refuses it. The owner check matches the quarantine root's existing one.

## R4 - Temporary names

**Decision**: `<name>.<16 hex chars>.tmp`, created with `O_CREAT|O_EXCL|O_NOFOLLOW`, taken back on
any failure; never unlinked by name before the create (the review's "unlink first" adds a lookup
that can be raced). `removeEmptyRun` no longer needs to know the name (the write takes back its
own temporary file).

**Rationale**: `O_EXCL` refuses any existing name, a dangling link included (`devfd.mjs`:
EEXIST); a random name cannot be planted in advance.

## R5 - Where the home folder starts

**Decision**: the helper accepts only absolute paths that contain one of the three data folders
(`Library/Application Support/MacCleaner`, `Library/Application Support/Mac Cleaner`,
`Library/Logs/MacCleaner`) as whole path components; the part in front is the home folder,
resolved with `stat` (the user's home or a test's fake home, whose own path may contain links,
such as `/var` in the temporary folder). Below it, every name is checked.

**Rationale**: keeps `JournalIo`'s shape (it receives absolute paths) and makes the helper unable
to touch anything outside the data folders. The `Library`, `Application Support` and `Logs`
folders must be plain folders; the data folders and everything below them must also be the
user's.

## R6 - A disk without `/.vol`

**Decision**: before the walk, `stat` of `/.vol/<dev>/<ino>` of the home folder must show the same
inode; otherwise every data-file operation is refused ("cannot reach its data folder by identity
on this disk").

**Rationale**: fail closed; falling back to paths would bring R1's race back.

## R7 - Electron's data folder

**Decision**: `index.ts` runs the synchronous folder walk (creating missing levels) on the
settings folder before `app.setPath`; on refusal the app ends (console, plus a dialog outside a
test run), before Chromium starts.

**Rationale**: Chromium writes there from `ready`. What Chromium writes inside the folder later
is outside Mac Cleaner's control and is named as residual in SECURITY.md.

## R8 - The fixture home by identity (F5)

**Decision**: `RunModeInput.fixture` gains `identityOf(path) → {dev, ino} | null`; `index.ts`
passes one based on `statSync`. `checkFixtureHome` refuses a fixture spelled through
`/System/Volumes/`, a fixture or real home whose identity cannot be read, and any identity match
between the fixture and the real home or a folder above it, or between the real home and the
fixture or a folder above it.

**Rationale**: `realpathSync.native` keeps the `/System/Volumes/Data` spelling, but `stat` gives
the same device and inode for both spellings and for a case variant (checked). The text checks
stay.

**Alternatives considered**: taking the temporary folder from `app.getPath('temp')`: it ignores
TMPDIR but follows `MAC_CHROMIUM_TMPDIR` (checked with Electron 45), so it is no stronger; left
as is and reported as a residual decision.

## R9 - The packaged build's temporary folder (owner's decision after the first review)

**Decision**: a packaged build takes the fixture's temporary folder from `/usr/bin/getconf
DARWIN_USER_TEMP_DIR` (run with an empty environment, a timeout, no shell); a run from source
keeps `os.tmpdir()`. Inside is judged by identity: one of the folders above the fixture has the
temporary folder's device and inode.

**Rationale**: `getconf` reads confstr's `_CS_DARWIN_USER_TEMP_DIR`, which macOS derives from the
user, not the environment: with `TMPDIR=/Users/Shared/` (and `env -i TMPDIR=...`) it still printed
`/var/folders/<..>/T/`. `app.getPath('temp')` follows `MAC_CHROMIUM_TMPDIR` (R8), `os.tmpdir()`
follows TMPDIR.
