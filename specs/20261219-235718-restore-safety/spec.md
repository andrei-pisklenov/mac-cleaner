# Feature Specification: Restore never moves aside, and results say what really happened

**Feature Branch**: `claude/spec-restore-safety`

**Created**: 2026-12-19

**Status**: Draft

**Input**: User description: "Restore and removal results stop misleading the user and stop
trusting the quarantine run folder." Fixes found in the pre-publication review; the owner decided
every point: (1) restore never moves aside what stands at an item's original place, it skips the
item; (2) a whole-run restore takes only the items the removal moved, never "replaced on restore"
entries, and restoring a run twice must not undo the first restore; (3) an item that never moved
is reported as skipped, not failed; (4) an object that was moved by mistake and could not be put
back stays restorable from Quarantine and is never purged automatically; SECURITY.md says a
quarantine manifest is checked like any other input. Amends the
[guarded removal](../20261127-160314-guarded-removal/spec.md) feature: User Story 4 scenario 1,
FR-012, FR-016, FR-021, FR-026 and the edge cases about another disk, a moved item that was not
the one checked, and something standing at the original place on restore.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Restore never moves aside what stands at the original place (Priority: P1)

The user restores a quarantined item (from the Quarantine page, an Undo button or the command
line). Something now stands at the item's original place: a tool recreated its cache, the user
made a new folder there, or another program wrote a fake quarantine run whose record names a
place like `~/Library/Safari`. Restore leaves whatever stands there exactly as it is and skips
the item with the reason "Something now stands at its original place (~/…); move it away, then
restore again."

**Why this priority**: the quarantine folder is not protected by macOS privacy protection, so
any program running as the user, even one without Full Disk Access, can write a run folder.
Today a Restore of such a run would move a protected folder into the unprotected quarantine,
where that program can read it. Nothing in a run folder may decide what restore moves away.

**Independent Test**: on a fake home, quarantine a Safe item, let the fixture recreate a folder
at its original place, restore the run: the recreated folder is untouched, the item stays in
Quarantine, and the result names the place with `~`.

**Acceptance Scenarios**:

1. **Given** a quarantined item and a folder, a file or a link (also one that points nowhere) at
   its original place, **When** the user restores it from the app or the command line, **Then**
   nothing at that place moves, the item stays in Quarantine, and the result and History say
   "Something now stands at its original place (~/…); move it away, then restore again."
2. **Given** a run folder written by another program whose record names an existing folder of
   the home folder as an item's original place, with a stored entry that matches the record,
   **When** the user restores it, **Then** the existing folder stays where it is and nothing is
   moved into the quarantine. (Narrowed by [restore-protected-places](../20261221-125240-restore-protected-places/spec.md): a free original place in a folder macOS
   protects is restored only in the shape one of the rules produces there, and only after the user
   confirmed it in the app with its exact place; the command line skips it.)
3. **Given** the user moved what stood there away, **When** they restore the item again, **Then**
   it goes back to its original place.
4. **Given** a "replaced on restore" entry from a run made before this change, **When** the user
   restores it by itself and its original place is free, **Then** it goes back like any other
   item.

---

### User Story 2 - Restoring a whole run takes only what the removal moved (Priority: P1)

The user presses Undo on a result screen, "Restore its data" after removing an app, or runs the
printed undo command `restore <run-id>`. Only the items that removal moved go back. A "replaced
on restore" entry left by an older version comes back only when the user names it by itself: its
own tick on the Quarantine page, or its number or ID on the command line. Running the undo
command a second time changes nothing the first one did.

**Why this priority**: the undo command is printed after every command-line removal and is the
first thing a user or an agent runs again when unsure. Today a second run of it moves the item the
first run restored back into quarantine and puts the older folder in its place.

**Independent Test**: on a fake home with a run that holds one restored item and one "replaced on
restore" entry for the same place (an older run, written by the test), restore the run twice
with no items named: the restored item stays at its place both times and the entry stays in
Quarantine.

**Acceptance Scenarios**:

1. **Given** a run with items the removal moved and a "replaced on restore" entry, **When** the
   user restores the whole run, **Then** only the moved items go back and the entry stays in
   Quarantine, not listed as skipped.
2. **Given** a run that was restored once, **When** the user restores the whole run again,
   **Then** nothing moves and the restored items stay where the first restore put them.
3. **Given** the Quarantine page, **When** the user ticks a run, a group or Select all, **Then**
   "replaced on restore" entries stay unticked; **When** the user ticks such an entry's own box
   and presses Restore, **Then** it is restored under the rules of User Story 1.
4. **Given** the command line, **When** the user runs `restore <run-id> <n>` with the entry's
   number, **Then** that entry is restored under the rules of User Story 1.

---

### User Story 3 - An item that never moved says "Skipped", not "Did not finish" (Priority: P2)

