# Feature Specification: Mac Cleaner never follows a link in its own data folders

**Feature Branch**: `claude/data-files-no-links`

**Created**: 2026-12-21

**Status**: Implemented

**Input**: User description: "Mac Cleaner never follows a link in its own data folders (F1), and a
smoke run's fixture home is checked by identity, not by spelling (F5)." Found in the final safety
review (F1, F5). Mac Cleaner keeps its quarantine journal, its action log, its settings, the count
of the last Large folders walk and the command line's removal plans in folders below the home
folder that any program running as the user can change. Such a program can put a link there in
place of a file or a folder: Mac Cleaner then writes through the link, with its Full Disk Access,
into a file that program cannot reach on its own (`~/Library/Messages/chat.db`, a document), and
truncates, replaces or appends to it. The automatic purge at app start writes the journal and the
log without a click. Separately, the packaged app's smoke mode accepts the real home folder as its
"fixture" when it is spelled `/System/Volumes/Data/Users/...`. Amends the
[guarded removal](../20261127-160314-guarded-removal/spec.md) feature (the journal and the action
log), the [restore safety](../20261219-235718-restore-safety/spec.md) feature (FR-013: what another
program running as the user can make Mac Cleaner do), the
[command line](../20261127-160114-command-line/spec.md) feature (the plan files), the
[exclusions](../20261204-164216-exclusions/spec.md) feature (the settings file the command line
reads) and the [large folders](../20261204-165329-large-folders/spec.md) feature (the walk count).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A link in Mac Cleaner's data folders never redirects a write (Priority: P1)

Another program running as the user replaces one of Mac Cleaner's own files (the settings file,
the Large folders count, the action log, a quarantine manifest, a command-line plan) or one of its
own folders with a link to a file or folder elsewhere. Mac Cleaner then saves its settings, finishes
a Large folders walk, removes, restores or purges, or makes or uses a plan. It never writes,
truncates, replaces, appends to or creates anything at the place the link points to. The save
stops and says which place in its data folder is a link and what to do.

**Why this priority**: Mac Cleaner may hold Full Disk Access, and its data folders are not
protected by macOS. A write that follows a planted link changes a file the other program cannot
reach; the automatic purge at start does it with no click. This is the confused-deputy case the
restore-safety feature names (FR-013).

**Independent Test**: on a fake home in the temporary folder, put a "protected" file with known
content outside the data folders, and replace each data file, then each data folder on the way to
it, with a link to that file or its folder. Run each write. Afterwards the protected file has its
content, nothing new appeared next to it, and each write reports the link.

**Acceptance Scenarios**:

1. **Given** a link at the settings file, the Large folders count, the action log, a manifest or
   a plan file, **When** Mac Cleaner writes that file, **Then** the file the link points to keeps
   its content and the write is refused with the message of FR-006.
2. **Given** a link in place of one of Mac Cleaner's data folders or a folder above it inside the
   home folder (for example `~/Library/Application Support/Mac Cleaner` or
   `~/Library/Logs/MacCleaner`), **When** Mac Cleaner writes any file below it, **Then** nothing is
   created or changed where the link points and the write is refused.
3. **Given** a second name (a hard link) for a file elsewhere at the place of a data file, or a
   file that is not a plain file (a named pipe), **When** Mac Cleaner writes or appends to it,
   **Then** the other file keeps its content, nothing waits forever, and the write is refused.
4. **Given** another program that swaps a data folder for a link to another folder again and again
   while Mac Cleaner writes, **When** the writes run, **Then** no file in the other folder is
   replaced, changed or created; each write lands in Mac Cleaner's own folder or is refused.
5. **Given** data folders without any link, **When** Mac Cleaner saves, removes, restores, purges
   or makes a plan, **Then** everything works as today, and a crash or a full disk during a save
   leaves the old file or the new one, never half of one.

---

### User Story 2 - A link in Mac Cleaner's data folders is never read through (Priority: P1)

Another program puts a link (or a second name for another file) at a data file Mac Cleaner reads:
the settings and exclusions, the action log (History and the statistics), a manifest (Quarantine),
a run's lock, a command-line plan, the Large folders count. Mac Cleaner never reads the file the
link points to. It treats the place as unreadable and says so where it already says that a file
could not be read.

**Why this priority**: what Mac Cleaner reads decides what it shows and does. Reading through a
link lets another program feed it a file it cannot read itself (with Full Disk Access) or a file
it made elsewhere, and a named pipe would make a read wait forever.

**Independent Test**: on a fake home, put links (and a named pipe) at each data file Mac Cleaner
reads, pointing to files with valid-looking content. Each read ignores that content and reports
the place as unreadable as described below.

