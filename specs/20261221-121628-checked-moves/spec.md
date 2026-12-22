# Feature Specification: Moves into and out of the quarantine never follow a folder swapped for a link

**Feature Branch**: `claude/checked-moves`

**Created**: 2026-12-21

**Status**: Implemented

**Input**: User description: "Checked moves: a move into or out of the quarantine never follows a
folder swapped for a link during the move." Found in the final safety review (F2, must). The
quarantine move, restore's move back and Remove app's data moves check the folders above the item
and then move it by its full path, which the system looks up again. A program running as the user
(without Full Disk Access) that swaps a folder above the item for a link in that instant makes Mac
Cleaner, which may hold Full Disk Access, move a protected object instead: in the reviewer's
experiment, the fake home's `~/Library/Messages` items moved into the quarantine in 12 of 300
attempts, where any program can read them. The quarantine's own folders can be written by the
same program, so a swap on that side sends the user's item into a protected folder instead
(132 of 300 attempts in this feature's prototype, research.md). The move to the Trash goes through
Finder, which takes a path. Amends the [guarded removal](../20261127-160314-guarded-removal/spec.md)
feature (User Story 1 scenario 2, FR-016) and the [restore safety](../20261219-235718-restore-safety/spec.md)
feature (FR-012, FR-015, the edge case about something appearing at the original place).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A removal moves only the item that was checked, and only into the quarantine (Priority: P1)

The user removes items to quarantine (the Safe list, Needs review, deleting for good, Remove
app's data folders, or `remove --plan` on the command line). While the move runs, another program
swaps a folder above the item for a link to a protected folder, or swaps one of the quarantine's
own folders for such a link. The move never takes anything from where the link points and never
puts the item anywhere but its place in the quarantine run. When it cannot be sure, it leaves the
item at its place and says why.

**Why this priority**: the quarantine folder is not protected by macOS. A move that follows a
swapped folder hands protected data (Messages, Mail, another app's container) to the program that
swapped it, or plants the user's item in a protected folder, with Mac Cleaner's Full Disk Access.

**Independent Test**: on a fake home in the temporary folder, with a folder standing in for a
protected one, run many removals while another process keeps swapping the item's folder (and, in
a second run, the quarantine run's `items` folder) for a link to the protected folder. Afterwards
nothing in the protected folder has moved or appeared, and every item is either in the quarantine
or at its place.

**Acceptance Scenarios**:

1. **Given** another program keeps swapping a folder above the item for a link to a protected
   folder, **When** the item is removed to quarantine, **Then** nothing from the protected folder
   moves, and the item is either moved into the run or skipped and still at its place.
2. **Given** another program keeps swapping the quarantine's run folder or its `items` folder for
   a link to a protected folder, **When** an item is removed, **Then** nothing appears in the
   protected folder, and the item is either in the run or still at its place.
3. **Given** no program interferes, **When** items are removed to quarantine, **Then** they move
   as today and the result and the run's record are as today.

---

### User Story 2 - Restore puts the item back only at its own place (Priority: P1)

The user restores quarantined items. While the move back runs, another program swaps a folder on
the way to the original place, or one of the quarantine's folders, for a link. Restore never puts
the item anywhere but its original place, never takes anything but the stored entry, and when it
cannot be sure, the item stays in quarantine and the reason says why.

**Why this priority**: the same swap on restore plants the stored object in a protected folder,
or moves a protected object into the item's original place.

**Independent Test**: on a fake home, restore many items while another process swaps the
original place's folder, and in a second run the run's `items` folder, for a link to a stand-in
protected folder: nothing appears in or leaves the protected folder, and every item is either
back at its place or still in quarantine.

**Acceptance Scenarios**:

1. **Given** another program keeps swapping the folder of the original place for a link,
   **When** the user restores, **Then** nothing appears in the folder the link points to, and the
   item is restored to its real place or stays in quarantine as skipped.
2. **Given** missing folders on the way to the original place, **When** the user restores,
   **Then** restore creates them one at a time inside folders it confirmed, and takes back the
   ones it made when the move does not happen (FR-015 of restore safety).
3. **Given** no program interferes, **When** the user restores, **Then** the item goes back as
   today.

---

### User Story 3 - A move to the Trash that may have taken something else says so (Priority: P2)

The user moves items to the Trash. Finder makes the move and takes a path, so the folder check
right before it cannot be tied to Finder's own lookup. When Finder reports success but the checked
item is still at its place, or its folder is now a link, or the Trash does not hold the checked
item, the result says the move failed and that something else may have gone to the Trash.

**Why this priority**: a swapped folder can make Finder move a protected folder to the Trash. The
Trash keeps it (Put Back works), so nothing is lost unless the user empties the Trash, but the
user must be told to look.

**Independent Test**: with a stand-in Trash that, like a swapped path, moves another object, the
item is reported as failed with the reason, never as skipped or trashed.

**Acceptance Scenarios**:

1. **Given** the Trash reports success but the checked item still stands at its place, **When**
   the result shows, **Then** the item is failed with a reason that says something else may have
   been moved to the Trash and to check the Trash.
2. **Given** the Trash can be read and does not hold the checked item after a reported success,
   **When** the result shows, **Then** the item is failed with the same kind of reason.
3. **Given** no program interferes, **When** items go to the Trash, **Then** they are trashed as
   today.

### Edge Cases

- The move's own process cannot start, ends early or does not answer within its time limit: the
  item is reported from what is found afterwards (FR-007).
- The process ends between the two steps of a move (FR-003): the item is at the staging name in a
  folder above both ends, which the app puts back with a new process; when that fails, the item is
  failed and the reason names that place, so the user can find it.
- Something stands at the staging name before the move: the item is skipped, nothing moves.
- The item is not the checked object any more when the move starts (same name, another object):
  skipped, nothing moves, as today.
- A different object reaches the destination in place of the item (another program swapped the
  staging name): the move takes it straight out to a fresh name in the shared folder; when it cannot, it stays in the
  run as "Not moved", is never restored and never deleted by the app (FR-008).
- A folder on the way is on another disk or volume: refused before anything moves, as today.
- Something appears at the destination name in the instant between the last check and the move,
  inside a folder the move confirmed: on the quarantine side this can only replace what another
  program put into the run's own `items` folder; on the restore side it can only replace a file,
  a link or an empty folder put there in that instant. Not covered, like the open-files snapshot.
- The Trash cannot be read (no Full Disk Access): the after-check uses the item's place and its
  folder only, and a reported success is trusted when both look right.

## Requirements *(mandatory)*

### Functional Requirements

**The checked move**

- **FR-001**: Every move into or out of the quarantine (removal to quarantine and deleting for
  good, Remove app's data folders, restore) MUST run in a separate process of the app's own and
  reach each end's folder from the home folder one name at a time, confirming after each step that
  it stands in the plain folder (not a link, same disk) it looked at a moment before. Nothing
  moves before both ends are confirmed this way.
- **FR-002**: The move MUST act only by names relative to a folder it confirmed, and by steps up
  to the real folder above it, never by a path that runs down through folders it did not confirm
  at that moment. A folder swapped for a link above either end, at any moment, MUST NOT redirect
  what moves or where it goes.
- **FR-003**: A move MUST take two steps through a folder above both ends (the deepest folder they
  share, at least the home folder): first the item to a fixed staging name in that folder, then
  from there to its destination. The staging name MUST be `.MacCleaner-moving-<run>-<n>` for a
  removal and `.MacCleaner-restoring-<run>-<n>` for a restore, so the item can be found if the
  move stops between the steps. Something standing at the staging name refuses the move before
  anything moves. A move back from a protected place that was refused may retry with that name
  plus `-<16 hex>` (restore-protected-places FR-017); the search for a leftover (FR-012) MUST also
  find staging names with such a suffix.
- **FR-004**: After step one the move MUST confirm that the staging name still lies in the shared
  folder it confirmed; right before step two, that the destination's folders are still the ones it
  confirmed and that the checked object (same device and inode) stands at the staging name; and
  after step two, that the checked object stands at the destination. When not, it MUST put the
  item back at its place, by the same kind of steps and only after confirming the object at the
  staging name is the checked one, and report the item as skipped with the reason; when the
  put-back cannot be made, failed, with the place where the item is. When what lands at the item's
  place after the put-back is not the checked object (the staging name was swapped in the instant
  after the look), the move MUST move it straight out, from the confirmed folder, to a fresh
  unpredictable name in the shared folder (`.MacCleaner-other-<random>`), never by the fixed
  staging name, and say where it is and that it is not the user's item; when that fails, say that
  the object at the item's place is not the user's item. Right before that move out, it MUST look
  again: only the object it saw moves; when the user's own item stands there again, the item is
  reported as put back (or moved). (Added after the final review A, SHOULD-2; re-review RR-3.)
- **FR-005**: The move MUST refuse when anything stands at the destination name (on restore, FR-001
  of restore safety), when the item is a link, or when the item is not the checked object.
- **FR-006**: Restore MUST create missing folders on the way to the original place inside the
  move's process, by name in a confirmed folder, each confirmed right after, and remove the ones
  it made when the move does not happen, each only while it is still the folder it made.
- **FR-007**: When the move's process does not answer (it could not start, ended, or the time
  limit of one minute per move passed), the app MUST look for the checked object: at its place
  (skipped), at its destination (moved), at the staging name (put back by a new process; failed
  with that place when that fails), otherwise failed with "It may have moved; it was last seen at
  <place>".
- **FR-008**: An object that is not the checked one MUST never stay at the destination as if it
  were the item: the move takes it straight out to a fresh unpredictable name in the shared folder,
  never the fixed staging name, which another program can hold (review A, NIT-1). When that fails on a removal, the
  run's record MUST show it as "Not moved" with the reason "Another object reached Quarantine in
  its place; Mac Cleaner never restores or deletes it: remove it in Finder", and restore and purge
  MUST never touch it. This replaces the restorable "stranded" record of FR-012 in restore safety:
  with both ends confirmed, such an object can only come from another program. On restore, such
  an object left at the original place is not touched again; the item is reported with an `error`
  line that names the place, and stays out of the restored list.

- **FR-012**: When a move did not finish because the app itself stopped between the two steps,
  purge and restore MUST recognise the checked object at the item's staging name (FR-003): purge
  never records such an item as already gone, and both say where it is and that it must be moved
  back in Finder. (Added after review.)

**The Trash**

- **FR-009**: Right before Finder's move, the app MUST confirm, with no other work in between, that
  every folder above the item is a plain folder at its own path and that the item is the checked
  object. After Finder reports success, the item counts as trashed only when the checked object is
  no longer at its place, its folder is still a plain folder at its own path, and, when the Trash
  can be read, the Trash holds the checked object. Otherwise the item MUST be failed with
  "Finder reported it moved, but something else may have been moved to the Trash; check the Trash
  and use Put Back on anything you did not choose".
- **FR-010**: The window that remains between that check and Finder's own lookup of the path MUST
  be documented in SECURITY.md ("Known and accepted") and in this spec's Assumptions: Finder takes
  a path, so a swap in that instant can make it move another object to the Trash; the Trash keeps
  it with Put Back, nothing is deleted, and FR-009 reports it.

**Documentation**

- **FR-011**: SECURITY.md MUST describe the checked moves (both ends reached by name in a separate
  process, the two steps through a folder above both) and the Trash's remaining window. The
  guarded removal spec MUST point to this spec at User Story 1 scenario 2 and FR-016; the restore
  safety spec at FR-012, FR-015 and the edge case about something appearing at the original place.

### Key Entities

- **Checked move**: one item's move between its place and its quarantine entry: the home folder's
  identity, the names from the home folder down to each end's folder, the shared folder's depth,
  the item's name at each end, the staging name and the checked object's device and inode.
- **Move outcome**: moved; skipped (nothing moved, or moved and put back) with the reason; failed
  with the place where the item is; or "Not moved" for another object left in the run (FR-008).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In the reviewer's experiment (300 removals while a folder above the item is swapped
  for a link to a protected stand-in), 0 protected objects move, against 12 before this change.
- **SC-002**: With the run's `items` folder swapped instead, 0 items land in the protected
  stand-in (300 attempts), and every item is in the run or at its place.
- **SC-003**: With the original place's folder or the run's `items` folder swapped during 300
  restores, 0 objects appear in or leave the protected stand-in.
- **SC-004**: Each experiment shows both moved and refused outcomes, so the swaps really hit the
  move; the same harness with the old move reports more than 0.
- **SC-005**: Removals, restores and Remove app with no interference keep today's results in the
  existing tests, the smoke run and the end-to-end tests.

## Assumptions

- The threat model is SECURITY.md's: another program runs as the user without Full Disk Access.
  It can write and swap anything in the home folder that macOS does not protect, but cannot write
  into protected folders nor rename them. A move whose source folder is protected can therefore
  only be redirected through folders above it, which this feature closes.
- Node has no "rename relative to an open folder" call and the project uses no native modules
  (constitution). A process's current folder is tied to a folder, not a path, and the step up
  (`..`) leads to the real folder above, never through a link (research.md); this feature builds
  on those two facts.
- The item spends a moment at the staging name in a folder above both ends (often `~/Library` or
  the home folder). Another program can see it there, as it can in the quarantine today.
- If the app itself stops between the two steps (power loss), the item stays at the staging name;
  the name says which run and item it belongs to.
- The Trash keeps Finder's own move for Put Back. The remaining window: between the app's check and
  Finder's lookup of the path, a swapped folder can make Finder move another object to the Trash
  (FR-009 reports it, Put Back restores it). Replacing Finder's move with the app's own checked
  move into `~/.Trash` would close it but lose Put Back; that is left as a decision for the owner.
