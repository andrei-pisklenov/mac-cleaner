# Feature Specification: Disk space indicators

**Feature Branch**: none (built before Spec Kit); the free-space line came with the first report
(2026-11-27); its refresh moments, the Trash and quarantine lines and the second free-space number
came in later changes

**Created**: 2026-12-04

**Status**: Implemented; amended 2026-12-19 (the disk block leads with the space System Settings
shows), amendment tasks T002–T006; amended again 2026-12-19 (a Time Machine snapshot hint under
the purgeable line), amendment tasks T007–T011

**Input**: Retroactive specification of the built feature (2026-12-16), from `docs/PLAN.md`
section 7 (M2: the bullets "Space waiting to come back" and "Two free-space numbers").

**Amendment (2026-12-19)**: "Our app in the bottom left corner shows strange numbers, which don't
fit Mac System Settings → Storage." The sidebar showed "203 GB free of 995 GB" and, below it, "424
GB available with purgeable"; System Settings showed "572,08 GB of 994,66 GB used" and 422,58 GB
free. Both were right: System Settings counts purgeable space (here about 220 GB, mostly Time
Machine local snapshots kept while the backup disk was away) as free, the sidebar led with the
space no file uses. The user chose to lead with the number System Settings shows, as proposed: "424 GB
available of 995 GB", and below it "203 GB free now · 221 GB purgeable", built as "203 GB free ·
221 GB purgeable" so the line is no longer than the one it replaces. Without purgeable space the
block keeps its one line, "N free of M".

**Amendment 2 (2026-12-19)**: "Add the Time Machine snapshot hint too." Proposed after the first
amendment as a line such as "2 Time Machine snapshots hold deleted files until your backup disk is
connected". Built as "2 Time Machine snapshots since Dec 5" under the purgeable line, with a
tooltip that says what the snapshots keep and when macOS removes them. Whether the backup disk is
connected is not read, so the hint does not claim it, and the line names the count and the day
while "hold deleted files" is said in the tooltip.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See how full the disk is (Priority: P1)

Under "Your disk" in the sidebar, the user sees a bar and "N free of M", where the free space is
the space no file uses now, the same number Terminal's disk-free command shows. When macOS reports
purgeable space, the block leads with the available space instead (User Story 2).

**Why this priority**: the reason people open a cleaner is a full disk; the number must be there on
every page and must be honest.

**Independent Test**: start the app on a fake home and compare the free and total numbers with the
volume's own figures.

**Acceptance Scenarios**:

1. **Given** the app started and macOS reports no purgeable space of 1 GB or more, **When** the
   sidebar shows, **Then** "Your disk" shows "N free of M", the free and total space of the home
   folder's volume, and a bar of the used share.
2. **Given** the disk cannot be read, **When** the sidebar shows, **Then** the disk block is left
   out rather than showing a wrong number.

---

### User Story 2 - The same number as System Settings (Priority: P2)

Finder and System Settings count space macOS can make free on demand (local Time Machine snapshots,
iCloud files kept on this Mac) as free. When that space is large, the sidebar leads with the same
number, "N available of M", and says below it how that splits: "X free · Y purgeable". The bar
shows the purgeable part as a lighter segment. The second line's tooltip says why files Mac
Cleaner deleted can show as purgeable before they show as free: a local snapshot keeps them until
the next backup or until macOS removes it.

**Why this priority**: users compared "166 GB freed" with "131 GB free" and could not tell why;
later a user compared "203 GB free" with System Settings' "422,58 GB" and took the sidebar for
wrong. Leading with the System Settings number and splitting it below explains both without a
support question.

**Independent Test**: give the sidebar disk numbers with and without an available figure, with a
gap below and above 1 GB, and check which lines and whether the lighter segment show.

**Acceptance Scenarios**:

1. **Given** macOS reports at least 1 GB more available than free, **When** the sidebar shows,
   **Then** it shows "N available of M" (N the available space), below it "X free · Y purgeable",
   a lighter segment of Y, and the tooltip about snapshots on the second line.
2. **Given** the available space cannot be read within 2 seconds, is not above the free space, is
   above the disk's size, or the gap is under 1 GB, **When** the sidebar shows, **Then** it shows
   only "N free of M", with no second line and no lighter segment.