**Acceptance Scenarios**:

1. **Given** a link at the settings file, **When** the command line reads the exclusions, **Then**
   it says they could not be read and `remove` removes nothing, as for a damaged file today.
2. **Given** a link at the settings file, **When** the app starts, **Then** it uses the default
   settings and no exclusions, as for a damaged file today, and the next save is refused with the
   message of FR-006 instead of replacing the link.
3. **Given** a link at a manifest or in place of a run folder, **When** Quarantine lists the runs
   or the purge at start reads them, **Then** that run shows as unrecorded, never purged
   automatically; a link in place of the quarantine folder lists no run.
4. **Given** a link at the action log, **When** History or the statistics read it, **Then** they
   show no log entries, as when there is no log yet.
5. **Given** a link at a command-line plan, **When** `remove --plan <code>` reads it, **Then** the
   plan is refused as one that cannot be read, and nothing is removed.
6. **Given** a named pipe at any data file, **When** Mac Cleaner reads it, **Then** the read
   returns at once as unreadable.

---

### User Story 3 - Electron's own data starts only in a plain folder (Priority: P2)

The app keeps Electron's own data (Chromium's caches and storage) in its settings folder
`~/Library/Application Support/Mac Cleaner`. When that folder, or a folder above it inside the
home folder, is a link or not a plain folder of the user's, the app does not start: it says which
place is a link and what to do, and Chromium writes nothing.

**Why this priority**: Chromium writes into that folder from the moment the app is ready; a linked
folder would make it write its files where the link points.

**Independent Test**: on a fake home, replace the settings folder with a link and start a smoke
run on that fake home; it ends with the message and nothing appears where the link points.

**Acceptance Scenarios**:

1. **Given** a link in place of the settings folder, **When** the app (or a smoke run on a fake
   home) starts, **Then** it ends before Chromium starts, with the message of FR-006, and nothing
   is created where the link points.
2. **Given** no settings folder yet, **When** the app starts, **Then** it creates the folder, one
   level at a time, as a plain folder only the user can open, and starts as today.
3. **Given** a start whose run mode is refused (for example a packaged smoke run without a fixture
   home), **When** it starts, **Then** it ends before Chromium starts and nothing appears in
   Electron's data folder.
4. **Given** any start that runs, **When** Chromium keeps its session data, **Then** it goes to a new
   folder of that start (the app: in the per-user temporary folder; a test run: a new
   `Session-<hex>` folder in its fixture's settings folder), and the window's own session keeps
   nothing on disk.

---

### User Story 4 - A smoke run's fixture home is never the real home, however it is spelled (Priority: P2)

A smoke or end-to-end run of the app names a fixture home (`MAC_CLEANER_SMOKE_HOME`). The app
accepts it only when it is not the real home folder, does not hold it and does not lie inside it,
judged by the folders themselves (device and inode), not by how the path is spelled. A spelling
through `/System/Volumes/` is refused.

**Why this priority**: the packaged app may hold Full Disk Access and can be started with nothing
but environment variables. Accepted as a fixture, the real home would get a hidden scan with
removal turned on.

**Independent Test**: on a fake "real home" in the temporary folder, name as fixture the same
folder spelled through `/System/Volumes/Data`, a case variant of it, a folder inside it and a
folder above it; each start is refused. A separate fake fixture in the temporary folder is
accepted.

**Acceptance Scenarios**:

1. **Given** the real home spelled `/System/Volumes/Data/Users/<name>` and a temporary folder that
   holds it, **When** a packaged smoke run starts, **Then** it is refused before anything is read
   or written.
2. **Given** a fixture spelled differently from the real home but the same folder (another case on
   a case-insensitive disk), or a folder inside it, or a folder above it, **When** a smoke run
   starts, **Then** it is refused.
3. **Given** a fixture home in the temporary folder that is not, holds or lies inside the real home,
   **When** a smoke or end-to-end run starts, **Then** it runs as today.
4. **Given** a packaged build started with TMPDIR (or MAC_CHROMIUM_TMPDIR) naming another folder
   and a fixture home inside that folder, **When** a smoke run starts, **Then** it is refused: a
   packaged build accepts only a fixture inside the per-user temporary folder macOS defines.
5. **Given** a smoke run whose fixture home another program swaps for another folder or a link
   after the check, **When** the run reaches its removal or purge steps (or the purge at start),
   **Then** it stops without removing or purging anything.

### Edge Cases

- **A link the user made on purpose** (for example a settings folder kept in a synced folder): it
  is refused like any other link; the message says to move it away. Mac Cleaner never follows or
  replaces it.
- **A data folder owned by another user**: Mac Cleaner's own folders (`MacCleaner`, `Mac Cleaner`,
  `Logs/MacCleaner` and everything below them) must belong to the user; any other owner is
  refused like a link. The folders above them (`Library`, `Application Support`, `Logs`) must be
  plain folders, whoever owns them.
