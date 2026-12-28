# Feature Specification: Large folders

**Feature Branch**: none (built before Spec Kit); built together with the exclusions, the time
left came later

**Created**: 2026-12-04

**Status**: Implemented

**Input**: Retroactive specification of the built feature (2026-12-16), from `docs/PLAN.md`
section 7 (M1: the paragraphs on the Large folders view and its time left) and section 4.1 (the
paragraph on how the Large folders view treats the deny-list).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See what takes space in the home folder (Priority: P1)

The user opens Large folders from the sidebar and asks it to measure. The view lists the folders of
the home folder, largest first, each with its size and a bar for its share, and the files that sit
directly in the folder as one row. Protected folders show as protected rows: some with their total
size and never their contents, others not opened and not measured at all. Nothing is changed and no
file is opened.

**Why this priority**: the lists show what the rules know; this view answers the plain question
"where did my space go", including everything no rule covers.

**Independent Test**: measure a fake home with known folder sizes, a Photos library, a `.git`
folder, a Mail folder and a cloud-synced folder; check sizes, order and how each protected folder
is shown, and that nothing on disk changed.

**Acceptance Scenarios**:

1. **Given** the view was never measured, **When** the user presses Measure, **Then** the home
   folder's folders appear largest first with their sizes, and the files directly in it as one row.
2. **Given** a Photos or Music library or a `.git` folder, **When** it is listed, **Then** its total
   size is shown, it cannot be opened, and it says its contents are not opened.
3. **Given** Mail, Messages, Keychains, iCloud Drive, cloud storage folders, `.ssh`, `.gnupg`, the
   app's own data or a cloud service's folder at the top of the home folder, **When** it is listed,
   **Then** it shows as protected or synced, is not opened and its size is not measured.
4. **Given** some folders inside could not be read, **When** the folder is shown, **Then** its size
   is marked as a lower bound and the details say Full Disk Access may help.
5. **Given** files that live only in the cloud, **When** a folder holds them, **Then** they count as
   using no space and the details say how many there are.

---

### User Story 2 - Go deeper and come back (Priority: P2)

The user opens a folder to see its folders, follows the path bar back to any folder above, and
measures again when they want fresh numbers. Folders the last walk already covers open at once;
deeper ones are measured when opened.

**Why this priority**: the biggest folder is rarely the answer; the user needs to walk down to it.

**Independent Test**: measure, open a folder within the measured levels (no new walk), open one
below them (a new walk), follow the path bar home; measure a subfolder again and check the folders
above show its new size.

**Acceptance Scenarios**:

1. **Given** a measured home folder, **When** the user opens a folder within the measured levels,
   **Then** its folders appear without a new walk and without a progress bar.
2. **Given** a folder below the measured levels, **When** the user opens it, **Then** it is
   measured, and the folders above keep the numbers of their own walk.
3. **Given** the user measures a folder again, **When** they go back up, **Then** the folders above
   show totals worked out again with the new numbers.
4. **Given** a folder was replaced by a link or moved since it was measured, **When** the user
   opens it, **Then** the view refuses and asks to measure again from Home.

---

### User Story 3 - See what the rules say about a folder (Priority: P2)

After a scan, a folder that is itself an item of the Safe, Needs review or System list links to
that item; a folder with items inside says how many and how much. Before the first scan the view
offers to start one. The view itself removes nothing; removing happens in the lists with their
usual checks.

**Why this priority**: it connects "this is big" with "this can go, and here is why".

**Independent Test**: scan a fake home, measure, open the folder of a known item, follow its link
to the list; hide the item with "Never suggest this" and check the link disappears.

**Acceptance Scenarios**:

1. **Given** a scan found an item for exactly this folder, **When** the folder is listed, **Then**
   it shows the item's list and title as a link that opens the item.
2. **Given** a scan found items inside a folder, **When** the folder is listed, **Then** it says
   how many items the rules found inside and their total size, never more than the folder's size.
3. **Given** no scan ran yet, **When** a folder is shown, **Then** the view offers "Scan this Mac"
   to see which folders the rules cover, and starting it there runs the app's one scan.
4. **Given** a new scan, a new exclusion or a removal, **When** the user is on the view, **Then**
   the links follow the latest scan without a new walk, and removed or hidden items are not linked.

---

### User Story 4 - Know how long measuring takes (Priority: P3)

A large home folder takes minutes. While it measures, the view counts files and bytes, fills a bar
by the share done and, after a few seconds, says about how long is left, in coarse steps that only
go down. The first walk on a Mac, with nothing to compare with, shows the time so far instead. The
user can stop at any time.

**Why this priority**: the walk works without it, but minutes without a sign of progress feel like
a hang.

**Independent Test**: measure twice; on the first walk check the time so far and no estimate; on
the second check the filling bar from the start, no estimate before 10 seconds, steps that never
rise unless the estimate stays two steps higher for 10 seconds, and "almost done" at 99 %.

**Acceptance Scenarios**:

1. **Given** the first walk on a Mac, **When** it runs, **Then** the view shows the counts and the
   time so far, and an indeterminate bar.
2. **Given** a folder walked before (also after a restart of the app, for the home folder), **When**
   it is measured again, **Then** the bar fills by the share of entries done from the start.
3. **Given** 10 seconds have passed, **When** the estimate is known, **Then** the view shows "about
   N minutes left", "about a minute left", 45, 30, 20 or 10 seconds, "a few seconds left", or
   "almost done" once 99 % of the expected entries are counted.
4. **Given** a measurement runs, **When** the user presses Stop, **Then** it ends and the view goes
   back to what it showed before.

---

### Edge Cases

- A scan is running: Measure waits until it has finished; while a measurement runs, a scan cannot
  start, and the other request is answered "busy".