3. **Given** the app runs on a fake home (smoke and end-to-end tests), **When** it reads the disk,
   **Then** it asks nothing beyond the free and total space.
4. **Given** purgeable space of at least 1 GB and Time Machine local snapshots on the startup
   disk, **When** the sidebar shows, **Then** below "X free · Y purgeable" it shows "N Time Machine
   snapshots since <date of the oldest>", whose tooltip says the snapshots keep files deleted after
   they were taken, Mac Cleaner's deletions included, so that space shows as purgeable, not free;
   that macOS removes them as they age or when it needs the space; and that Mac Cleaner never
   removes them.
5. **Given** no purgeable line, no local snapshots, or a snapshot list that cannot be read within
   2 seconds, **When** the sidebar shows, **Then** there is no snapshot hint.

---

### User Story 3 - See space waiting to come back (Priority: P2)

Two lines under the disk numbers say how much space is used now but comes back later: "In the
Trash" (until the user empties it in Finder) and "In quarantine" (until it is deleted for good).
A click on the Trash line opens the Trash in Finder; a click on the quarantine line opens the
Quarantine page. Each line shows only when it holds something.

**Why this priority**: after a removal the free space often does not move; these lines say where
the space went.

**Independent Test**: on a fake home with an empty Trash and quarantine, check that neither line
shows; move items to the Trash and quarantine and check that both show with the right sizes and
open the right places; restore and purge and check the quarantine line goes away.

**Acceptance Scenarios**:

1. **Given** the Trash holds items, **When** the sidebar shows, **Then** "In the Trash" shows their
   size, and its tooltip gives the item count, says the space comes back when the Trash is emptied
   in Finder, that Mac Cleaner never empties it, and that other drives' Trash is not counted.
2. **Given** the quarantine holds items, **When** the sidebar shows, **Then** "In quarantine" shows
   the same held space as the Quarantine page, and its tooltip says when Safe items are deleted
   and that items that needed review wait for the user.
3. **Given** the Trash cannot be read (no Full Disk Access), **When** the sidebar shows, **Then**
   there is no Trash line.
4. **Given** some Trash items could not be read, **When** the user hovers the line, **Then** the
   tooltip says the Trash may hold more.

---

### User Story 4 - The numbers stay current (Priority: P3)

The numbers refresh at start, after every removal, app removal, restore and purge (also when it
failed halfway), after the purge of expired items at start, and when the window comes back to the
front, for example after the user emptied the Trash in Finder.

**Why this priority**: stale numbers would contradict what the user just did.

**Independent Test**: purge on a fake home and count the pushed disk numbers; refocus the window
with an unchanged Trash and check it is not measured again.

**Acceptance Scenarios**:

1. **Given** a removal, restore or purge ends, **When** the window listens, **Then** it gets new
   numbers right away and once more about 2 seconds later, when the disk may have given blocks back.
2. **Given** several changes in a row, **When** they end, **Then** they end with one late read, and
   an older reading never replaces a newer one.
3. **Given** the Trash's top level did not change, **When** the numbers refresh, **Then** the Trash
   is not measured again.
4. **Given** the Trash changed and measuring it takes long, **When** the numbers refresh, **Then**
   the quarantine number does not wait for it: the old Trash number stays until the new one is
   ready, and then arrives on its own.

---

### Edge Cases

- A Trash of hundreds of thousands of files: measured in the background; a reading waits for it at
  most a fraction of a second.
- A Trash that changes during its measurement: the running measurement is dropped and a new one
  starts; its result is not kept.
- The quarantine cannot be read: the window keeps the numbers it has.
- The program that reads the available space hangs: it is stopped after 2 seconds and the sidebar
  shows the one line "N free of M".
- Overlapping reads of the available space share one read; a read is reused for half a second.
- The snapshot list hangs or fails: the disk numbers wait for it at most 2 seconds, then show
  without the hint.
- Empty or missing Trash: no Trash line; empty quarantine: no quarantine line.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The sidebar MUST show "Your disk" with the free and total space of the home folder's
  volume, as the disk-free command reports them, and a bar of the used share. Without purgeable
  space (FR-002) it MUST show them as one line, "N free of M".
