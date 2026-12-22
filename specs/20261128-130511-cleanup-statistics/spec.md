# Feature Specification: Cleanup statistics

**Feature Branch**: none (built before Spec Kit). The purge reasons, "Deleted", the snapshot note
and the measured free space came in later changes.

**Created**: 2026-11-28

**Status**: Implemented

**Input**: Retroactive specification of the built feature (2026-12-16), from
`docs/deletion-design.md` "Statistics" and the `docs/PLAN.md` M2 bullet "Cleanup statistics".

How much Mac Cleaner has deleted, on top of History in the app: a band at the top of History, one
line on the Overview, and the command line's `stats`. Computed on this Mac from Mac Cleaner's own
records of what it removed ([guarded-removal](../20261127-160314-guarded-removal/spec.md));
nothing is ever sent anywhere.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See what Mac Cleaner deleted, held and moved to the Trash (Priority: P1)

After some cleanups the user opens History and sees three numbers kept apart: Deleted (gone for
good, this month and all time), Held in quarantine (still using its space), and Moved to the Trash
(space comes back only when the user empties the Trash). The Overview shows the same in one line
with a link to History.

**Why this priority**: the user wants to know what the app did for them, and must not be misled
about which space is really back.

**Independent Test**: on a fake home, delete one Safe item for good, quarantine another, move a
third to the Trash; History shows one item deleted, one held, one in the Trash.

**Acceptance Scenarios**:

1. **Given** an item moved to quarantine and later deleted for good, **When** the statistics are
   read, **Then** it counts once, as deleted, and no longer as held.
2. **Given** an item moved to quarantine and restored, **Then** it counts neither as deleted nor
   as held, and the band says restored items are not counted.
3. **Given** items moved to the Trash, **Then** they are shown apart and never added to Deleted.
4. **Given** nothing was ever removed, **Then** neither the band nor the Overview line is shown.

---

### User Story 2 - Understand why free space can differ (Priority: P2)

The user deleted 166 GB but macOS shows less free space. The statistics say that a Time Machine
local snapshot older than the deletions may still keep up to a stated amount on the disk, and, for
deletions measured since 2026-12-04, how much more free space macOS reported right afterwards.

**Why this priority**: "166 GB freed" on a Mac with 131 GB free was reported as a bug; the numbers
must explain themselves.

**Independent Test**: build the statistics from fixture records with a snapshot dated between two
deletions; the note names the snapshot date and counts only the later deletion.

**Acceptance Scenarios**:

1. **Given** a local snapshot older than some deletions, **Then** the note shows its date and the
   amount deleted after it, as an upper bound.
2. **Given** no snapshot, or none older than a deletion, or the snapshots cannot be listed,
   **Then** no note is shown.
3. **Given** deletions with free space recorded before and after, **Then** a line gives how many,
   how much was deleted and how much more free space macOS reported, as approximate.

---

### User Story 3 - See where the space came from (Priority: P2)