- **A folder swapped while Mac Cleaner works in it**: once checked, Mac Cleaner reaches each folder
  by what it is, not by its path; a later swap of the path cannot send a write elsewhere. If
  another program moves Mac Cleaner's own folder away, the write lands in that folder at its new
  place, which is still Mac Cleaner's own folder.
- **A crash between writing a new file and putting it in place**: a temporary file with a random
  name stays next to the old file; it is never read as data and never written again.
- **A disk where folders cannot be reached by identity** (not the Mac's own APFS or HFS+ disk, for
  example a network home): every write and read of a data file is refused with a message saying
  so, rather than done by path.
- **The run lock** (`.lock` in a run folder): created only as a new plain file in the checked run
  folder; a link there counts as left over and is removed as a link, never followed.
- **A smoke run on the real home from source** (screenshots, read only): unchanged; it keeps
  Electron's data in a new temporary folder.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Every create, write, append, rename, read, listing and removal of a file or folder in
  Mac Cleaner's data folders (`~/Library/Application Support/MacCleaner`,
  `~/Library/Application Support/Mac Cleaner`, `~/Library/Logs/MacCleaner` and everything below
  them) MUST go through one shared check that reaches the place one folder at a time down from the
  home folder. Every folder on the way MUST be a plain folder (not a link); Mac Cleaner's own
  folders MUST also belong to the user. Outside that check, nothing in the app or the command line
  opens, creates or changes anything in these folders (the moves of the user's items into and out
  of the quarantine are the removal module's own, see Assumptions).
- **FR-002**: Once a folder on the way is checked, every later step MUST reach it by what it is
  (its device and inode), not by its path, so swapping a folder on the path for a link or another
  folder afterwards cannot redirect a step. A missing folder is created one level at a time,
  readable only by the user, and checked like the others.
- **FR-003**: A data file MUST be a plain file of the user's with a single name (no link, no second
  name, no pipe or other special file). Mac Cleaner MUST never open a data file in a way that
  follows a link at its own name, and MUST never wait on a special file.
- **FR-004**: A data file that is replaced as a whole (a manifest, the settings, the Large folders
  count, a plan) MUST be written as a new file under a random name created only if no file has
  that name, then renamed over the old name inside the same checked folder. A link, a second name
  or anything other than a plain file of the user's at the old name refuses the write. A failed
  write leaves the old file and takes back its new file.
- **FR-005**: The action log MUST only ever be appended to after the open file is checked to be a
  plain file of the user's with a single name; it is created only as a new file. A run's lock and
  a plan's "used" mark MUST only be created as new files.
- **FR-006**: A refused write (a link, a second name, or another kind of file such as a pipe or a
  socket) MUST stop that step and say, with the place written with `~`, that it
  is a link or not a plain file or folder of the user's, that Mac Cleaner never follows links in
  its own data folders, and to move it away in Finder and try again. Where it surfaces:
  - a removal, restore or purge: as today for a journal or log that cannot be written (nothing is
    moved; "Could not write the quarantine journal or the action log, so nothing was removed (…)");
  - a settings save: the window's "Your settings could not be saved: …" message; a "Never suggest
    this" change: "It could not be hidden: …" or "It could not be suggested again: …"; each with
    the refusal text;
  - the Large folders count: not saved (the next walk shows no estimate), as for a full disk;
  - `plan` and `remove` on the command line: refused (exit code 3) with that message, nothing
    removed.
- **FR-007**: A refused read MUST count as a file that cannot be read, as described in User
  Story 2: the exclusions as unreadable (the command line removes nothing), the settings as
  defaults, a manifest's run as unrecorded, the action log as empty, a plan as one that cannot be
  read, a lock as left over, the walk count as none.
- **FR-008**: Before Electron's data folder is set, the app MUST check the settings folder by
  FR-001 (creating it when missing). When the check refuses, the app MUST end before Chromium
  starts, with the message of FR-006 (on the console in a test run, also in a dialog otherwise).
  A start whose run mode is refused MUST also end before Chromium starts, so Chromium never starts
  on Electron's default data folder, which no check looked at.
- **FR-009**: A smoke or end-to-end run MUST refuse a fixture home that is, holds or lies inside the
  real home, judged by device and inode of the fixture, the real home and every folder above each.
  It MUST also refuse a fixture spelled through `/System/Volumes/`. The existing text check (not
  the real home) stays; "inside the temporary folder" is judged by device and inode (FR-011).