- **FR-002**: When macOS reports available space at least 1 GB above the free space and not above
  the disk's size, the sidebar MUST lead with "N available of M" (N the available space, the
  number System Settings shows), show "X free · Y purgeable" below it (X the free space, Y the
  available space minus the free space), and a lighter bar segment of Y.
- **FR-003**: The available space MUST be read as one volume property, from a fixed program, with
  no shell and a 2-second limit; when the read fails or the app runs on a fake home, the sidebar
  MUST show the one line "N free of M" (FR-001).
- **FR-004**: The "N free of M" line's tooltip MUST say it is the space no file uses now. With
  purgeable space, the "N available of M" line's tooltip MUST say it is the free space plus
  purgeable data and that Finder and System Settings show this number; the "X free · Y purgeable"
  line's tooltip MUST say what each number is (free as the disk-free command shows it; purgeable
  such as Time Machine local snapshots and iCloud files kept on this Mac) and that deleted files
  can stay in a local snapshot until the next backup or until macOS removes it.
- **FR-005**: The sidebar MUST show "In the Trash" with the size of the home folder's Trash,
  measured like the scan's Trash item, only when the Trash can be read and holds items.
- **FR-006**: A click on the Trash line MUST open the Trash in Finder; Mac Cleaner MUST NOT empty it.
- **FR-007**: The sidebar MUST show "In quarantine" with the Quarantine page's held space, only when
  it is above zero; a click MUST open the Quarantine page.
- **FR-008**: The numbers MUST refresh at start, after every removal, app removal, restore and
  purge, after the start-up purge when it purged something, and when the window comes to the
  front; each refresh MUST read again once about 2 seconds later, and a burst MUST end with one
  late read.
- **FR-009**: Only the newest reading MUST be shown; a reading that fails MUST NOT replace the
  numbers shown.
- **FR-010**: The Trash MUST be measured again only when its top level (its items or the folder's
  date) changed, in the background; the old number MUST stay until the new one is ready.
- **FR-011**: The quarantine number MUST NOT wait for a Trash measurement longer than a fraction of
  a second.
- **FR-012**: The window MUST receive numbers only (and the oldest snapshot's date), never paths.
- **FR-013**: The lines are sidebar only; the Overview, the statistics and the scan's Trash item
  keep their own numbers.
- **FR-014**: With the second line of FR-002 shown and Time Machine local snapshots on the startup
  disk, the sidebar MUST show below it "N Time Machine snapshot(s) since <date>" (N the count, the
  date of the oldest, month and day) with the tooltip of User Story 2, scenario 4. The snapshot
  dates MUST be read with the system probe's `tmutil listlocalsnapshotdates /` (fixed path, no
  shell, minimal environment), at the same moments as the disk numbers, waiting at most 2
  seconds; never on a fake home.

### Key Entities

- **Disk space**: free bytes, total bytes and, when known and larger, available bytes; with those,
  when there are any, the count of Time Machine local snapshots and the date of the oldest.
- **Held space**: the Trash (items, bytes, whether some could not be read) or unknown, and the
  bytes in quarantine.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: After a removal, restore or purge, the sidebar shows new numbers at once and again
  within about 2 seconds, without reopening the app.
- **SC-002**: Bringing the window back with an unchanged Trash measures the Trash zero times.
- **SC-003**: The quarantine line never waits more than 0.3 seconds for a Trash measurement.
- **SC-004**: On a fake home, zero questions about the Mac go beyond the volume's free and total
  space.
- **SC-005**: The free number (on the one line, or as X on the second line) matches the disk-free
  command's figure for the same volume.
- **SC-006**: With purgeable space, the leading number matches the free space System Settings →
  General → Storage shows for the same volume, apart from what changed between the two readings.

## Assumptions

- Only the home folder's volume is shown; other drives and their Trash are not counted.
- The Trash is measured the same way as the scan's Trash item
  ([read-only scanner](../20261127-111504-read-only-scanner/spec.md)); reading it needs Full Disk
  Access.
- Held quarantine space and the start-up purge are owned by
  [guarded removal](../20261127-160314-guarded-removal/spec.md); why deleted space may not show as
  free is also explained in [cleanup statistics](../20261128-130511-cleanup-statistics/spec.md).
- What the Trash and quarantine hold is shown elsewhere too (Overview, statistics, the Trash item);
  the sidebar lines do not replace those.