Under Deleted, the user sees how it was deleted (after its time in quarantine, deleted for good by
the user, deleted right away, by a tool's own command, or not recorded), a chart of the last 12
months, and the deleted space by list and by category with the biggest rules.

**Why this priority**: it shows which cleanups matter, after the totals themselves.

**Independent Test**: from fixture records with one purge of each reason, the split lists each
reason with its size, and the chart puts each in its month.

**Acceptance Scenarios**:

1. **Given** purges from before reasons were recorded, **Then** they show as "not recorded".
2. **Given** a removed app, **Then** its bundle and its data count under "Removed apps" and the
   Needs review list.
3. **Given** a deletion on the first day of a month in local time, **Then** it counts in that
   month and in "this month" when that month is now.

---

### User Story 4 - The same numbers on the command line (Priority: P3)

`mac-cleaner stats` prints the same numbers as text, `stats --json` as the
`mac-cleaner.stats` format in [docs/cli.md](../../docs/cli.md), with no paths in either.

**Why this priority**: agents and scripts read the numbers without the app; the app shows them
already.

**Independent Test**: on a fake home, delete one item for good and quarantine one through the CLI;
`stats --json` shows one deleted and one held, and after a restore the text says "Restored, not
counted".

**Acceptance Scenarios**:

1. **Given** a home that never removed anything, **When** the user runs `stats --json`, **Then**
   every total is zero.
2. **Given** an extra argument (`stats extra`), **Then** the CLI exits with its usage error.

### Edge Cases

- A quarantine record missed its last write but the log has the deletion or restore: the more
  advanced state wins, so held shows less, correctly.
- The log missed a line but the record has it: the record wins; nothing goes back from deleted or
  restored to held.
- A record is gone or unreadable: the log alone tells what was deleted or restored; held counts
  only from records, so it matches the Quarantine page.
- An item that failed to move, never moved or was left partly deleted: never counted as held,
  whatever the log says.
- Damaged or partly written log lines: skipped and counted; the app and the CLI say how many.
- Negative or invalid sizes: ignored.
- Items moved aside on restore: never counted.
- A very long log: read whole; 100,000 events take about 0.1 s.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST compute the statistics on this Mac, read only, from the quarantine
  records and the action log, and MUST NOT send them anywhere.
- **FR-002**: It MUST keep four stages apart: Deleted (items deleted for good from quarantine:
  after the retention, chosen by the user, or deleted right after the move; and tool commands,
  including Homebrew uninstalling a removed app), Held (items in quarantine now), Moved to the
  Trash, and Restored (never counted as cleaned).
- **FR-003**: The window and the CLI MUST call the first stage "Deleted", not "freed", because it
  is what Mac Cleaner deleted, not what macOS shows as free.
- **FR-004**: Held MUST come from the quarantine records alone, so it matches the Quarantine page.
- **FR-005**: A quarantined item MUST count once per removal run and finding; where the records and
  the log disagree, the more advanced state (deleted or restored over held) MUST win, and a log
  line MUST never make an item held again.
- **FR-006**: Trash moves and tool commands MUST count once per log line.
- **FR-007**: A removed app MUST count under the category "Removed apps" and the Needs review
  list: the app by its Trash or uninstall line, its data like any quarantined item.
- **FR-008**: Items moved aside on restore MUST NOT be counted.
- **FR-009**: Deleted MUST be split by how it came back: after its time in quarantine, chosen by
  the user, deleted right after the move, by a tool's own command, or not recorded. The record's
  reason MUST win; the log line fills in when the record missed its last write.
- **FR-010**: When a Time Machine local snapshot is older than deletions, the statistics MUST name
  its date and the amount deleted after the oldest snapshot, as an upper bound. Reading the
  snapshot dates MUST need no admin rights; the app on a fake home reads none.
- **FR-011**: For deletions with the free space recorded before and after, the statistics MUST
  show their count, the bytes deleted and the extra free space macOS reported, as approximate.
- **FR-012**: "This month" and the 12-month chart MUST go by the date the item was deleted (or
  moved to the Trash), in local time, the current month last.
- **FR-013**: Deleted MUST be broken down by list and by category (biggest first), each category
  with its rules (biggest first); unknown rules go to "Other".
- **FR-014**: Damaged or partly written log lines MUST be skipped and their count shown.
- **FR-015**: History MUST show the band when anything was ever deleted, held, moved to the Trash
  or restored; the Overview MUST show one line (deleted so far, held, moved to the Trash) that
  opens History.
- **FR-016**: The CLI MUST offer `stats` as text and `stats --json` in the documented format,
  with the home folder never in the output, and point to `quarantine purge --expired` when
  something is held.

### Key Entities

- **Cleanup statistics**: deleted (all time, this month), deleted by how, measured free space,
  snapshot note, held, moved to the Trash (all time, this month), restored, 12 months, by list, by
  category with rules, and the sources (records, log events, damaged lines).
- **Stage total**: bytes and item count.
- **Inputs**: quarantine runs and items, and action log events, as defined in the guarded-removal
  [data model](../20261127-160314-guarded-removal/data-model.md).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A removal followed by a deletion of the same item counts exactly once.
- **SC-002**: Held equals the Quarantine page's held space whenever the records are complete.
- **SC-003**: Trash moves and restored items add 0 bytes to Deleted.
- **SC-004**: With a log of 100,000 events (about 26 MB), the statistics take about 0.1 s and
  History's last 300 lines under 20 ms.
- **SC-005**: The statistics contain no paths and no data leaves the Mac.

## Assumptions

- Sizes are the allocated sizes measured when each item was removed; a tool command counts what
  the tool reported, or what was measured before and after for tools that report no total.
- Mac Cleaner cannot see when the user empties the Trash, so Trash moves never become Deleted.
- A tool's own figure (Docker) is space inside its disk image and may not show as free on the Mac.
- The free-space difference is approximate: other programs write at the same time.
- The log is never rotated: the app and the CLI both append to it.
- The sidebar's "In the Trash" and "In quarantine" lines are in
  [disk-space-indicators](../20261204-191657-disk-space-indicators/spec.md).