- Only one measurement runs at a time; rows, the path bar and Measure wait while a request is
  answered.
- Folders on another disk mounted inside are skipped; links are never followed; a hard-linked file
  counts once per walk.
- A protected folder deeper than the measured levels is not counted, and the details say how many
  protected or synced folders inside were not opened.
- A walk that finds more entries than the last one stays at "almost done" and the bar stops at
  99 %.
- The count kept across restarts is missing or broken: that walk shows no estimate, only the time
  so far. (Changes with [data-files-no-links](../20261221-122204-data-files-no-links/spec.md): a count file that is a link is neither read nor
  written; it is replaced as a whole, never written in place.)
- The user opens a finding and comes back: the measurement is still there.
- An unknown folder ID from the window is refused.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The view MUST measure only when the user asks (Measure, Measure again, or opening a
  folder below the measured levels), never during a scan, and only one walk at a time.
- **FR-002**: Measuring MUST only read metadata: no file is opened or changed, links are never
  followed and other disks are never entered.
- **FR-003**: Sizes MUST be space allocated on disk, with a hard-linked file counted once per walk;
  files with content but no space on disk (cloud files not downloaded) MUST count as using none.
- **FR-004**: Each walk MUST give its own size to three levels of folders below the folder measured;
  deeper folders count in the folder above them until opened.
- **FR-005**: Photos, Music and similar libraries and `.git` folders MUST be sized from metadata and
  shown as one protected row, never listed or offered.
- **FR-006**: Every other protected tree (Mail, Messages, Keychains, iCloud Drive, cloud storage,
  `.ssh`, `.gnupg`, the app's own data, other users) and cloud service folders at the top of the
  home folder MUST NOT be entered; a newly protected location MUST be treated as closed until
  decided otherwise.
- **FR-007**: Folders MUST be listed largest first (by default; they can be ordered by created or
  updated, see [created and updated dates](../20261219-182526-finding-dates/spec.md)), with the
  files directly in the folder as one row, a size, a share bar, when each folder was created and
  updated and, where it applies, why the folder cannot be opened.
- **FR-008**: A size that misses unreadable entries MUST be shown as a lower bound.
- **FR-009**: Opening a folder within the last walk MUST answer from that walk; opening a deeper one
  MUST measure it and leave the folders above as their own walk measured them; Measure again MUST
  put the new numbers into the folders above and work their totals out again.
- **FR-010**: The view MUST refer to folders by opaque IDs from an earlier answer; a path MUST never
  come from the window, and the window MUST receive only names, sizes and `~` paths.
- **FR-011**: Before a folder is measured again, it MUST still be the same real folder; otherwise
  the view refuses.
- **FR-012**: A folder that is exactly an item of the latest scan MUST link to it; a folder with
  items inside MUST show their count and total, capped at the folder's size; hidden and removed
  items MUST NOT be linked.
- **FR-013**: Before the first scan, the view MUST offer to start the app's scan; links MUST follow
  every new scan, exclusion and removal without a new walk.
- **FR-014**: The view MUST remove nothing and offer no removal; it MAY show a folder in Finder.
- **FR-015**: While measuring, the view MUST show files and bytes counted; when the folder was
  walked before, it MUST fill a bar by the share of entries done (at most 99 %) from the start.
- **FR-016**: The time left MUST appear only after 10 seconds, in the steps of User Story 4, and
  MUST only go down, unless the estimate stays at least two steps higher for 10 seconds.
- **FR-017**: The estimate MUST be based on the previous walk's count of files and folders, scaled
  by how much the disk's used file count changed since, and on the walk's speed; early in a walk it
  MUST lean on the previous walk's speed and later on its own.
- **FR-018**: The first walk with nothing to compare with MUST show the time so far instead.
- **FR-019**: The count, used file count and duration of the last walk of the home folder MUST be
  kept across restarts as numbers only, without any path or name.
- **FR-020**: The user MUST be able to stop a walk; the view then shows what it showed before.
- **FR-021**: A folder macOS does not answer for MUST be named while the walk waits, skipped after 20
  seconds and named in the view, whose sizes then are lower bounds
  ([Home](../20261228-144920-home-disk-map/spec.md) FR-001 to FR-006).

### Key Entities

- **Folder entry**: name, `~` path, access (listed, size only, closed, synced), size, file count,
  lower-bound flag, protected folders inside, cloud-only files inside, newest change, the item for
  it and the items inside.
- **Folder view**: the folder, the path back to Home, its subfolders, the files directly in it,
  when it was measured and whether a scan has run.
- **Walk progress**: files, folders, bytes, time so far, share done and time left.
- **Kept walk count**: entries, the disk's used file count at the start, duration and date of the
  last walk of the home folder.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Measuring changes zero files and opens zero files.
- **SC-002**: Opening a folder within the last walk shows its folders without a new walk.
- **SC-003**: Replayed on 20 pairs of measured walks, the time-left label stayed within 0.57 to 1.9
  times the real time left and never went up.
- **SC-004**: Zero absolute paths reach the window.
- **SC-005**: Every protected tree in the tests is either shown size-only or not entered.

## Assumptions

- The view measures the home folder only; other disks and system folders are out of scope.
- The deny-list itself is owned by the [read-only scanner](../20261127-111504-read-only-scanner/spec.md);
  this view only decides how far it may enter each protected location.
- Starting the scan from the view uses the app's one scan
  ([findings report](../20261127-141652-findings-report/spec.md)); hiding items is
  [exclusions](../20261204-164216-exclusions/spec.md).
- No removal from this view in this version (constitution, Principle I).
- Whether reading an evicted folder on a Mac with iCloud Desktop & Documents makes macOS fetch its
  list of names is not verified yet (see `tasks.md`).