The user removes items and some of them stay where they were: one changed since the scan, one is
on another disk, the log could not be written before a Trash move, or Finder refused the move.
The result lists them under Skipped with the reason, and back in the list each row says
"Skipped: <reason>". "Did not finish, part of it may be gone; scan again" shows only for items
where something may really be gone or misplaced.

**Why this priority**: "part of it may be gone" for an item nobody touched frightens the user
and sends them to check a folder that is intact; the word "failed" must keep its meaning for the
cases that need the user's attention.

**Independent Test**: on a fake home, change a found folder between the re-check and the move
(the test's stand-in), and give a Trash stand-in that throws while the item stays in place: both
items are reported as skipped with their reasons and both are unchanged at their places.

**Acceptance Scenarios**:

1. **Given** an item refused right before its move (it changed since the scan, it is on another
   disk than the quarantine, something stands at the destination, neither end is inside the
   quarantine, it is a symbolic link), **When** the result shows, **Then** it is listed under
   Skipped with its reason and its row says "Skipped: <reason>".
2. **Given** a Move to Trash whose log line cannot be written, **When** the user confirms,
   **Then** nothing moves, the result says "Nothing was removed" with the reason, and every item
   is skipped, as when a quarantine journal cannot be written.
3. **Given** Finder's move to the Trash reports an error, or returns while the item is still in
   its place, **When** the item is checked again and is still in place as the same object,
   **Then** it is skipped with the reason; **When** it is no longer there as the same object,
   **Then** it is failed, with "Did not finish, part of it may be gone; scan again".
4. **Given** a delete for good whose deletion stopped halfway, a tool command that ended with an
   error, or a moved object that could not be put back, **When** the result shows, **Then** the
   item is failed, as today.
5. **Given** every item of a removal was skipped, **When** the result shows, **Then** its heading
   says nothing was moved ("Nothing was moved to the Trash"), never "The removal did not
   finish".

---

### User Story 4 - An object moved by mistake stays restorable (Priority: P2)

Right after a move into quarantine, the moved object turns out not to be the one that was checked
(something swapped it in that instant), and putting it back fails. The object is now in the
quarantine without a valid record and today cannot be restored from the app. Instead, its record
describes the object that is really there, as a Needs review item: it shows on the Quarantine page
with the reason "Not the item that was checked; it is in Quarantine because it could not be put
back" and its size, can be restored like any other item, and is never deleted by the automatic
purge.

**Why this priority**: rare, but it is the one case where Mac Cleaner holds something nobody
chose to remove; the user must be able to find it and put it back.

**Independent Test**: on a fake home, swap the item for another folder between the check and the
move and make the put-back fail (test stand-ins): the result reports the item as failed, the
Quarantine page shows the entry with the reason and its size, Restore puts the swapped folder
back, and a purge after the retention leaves it.

**Acceptance Scenarios**:

1. **Given** a swapped move whose put-back failed, **When** the result shows, **Then** the item is
   failed with the reason above.
2. **Given** that entry, **When** the user opens Quarantine, **Then** it shows on the Quarantine
   page with its reason and size, can be restored, and is never purged automatically. When the
   stored object is a symbolic link, it shows as "Not moved" with the reason of FR-012 for a
   link and is not offered for restore or deletion.
3. **Given** that entry (not a link), **When** the user restores it and its original place is
   free, **Then** the swapped object goes back to that place.
4. **Given** that entry past its run's retention, **When** the app starts or the command line
   purges expired items, **Then** it stays and waits for the user.

### Edge Cases

- A "replaced on restore" entry restored by itself while the item restored earlier still stands at
  its place: skipped with the same reason as User Story 1; nothing moves.
- A run with one restored item and its "replaced on restore" entry, restored as a whole: nothing
  moves and nothing is listed as skipped; the command line says "Nothing was restored." and exits
  as a success, since nothing was refused.
- Something appears at the original place after restore checked it and before the move: the move
  refuses when something stands at its destination. A program that creates something in the
  instant between that check and the rename is not covered, like the open-files snapshot.
  (Since [checked-moves](../20261221-121628-checked-moves/spec.md), that check and the rename happen inside a confirmed folder.)
- A folder on the way to the original place became a link: skipped, as today.
- A record that names a place outside the home folder or on the deny-list: the whole run is not
  trusted, as today (guarded removal, "Validation on read").
- A swapped move whose put-back failed and whose record also cannot be written (full disk): the
  object stays in the run folder, shown as not moved, never deleted by the app; History's error
  line names the item.
- A swapped move whose put-back failed during a delete for good: the entry is Needs review, so the
  deletion that follows the move leaves it in Quarantine.
- A swapped move that was put back successfully: the item that was checked never moved, so it is
  skipped with the reason "The moved item was not the one checked; it was put back".
- The move itself (the rename) reports an error: the item is checked again, as for the Trash:
  still in place as the same object is skipped, otherwise failed.
- An app's data folders (Remove app) follow the same rules: a data folder refused before its move
  is skipped, not failed.
- Remove app: Finder's move of the app bundle reports an error. The bundle is checked again as in
  FR-008: the same bundle (device and inode) still at its place keeps the app and nothing else
  moves; nothing at all at its place (`lstat` answers ENOENT) counts as moved to the Trash, and
  the data folders follow. Another object at its place (an updater put a new bundle there), or a
  place `lstat` cannot read for another reason, is not gone: the app counts as kept, with an
  `error` line, and the data folders stay where they are. The same check follows every route
  (the Trash without an error, Homebrew): the data follows only when nothing stands at the place.
- A swapped move whose stored object is a symbolic link and whose put-back failed: recorded as not
  moved with the link reason (FR-012); restore and purge never touch it.
- Restore finds an item's stored entry gone: the item is skipped with "It is no longer in
  quarantine" (FR-015).
- A folder on the way to the original place is missing: restore creates it (FR-015); when the move
  then does not happen, restore takes back the folders it made.
- A restore moved an item back but could not write the record (full disk): the next purge finds the
  stored entry gone and the recorded object at its original place, and records it as restored
  (FR-016), never as deleted.

## Requirements *(mandatory)*

### Functional Requirements

**Restore**

- **FR-001**: Restore MUST NOT move, rename, replace or delete anything that stands at an item's
  original place, whatever it is (folder, file, link) and whoever made it. When anything stands
  there, the item MUST be skipped with the reason "Something now stands at its original place
  (~/…); move it away, then restore again.", the place written with `~`, in the app, the command
  line and History.
- **FR-002**: Nothing in a run folder (any field of its record, such as origin, list, state or
  title, nor any file in it) MAY make restore move anything other than the run's own stored
  entries back to their recorded places, after the checks the guarded removal spec already
  requires (the place inside the home folder and not denied, no link on the way, the stored entry
  is the recorded object).
- **FR-003**: Restore MUST NOT create "replaced on restore" entries any more. Entries from older
  runs MUST stay listed and restorable like any other item, under FR-001.
- **FR-004**: A whole-run restore (no items named: the command line's `restore <run-id>`, the
  result screen's Undo, Remove app's "Restore its data") MUST take only the run's items that the
  removal moved and that are still in quarantine; "replaced on restore" entries MUST be passed
  over without being listed as skipped.
- **FR-005**: A "replaced on restore" entry MUST be restored only when it is named by itself: its
  number or ID on the command line, or its own tick on the Quarantine page. The Quarantine page's
  run tick, group tick and Select all MUST leave such entries unticked, for Restore and Delete for
  good alike; the entry's own box ticks it.
- **FR-006**: Restoring the same run again, whole or by items, MUST NOT move anything the earlier
  restore put back.

**What the result says**

- **FR-007**: An item that never left its place MUST be reported as skipped with its reason,
  never as failed: every refusal before the move (changed since the scan, on another disk than
  the quarantine, something stands at the destination, neither end inside the quarantine, a
  symbolic link, outside the home folder, the item no longer there, any other error before the
  move is started), and a swapped object that was put back.
- **FR-008**: When the move itself reports an error (into quarantine or Finder's move to the
  Trash), or Finder's move returns while the item is still in its place, the item MUST be checked
  again: still at its place as the same object (same device and identity, not a link) is skipped
  with the reason; anything else is failed.
- **FR-009**: When the log line written before a Trash move cannot be written, the request MUST
  stop as a whole (aborted, with the reason) and every item MUST be skipped, as when a quarantine
  journal cannot be written; nothing moves.
- **FR-010**: Failed MUST stay only where something may really be gone or misplaced: a delete for
  good left partly deleted, a tool command that ended with an error or ran past its time limit,
  an object that could not be put back (FR-012), and an item that is no longer at its place as
  the same object after a move reported an error (FR-008). Remove app is stricter for the bundle:
  after its move it counts as gone only when nothing stands at its place (ENOENT); anything else
  keeps the app and its data (Edge Cases, Remove app).
- **FR-011**: The window MUST show skipped items in the result's Skipped section and on their rows
  as "Skipped: <reason>", and failed items as "Did not finish, part of it may be gone; scan
  again" with the reason, as today. The command line MUST print the "failed:" prefix only for
  failed items. Each skipped removal item MUST get one `skip` line in the log and no `error`
  line; each failed removal item one `error` line. (Restore: a `skip` line per item it passes
  over, including every refusal before the move; an `error` line only when the rename back itself
  reported an error.)

**An object moved by mistake**

- **FR-012**: When the object moved into quarantine is not the one that was checked and putting
  it back fails, the run's record MUST describe the object that is really stored: its device and
  identity, its kind, state moved, the Needs review list, its size measured where it now lies
  (a lower bound when parts cannot be read; when it cannot be measured at all, 0 with the reason
  saying its size is unknown), and the reason "Not the item that was checked; it is in Quarantine
  because it could not be put back".
  Its result status MUST stay failed with that reason. It MUST be restorable from Quarantine (by
  itself or with its whole run, back to the place it was taken from), and the automatic purge
  MUST never delete it.
  Exception: a stored object that is a symbolic link MUST be recorded as not moved (state failed)
  with the reason "Not the item that was checked but a link, in Quarantine because it could not be put back. Mac Cleaner never restores or deletes a link: remove it in Finder"; its result status is failed with that
  reason, and restore and purge MUST never touch it.
  (Replaced by [checked-moves](../20261221-121628-checked-moves/spec.md) FR-008: with both ends of the move confirmed, another object can only
  come from another program, so it is recorded as not moved, never restored or deleted. Records
  older versions wrote keep working as described here.)

**Restore and purge details**

- **FR-015**: Restore MUST create missing folders on the way to an item's original place one level
  at a time, each checked right after to be a plain folder at exactly its path (never a link)
  (since [checked-moves](../20261221-121628-checked-moves/spec.md) FR-006: by name inside folders the move's process confirmed;
  never inside or as a folder macOS protects, [restore-protected-places](../20261221-125240-restore-protected-places/spec.md) FR-004);
  when that check fails or the move back does not happen, it MUST remove the folders it created,
  each only while it is still the folder it made (same device and inode). An item whose stored
  entry is gone MUST be skipped with "It is no longer in quarantine".
- **FR-016**: When a purge finds an item in state moved whose stored entry is gone while the
  recorded object (same device and inode, not a link) stands at its original place, it MUST record
  the item as restored and report it as skipped with "It was restored already", never as deleted
  or as freed space.

**Documentation**

- **FR-013**: SECURITY.md MUST say that a quarantine run folder and its manifest are checked like
  any other input, and that a way to make restore or purge move or delete anything other than
  the run's own stored entries counts as a vulnerability. (The purge's delete through a link swapped
  in while it runs is closed by
  [purge-never-follows-links](../20261220-225901-purge-never-follows-links/spec.md). Writes and
  reads of Mac Cleaner's own data files through a link planted in its data folders are closed by
  [data-files-no-links](../20261221-122204-data-files-no-links/spec.md).)
