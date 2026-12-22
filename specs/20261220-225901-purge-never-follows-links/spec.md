# Feature Specification: Deleting a quarantine entry for good never follows a link swapped in during the delete

**Feature Branch**: `claude/final-removal-fixes`

**Created**: 2026-12-20

**Status**: Implemented

**Input**: User description: "Deleting a quarantine entry for good never follows a symbolic link
swapped in during the delete." Found in the final removal review (S2). A purge deletes a stored
folder by walking it by name. A program running as the user can swap a folder inside a stored
entry for a link at the right moment, between the delete's look at that folder and its listing
of it. The delete then erases the files the link points to, with the app's Full Disk Access, so
also in folders macOS protects from that program. The automatic purge at app start reaches a run
that such a program wrote, with no click. macOS's own `rm -rf` has the same flaw (research.md).
The owner decided to delete with Mac Cleaner's own walk, which checks every folder it enters.
Amends the [guarded removal](../20261127-160314-guarded-removal/spec.md) feature (FR-015: links
inside are removed as links, never followed) and the
[restore safety](../20261219-235718-restore-safety/spec.md) feature (FR-013: a purge deleting
anything other than a run's own stored entries counts as a vulnerability).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A purge deletes only what is inside the stored entry (Priority: P1)

The user deletes quarantined items for good: the automatic purge after the retention, Delete for
good on the Quarantine page, a removal that deletes for good, or `quarantine purge --expired` on
the command line. While the delete runs, another program swaps a folder inside a stored entry
for a link to a folder elsewhere, or for another folder. The delete never enters what the link
points to and never deletes anything outside the stored entry. It stops deleting that entry, and
the item shows as partly deleted with the reason.

**Why this priority**: the quarantine folder is not protected by macOS, so any program running
as the user can write a run folder or change a stored entry. Mac Cleaner may hold Full Disk
Access, so a delete that follows a swapped link can erase data that program cannot reach on its
own (Mail, Messages, Safari). The automatic purge needs no click.

**Independent Test**: on a fake home in the temporary folder, put a stored entry with many
folders and an outside folder with files. While the purge runs, swap the folders that are not
deleted yet for links to the outside folder. Afterwards every file of the outside folder is
still there.

**Acceptance Scenarios**:

1. **Given** a stored entry whose folders another program swaps for links to an outside folder
   while the purge runs, **When** the purge ends, **Then** no file of the outside folder is gone
   and the item is partly deleted with the reason of FR-003.
2. **Given** a stored entry that holds a symbolic link to a folder outside it, **When** it is
   purged, **Then** the link is removed as a link and the folder it points to keeps every file.
3. **Given** a stored entry that another program does not touch, **When** it is purged, **Then**
   it is deleted completely and the item is purged, as today.

---

### User Story 2 - What cannot be deleted is reported as today (Priority: P2)

Parts of a stored entry cannot be deleted: files owned by another user, a folder without write
or read permission. The rest of the entry is deleted, and the item shows as partly deleted with
the reason. Only a purge the user confirms tries it again.

**Why this priority**: the new delete must not change what the user sees for these cases, which
the guarded removal spec already describes.

**Independent Test**: on a fake home, a stored entry with a folder that cannot be written and a
folder that cannot be read: after the purge, everything else is gone, the item is partly deleted
with a reason, and a confirmed retry after fixing the permissions deletes the rest.

**Acceptance Scenarios**:

1. **Given** a stored entry with a part that cannot be deleted, **When** it is purged, **Then**
   every other part is gone, the item is partly deleted with a reason, the log has one `error`
   line for it, and it is not restorable as a whole.
2. **Given** that partly deleted item, **When** the automatic purge runs again, **Then** it does
   not try it; **When** the user confirms a purge with a retry, **Then** it tries again.
3. **Given** a delete that does not finish within its time limit, **When** the limit passes,
   **Then** it stops and the item is partly deleted with a reason that says so.

### Edge Cases

- The stored entry itself, or a folder above it in the quarantine (the run folder, its `items`
  folder), is swapped for a link or another folder right before or during the delete: the delete
  stops, deletes nothing outside, and the item is partly deleted with the reason of FR-003 (or
  refused as today when the check before the delete sees it).
- A folder inside the entry is moved elsewhere while the delete works in it: going back up finds
  another folder than the one it came from, so the delete stops there.
- A file inside the entry turns into a folder between the delete's look and its deletion: that
  part stays, and the item is partly deleted.
- A stored entry that is a single file: it is deleted by name inside its checked folder, under the
  same checks.
- Very deep folders: the delete works one level at a time with a list of its own, so neither a
  path length limit nor a depth limit applies (5,000 levels checked, research.md).
- A folder above the stored entry (the run folder, `items`, any folder of the quarantine's path) is
  swapped for a link between the purge's check of the real path and the delete (final review M1):
  the delete reaches the entry one name at a time down from the home folder, refuses the link, and
  deletes nothing; the item is partly deleted with the reason of FR-003.
- A volume mounted on a folder inside the stored entry: never entered; it stays, and the item is
  partly deleted with the reason naming it (EXDEV).
- A hard link inside the entry: only that name is removed; the file stays wherever else it is
  linked.
- The deleting process cannot start or ends early (it crashed, the app quit): whatever was not
  deleted stays in quarantine. When the purge itself still runs, the item is partly deleted with a
  reason; when the app quit, the item keeps its state as today and the next purge goes on.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Deleting a stored entry for good MUST NOT delete, change or enter anything outside
  that entry, also when another program swaps the entry, any folder inside it or a folder above it
  for a symbolic link or for another folder at any moment during the delete.
- **FR-002**: The delete MUST confirm, each time it enters a folder and each time it goes back to
  the folder above, that it stands in exactly the folder it looked at a moment before (same device
  and inode), before it lists or deletes anything there. It MUST delete each entry only by its
  name inside a folder confirmed this way, remove files and links as themselves and never follow a
  link.
- **FR-003**: When a check of FR-002 fails, the delete MUST stop deleting that stored entry at
  once and touch nothing more in it. The item MUST be partly deleted with the reason "A folder
  inside changed while it was being deleted (another program may have swapped in a link)".
  (Changed by [restore-protected-places](../20261221-125240-restore-protected-places/spec.md) FR-006: when the delete stopped before deleting anything, the item stays
  in Quarantine, restorable, with that reason.)
- **FR-004**: A part that cannot be deleted for another reason (permissions, owned by another
  user, a folder that cannot be read or entered) MUST be passed over, the rest deleted, and the
  item partly deleted with a reason that names the first problem. The outcomes stay as the guarded
  removal spec describes them: purged when the stored entry is gone, otherwise partly deleted
  (state `purge-incomplete`, one `error` log line, never restored as a whole, retried only by a
  purge the user confirms). (Changed by [restore-protected-places](../20261221-125240-restore-protected-places/spec.md) FR-006: when no part could be deleted, or the
  deleting process could not start, the item stays in Quarantine, restorable; so does a purge refused
  before the delete starts, FR-015 there.)
- **FR-005**: The delete of one stored entry MUST stop after 10 minutes; the item is then partly
  deleted with the reason "Deleting took longer than 10 minutes". (What is left stays in
  Quarantine; the window and the removal result already say so around every partly deleted
  reason.) (Kept by [restore-protected-places](../20261221-125240-restore-protected-places/spec.md) FR-007: after the time limit the outcome is unknown, so the item
  stays partly deleted.)
- **FR-006**: The checks before the delete MUST stay as today (the stored entry lies strictly
  inside the quarantine on its real path, is not a link, and matches the deny-list's quarantine
  entry). The delete MUST NOT rely on any path lookup for where it deletes: it MUST reach the
  stored entry from the home folder one name at a time, each folder on the way a plain folder (not
  a link) confirmed by device and inode after entering it, and the entry MUST have the identity the
  purge saw.
- **FR-007**: The delete MUST run in a process of its own that gets nothing from the app's
  environment, keeps the app's macOS privacy permissions for the quarantine, and ends when the
  purge is over or the app quits. It MUST work the same in the app, the packaged app and the
  command line, with no native module and no binary of its own.
- **FR-008**: Every purge path MUST use it: the automatic purge at app start and its command-line
  counterpart, Delete for good on the Quarantine page, the permanent removal's delete step, and a
  confirmed retry of a partly deleted item.
- **FR-009**: SECURITY.md MUST no longer list this as a known open gap and MUST say that deleting
  for good never follows links. `docs/architecture.md` MUST list this spec and drop the follow-up
  about it. The guarded removal spec (FR-015) and the restore safety spec (FR-013) MUST each point
  to this spec with a short line.
- **FR-010**: The delete MUST stay on the stored entry's volume: a folder inside it on another
  volume (mounted after the entry was moved into the quarantine) is never entered; it stays, and
  the item is partly deleted with the reason naming it.
- **FR-011**: When the stored entry is gone after a delete that did not finish as asked (a folder
  changed, the time limit, the process stopped), the item MUST be purged and its purge record MUST
  carry that reason, so History shows what looks like an attempt to misuse the purge.

### Key Entities

- **Stored entry**: an item's object in a run's `items` folder; the only thing a purge of that
  item may delete.
- **Delete outcome**: complete (the stored entry is gone), or partly deleted with one reason:
  a folder changed (FR-003), a part that could not be deleted (FR-004), the time limit (FR-005),
  or the deleting process that could not start or ended early.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In a test that swaps the not yet deleted folders of a stored entry for links to an
  outside folder while the purge runs, repeated at several timings, 0 files of the outside folder
  are lost in every run; tests with a concurrent swapper aimed at each check (entering a folder,
  going back up) fail when that check is removed; a run folder swapped for a link between the
  purge's check and the delete deletes nothing outside.
- **SC-002**: Every existing purge test passes unchanged in what it expects, and a stored entry
  that nothing touches is gone after its purge.
- **SC-003**: A stored entry with a folder that cannot be read or written ends partly deleted with
  a reason, with every other part gone.
- **SC-004**: Deleting a stored entry of 20,000 files and 1,000 folders takes under 10 seconds on
  a current Mac, and a stored entry takes at most about twice as long as the system's own recursive
  delete of the same tree.

## Assumptions

- Any program running as the user can write the quarantine; that is the threat (restore safety
  FR-013). A program with administrator rights is out of scope.
- The check before entering a folder and the entering are not one step, so the delete checks
  after it has entered: being in the wrong folder for a moment is harmless as long as nothing is
  listed or deleted there before the check. Removing a name and looking at it are also not one
  step; a name swapped in that instant is removed as itself (a link stays a link, a folder is not
  removed by a file delete), so nothing outside the entry can be reached.
- macOS offers no "open without following links" to code that runs without a native module, so
  the delete confirms where it stands after each step instead (research.md).
- Ten minutes per stored entry is enough for the largest caches seen on real Macs; a stopped
  delete loses nothing, it leaves the item partly deleted for a confirmed retry.