- **FR-010**: Every check in FR-001 to FR-005, FR-008, FR-009, FR-011, FR-012 and FR-013 MUST have a test on a fake home that
  fails when that check is removed.
- **FR-011**: In a packaged build, the temporary folder a fixture home must lie in MUST be the
  per-user temporary folder macOS defines for the user (not TMPDIR, not MAC_CHROMIUM_TMPDIR, nothing
  the environment of the start sets); a run from source MAY keep TMPDIR. "Inside" MUST be judged by
  device and inode: one of the folders above the fixture is that temporary folder. (Owner's
  decision after the first review, 2026-12-21.)
- **FR-012**: Chromium MUST keep as little as possible in the settings folder by path: the window
  uses an in-memory session, and Chromium's session data goes to a new folder of each start (the
  app: in the per-user temporary folder macOS defines; a test run: inside its fixture home's
  settings folder, constitution VI). `userData` stays the settings folder, for the single-instance
  lock. The app's per-start folder MUST be handed to Chromium by its identity (`/.vol`), so a
  rename-and-link swap of it cannot redirect Chromium. (Owner's decision after the second review,
  S1; re-review R2.)
- **FR-013**: A smoke run MUST confirm, right before it removes and right before it purges (and
  before the purge at start), that its fixture home is still the folder it checked (device and
  inode), and stop otherwise.

### Key Entities

- **Data folder**: one of Mac Cleaner's three folders below the home folder, and the folders below
  them (quarantine runs, `items`, `cli-plans`). Checked one level at a time; Mac Cleaner's own.
- **Data file**: a file Mac Cleaner keeps in a data folder: `settings.json`, `large-folders.json`,
  `actions.jsonl`, a run's `manifest.json` and `.lock`, a plan's `<code>.json` and `<code>.used`.
- **Fixture home**: the fake home a smoke or end-to-end run scans; must be a separate folder from
  the real home by identity.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The review's three write experiments (in-place write, atomic write, append through a
  planted link) leave the target's content unchanged for every data file: 0 of 3 patterns change
  it, where today all 3 do.
- **SC-002**: Under a program that swaps a data folder for a link to another folder as fast as it
  can, 0 files in that other folder are replaced or created in 20,000 writes.
- **SC-003**: Every data-file write and read in the code goes through the shared check; a search
  of the app, the command line and core finds no other file operation on a data folder.
- **SC-004**: The firmlink, case-variant, inside and above spellings of the real home are refused
  as fixtures in 4 of 4 cases; a separate fixture is accepted; a packaged build refuses a fixture in a
  folder TMPDIR names and a run from source accepts it.
- **SC-005**: All existing checks (lint, types, tests, build, smoke, end-to-end, packaged smoke)
  pass with no change in what the user sees when no link is planted.

## Assumptions

- A program running as the user cannot move a folder macOS protects (Messages, Mail, the
  containers of other apps) into Mac Cleaner's data folders; it can only make links and its own
  folders there. Swapping in a folder of its own only makes Mac Cleaner write into that program's
  folder, which it could write anyway.
- Folders of the Mac's own disk can be reached by device and inode (macOS's `/.vol`); the app's
  minimum macOS (13) has it, and it was checked on macOS 27, also inside Electron.
- Chromium's own files are written by Chromium, which Mac Cleaner cannot make link-proof. FR-008
  checks the settings folder and FR-012 keeps almost everything of Chromium's out of it (a smoke
  run on a fake home left only the new `Session-<hex>` folder there, where before it left 20
  entries such as `Local State`, `Local Storage`, `Code Cache` and `GPUCache`). The app also keeps
  Chromium's `Singleton*` single-instance lock entries there; that is from Chromium's design, not
  observed, because the app was not started on the real home. This stays a residual risk, named in
  SECURITY.md.
- Moves of the user's items into and out of the quarantine, and their identity checks, are a
  separate change (the final safety review's F2); this feature covers only Mac Cleaner's own data
  files and folders, including the run folder and its `items` folder as folders.
- The run lock's first look (`lstat`: is it a file, how old) stays by path: it only decides when
  to try again, and every read and removal of the lock after it goes through the shared check, so
  a swap there cannot make Mac Cleaner read or remove anything outside its run folder.
- A run from source still takes the temporary folder from the environment (TMPDIR), which the test
  tools use; FR-009 makes sure that whatever it names, the fixture is never the real home, nor holds
  or lies inside it. A packaged build, which may hold Full Disk Access, takes the per-user one
  (FR-011).
- A home folder on a network disk is not supported (README): without `/.vol`, Mac Cleaner refuses
  its data folders rather than fall back to paths (owner's decision, 2026-12-21).