- **FR-014**: The guarded removal spec MUST point to this spec at User Story 4 scenario 1, FR-012,
  FR-016, FR-021, FR-026 and the edge cases this spec changes; the command line's docs and the
  `clean-my-mac` skill MUST describe the new restore and skipped results where they describe
  restore.

### Key Entities

- **Quarantine item record**: one entry of a run's record. Its origin is "removal" or, in runs
  made before this change, "replaced on restore"; only "removal" items take part in a whole-run
  restore. Its state "failed" (shown as "Not moved") stays what it is today and is not the
  result status "failed".
- **Item outcome**: what a removal says per item: moved, in the Trash, deleted, skipped (never
  left its place) or failed (something may be gone or misplaced).
- **Restore outcome**: the items restored and the items skipped with their reasons; restore never
  moves anything aside, so it reports no replaced items.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In the test suite, in 100% of restores where a folder, a file or a link stands at an
  item's original place (including a run written by the test to name an existing folder), that
  thing is still at its place, unchanged, afterwards, and nothing new is in the quarantine.
- **SC-002**: A test restores the same run twice; after the second restore, every place holds the
  same object as after the first.
- **SC-003**: In the test suite, for every item reported as skipped, whatever stood at its place
  right before the move still stands there afterwards as the same object (Mac Cleaner moved
  nothing), and no item that is still at its place unchanged is reported as failed.
- **SC-004**: Every object Mac Cleaner holds in the quarantine after a removal can be restored
  from the Quarantine page, unless its record could not be written or it is a symbolic link.
- **SC-005**: A whole-run restore never moves a "replaced on restore" entry, in the app or the
  command line.

## Assumptions

- The owner settled every behaviour above; no clarification round is needed.
- The quarantine folder stays where it is and stays unprotected by macOS; this change removes the
  one path where a run folder could make restore move something that was not in quarantine.
- A "replaced on restore" entry is told apart by its recorded origin. Reading that field can only
  make restore do less (pass an entry over), never more, so trusting it does not break FR-002.
- The command line's JSON keeps its fields for existing consumers; what restore reports there is
  decided in the plan.
- The check before a move and the move are not one atomic step: a program that changes the place
  in that instant is not covered, as the guarded removal spec already accepts for open files.
- Statistics already never count "replaced on restore" entries. The record of FR-012 counts as
  held with its measured size, which is the space it really takes in the quarantine.
