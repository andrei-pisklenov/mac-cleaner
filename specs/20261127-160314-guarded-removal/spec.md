# Feature Specification: Guarded removal

**Feature Branch**: none (built before Spec Kit). Slices A, B and C came first; later changes
added the removal actions, the Quarantine page, ticking all Review items, the tool-command rules
and the action log fields of the statistics.

**Created**: 2026-11-27

**Status**: Implemented

**Input**: Retroactive specification of the built feature (2026-12-16), from
`docs/deletion-design.md` (everything except "Statistics") and `docs/PLAN.md` sections 2 (the
removal modes and confirmations), 4.3 to 4.5, milestone M2 and open question Q1.

This is the only part of Mac Cleaner that changes the user's Mac. Every step is checked again at
the moment it happens, and every step can be followed in the log. Scanning and the lists are in
[read-only-scanner](../20261127-111504-read-only-scanner/spec.md) and
[findings-report](../20261127-141652-findings-report/spec.md); the numbers about what was removed
are in [cleanup-statistics](../20261128-130511-cleanup-statistics/spec.md).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Remove Safe items with a way back (Priority: P1)

The user ticks Safe items (those that can be removed start ticked) and presses Move to Trash or
Move to Quarantine. One review screen lists the items and the total; Confirm moves them. A result
screen says what moved, what was skipped and why, and offers Undo for a quarantine move.

**Why this priority**: it is the main reason to use the app, and it must never lose data.

**Independent Test**: on a fake home, scan, move one Safe item to quarantine, press Undo; the item
is back where it was, unchanged.

**Acceptance Scenarios**:

1. **Given** a Safe item from the latest scan, **When** the user confirms Move to Quarantine,
   **Then** it leaves its place, is listed in Quarantine and the result offers Undo.
2. **Given** the same item, **When** the user confirms Move to Trash, **Then** it is in the Trash,
   Put Back in Finder restores it, and the result says the space returns when the Trash is emptied.
3. **Given** the review screen, **When** the user presses Cancel, **Then** nothing moves.

---

### User Story 2 - Every item is checked again right before it moves (Priority: P1)

Between the scan and the click, things change: an app starts, a tool rebuilds its cache, a folder
is replaced. Each item is checked again at the moment of removal; an item that fails a check is
skipped with a reason, and the rest continue.

**Why this priority**: without it, a stale report could remove the wrong thing.

**Independent Test**: scan a fake home, change a file inside a found folder, remove it; the
result says "changed since the scan, scan again" and the folder stays.

**Acceptance Scenarios**:

1. **Given** a folder that changed after the scan, **When** it is removed, **Then** it is skipped.
2. **Given** a folder replaced by a link after the scan, **When** it is removed, **Then** it is
   skipped. (Extended by [checked-moves](../20261221-121628-checked-moves/spec.md): also a folder above the item, or on the quarantine side,
   swapped for a link during the move never redirects it.)
3. **Given** the owning app runs now, or whether it runs cannot be told, **When** the item is
   removed, **Then** it is skipped, and the reason says the app runs or that it could not be
   checked.
4. **Given** a program has a file open inside the item, **When** it is removed, **Then** it is
   skipped; **Given** the list of open files cannot be taken, **Then** nothing is removed at all.
5. **Given** an item hidden with "Never suggest this" after the scan, **When** a removal names it,
   **Then** it is skipped.
6. **Given** every item of a removal is skipped, **When** the result shows, **Then** its heading
   says nothing was moved to the Trash (or quarantine), and back in the list the items are
   unticked and each row says why it was skipped.
7. **Given** an item that failed partway (for example partly deleted), **When** the result shows,
   **Then** it is listed apart from the skipped items, and back in the list its row says that it
   did not finish, that part of it may be gone and to scan again, never "Skipped".

---

### User Story 3 - Needs review items with acknowledged warnings (Priority: P2)

The user ticks Needs review items (nothing starts ticked) and presses Move to Quarantine (main
button) or Move to Trash. Step 1 shows every item's warnings, a project's folders as one row with
each folder's path; the user ticks the warning of each item to move, or one box that ticks all
when there is more than one item; only the ticked items go on, the rest stay in their list. Step 2
asks for the typed word `delete`. How step 1 shows them (each shared warning once
with the items under it, one line per item that opens for its path and folders) is in
[calm-removal-dialogs](../20261219-221756-calm-removal-dialogs/spec.md).

**Why this priority**: these items are inferred, not allowlisted, so the user must read why.

**Independent Test**: on a fake home, tick two Needs review items, tick all warnings at once, type
`delete`, move to quarantine; both are in Quarantine and neither can be deleted for good from the
list.

**Acceptance Scenarios**:

1. **Given** Needs review items, **When** a warning is not ticked or the typed word is wrong,
   **Then** the item does not move, whatever the window sent.
2. **Given** Move to Trash for Needs review items, **Then** the dialog warns that Mac Cleaner
   cannot follow them into the Trash and that Move to Quarantine keeps them restorable.
3. **Given** a request to delete Needs review items for good, **Then** it is refused.

---

### User Story 4 - Quarantine: restore, delete for good, retention (Priority: P2)

The Quarantine page lists every removal run with its items, their size and state; each run is a
row that starts closed and opens for its items
([collapsible cleanup runs](../20261219-181553-quarantine-collapsible-runs/spec.md)). The user
ticks items (or a project's folders as one row, a whole run, or Select all) and presses Restore,
or Delete for good with the typed word `delete`. Safe items are deleted for good at the first
start of the app after their retention ends; Needs review items wait until the user confirms.
Settings sets the retention.

**Why this priority**: quarantine is what makes removal reversible.

**Independent Test**: on a fake home, quarantine two items, restore one, delete the other for good
with `delete`; the first is back, the second is gone and listed as deleted.

**Acceptance Scenarios**:

1. **Given** a quarantined item whose tool already recreated its folder, **When** it is restored,
   **Then** the new folder is moved into quarantine first ("replaced on restore") and the old one
   goes back: nothing is merged or overwritten. (Changes with [restore-safety](../20261219-235718-restore-safety/spec.md): the item is
   skipped and whatever stands there stays.)
2. **Given** a run past its retention with Safe and Needs review items, **When** the app starts,
   **Then** the Safe items are deleted and the Needs review items stay, with a note that they wait
   for the user.
3. **Given** two clicks on Delete for good, **Then** the purges run one after the other and the
   record stays correct.

---

### User Story 5 - Delete Safe items for good (Priority: P3)

Delete for good, the Safe list's red button, frees the space now. The dialog says nothing can be
restored and needs the tick "I understand this cannot be undone".

**Why this priority**: it gives the space back at once, but it is the one list action without a
way back, so it is a separate, explicit choice.

**Independent Test**: on a fake home, delete one Safe item for good with the tick; without the
tick the request is refused.

**Acceptance Scenarios**:

1. **Given** the tick is missing from the request, **Then** nothing is deleted.
2. **Given** an item that could not be deleted completely, **Then** the result says "partly
   deleted; the rest stays in Quarantine", never "moved".

---

### User Story 6 - Caches only their own tool may remove (Priority: P3)

The Docker build cache, the uv cache and the pnpm store are removed by their tool's own command.
They are never ticked with other items: each runs on its own from its details, with a button that
names the command and a "cannot be undone" tick. Report-only items (Docker images, volumes,
containers) are never removed by the app.

**Why this priority**: these caches can be large, but only their tool can remove them, and it
deletes for good.

**Independent Test**: with a stand-in tool on a fake home, run the command from the item's
details; the result reports what the tool freed.

**Acceptance Scenarios**:

1. **Given** a tool command requested together with other items, **Then** the request is
   refused; a tool-command item sent among ordinary items is skipped and the rest are removed.
2. **Given** the tool fails or runs past its time limit, **Then** the result says it may have
   removed part of it.

---

### User Story 7 - Remove a whole app (Priority: P3)

The user removes an app from the Apps list (the flow is in
[app-inventory](../20261127-152045-app-inventory/spec.md)). The app goes to the Trash, or Homebrew
uninstalls it; the folders that clearly belong to it go to quarantine as Needs review items. How
its step 1 is laid out is in [calm-removal-dialogs](../20261219-221756-calm-removal-dialogs/spec.md);
a click on a data folder's row ticks it ([row-click-toggle](../20261219-225449-row-click-toggle/spec.md));
the "All data folders" box is named by its visible text ([tick-all-label-in-name](../20261220-211714-tick-all-label-in-name/spec.md)).

**Why this priority**: it is the one removal that takes an app's settings with it, so it needs
the most checks; the app list itself works without it.

**Independent Test**: on a fake home with a fixture app, remove it with its data; the app is in the
fake Trash, its data in Quarantine, and "Restore its data" brings the data back.

**Acceptance Scenarios**:

1. **Given** the app is running, unknown, part of macOS, Mac Cleaner itself, a link or outside the
   Applications folders, **Then** nothing is removed.
2. **Given** the app cannot be moved (it needs an admin password, Homebrew failed, it is still in
   place), **Then** none of its data moves and the result offers Show in Finder where it helps.
3. **Given** the app and its data were removed, **When** the user restores the run in Quarantine,
   **Then** the data folders go back (the result screen's "Restore its data" is in app-inventory).

---

### User Story 8 - History (Priority: P3)

History lists the latest steps (the last 300 log lines): confirmations, moves, restores,
deletions, skips and stops, newest first, with what
came from the command line marked and, for deletions, how much more free space macOS reported.

**Why this priority**: every step can be followed afterwards; it changes nothing itself.

**Independent Test**: after a removal and an Undo, History shows the confirmation, the move and the
restore.

**Acceptance Scenarios**:

1. **Given** a removal with one skipped item, **When** the user opens History, **Then** it shows
   the confirmation, each move and a "Skipped" line with the reason, newest first.
2. **Given** a project's folders moved in one action, **Then** History shows them as one entry
   that opens to list each folder.

### Edge Cases

- The quarantine record or the log cannot be written (disk full): nothing moves.
- The record could not be updated after a move: the moved item still counts as moved and stays
  restorable.
- The item is on another disk than the quarantine: never copied; it is reported as failed.
  (Changes with [restore-safety](../20261219-235718-restore-safety/spec.md): reported as skipped.)
- The moved item turns out not to be the one checked: it is put back and reported as failed.
  (Changes with [restore-safety](../20261219-235718-restore-safety/spec.md): skipped when put back; when the put-back fails, failed and kept in
  Quarantine as a restorable Needs review item. Changes again with [checked-moves](../20261221-121628-checked-moves/spec.md): the move only
  ever moves the checked object; another object left in the run is recorded as not moved, never
  restored or deleted.)
- Something stands at the original place on restore and a program uses it, or that cannot be
  checked: the item is not restored. (Changes with [restore-safety](../20261219-235718-restore-safety/spec.md): anything standing
  there skips the item.)
- A folder on the way to the original place became a link: the item is not restored.
- Parts of a quarantined item cannot be deleted (owned by another user): it stays "partly
  deleted", is never restored as a whole, and only a confirmed purge tries again.
- A quarantine record is damaged or tampered with: it is not trusted; folders without a valid
  record are shown and never deleted automatically.
- The rule changed since the scan (new version): the item is skipped.
- The user quits or closes the window while a removal, restore or purge runs: the app asks to keep
  it open or to quit when done.
- Another installed copy of an app uses its data folders: the data stays.

## Requirements *(mandatory)*

### Functional Requirements

**Who may remove what**

- **FR-001**: Only one part of the system MAY move, delete, copy or truncate the user's files; the
  build MUST reject such calls anywhere else, apart from named, commented exceptions.
- **FR-002**: Removal MUST act only on findings of the latest scan, chosen by ID; the window sends
  IDs and confirmations, never paths to act on. (Removing an app names the ticked data folders by
  their displayed place, used only to look them up in the latest scan.) The latest scan MUST be
  read with the user's exclusions applied every time
  ([exclusions](../20261204-164216-exclusions/spec.md)).
- **FR-003**: The list and the action MUST come from the rule, never from the report; report-only
  and System items MUST be refused ([system-list](../20261204-163144-system-list/spec.md)).
- **FR-004**: The window MUST offer, per list: Safe: Move to Trash (main), Move to Quarantine,
  Delete for good; Needs review: Move to Quarantine (main), Move to Trash. No button is a bare
  "Delete". The button pressed MUST decide the mode; there is no removal-mode setting. Each list
  MUST have a select-all checkbox. (Changes with [tick-all-label-in-name](../20261220-211714-tick-all-label-in-name/spec.md): it is named by
  its visible text, "Select all · <n item(s)>".)
- **FR-005**: Safe items MUST need one review screen and Confirm; Delete for good MUST also need
  the "cannot be undone" tick, carried in the request and checked again when it arrives, not
  only in the window.
- **FR-006**: Needs review items MUST need, for every finding, an acknowledgement of its warnings
  and the typed word `delete`, checked again when the request arrives; they MUST never be deleted for
  good from their list and MUST go in a removal run of their own (the removal guard refuses a
  request that mixes them with other items to move, whatever its caller checked).
  (Changes with [protected-place-warning](../20261221-121023-protected-place-warning/spec.md): going to quarantine, items from a place macOS
  privacy protection guards get a note on both steps that other programs can read them there.)

**Checks at removal time**

- **FR-007**: For each item the system MUST run the rule again with fresh facts and skip the item
  unless the rule still proposes the same place with nothing to wait for. The rules, and the fresh look
  at an app, MUST run in a scan process: when macOS does not answer for a folder they need, the item
  is skipped (the app is kept) and the app stays usable ([Home](../20261228-144920-home-disk-map/spec.md) FR-005).
- **FR-008**: The item MUST pass the scanner's place checks again: exists, not a link, inside the
  rule's roots and the home folder, same disk as its root, owned by the user, not protected.
- **FR-009**: The item MUST be the same object as scanned, with the same size, file count and no
  change inside after the scan; otherwise it is skipped as "changed since the scan".
- **FR-010**: No program may have a file open or its working folder inside the item; the list of
  open files MUST be taken once per run, after the slow checks, and when it cannot be taken
  nothing moves. A listing that does not finish within its time limit counts as not taken, also when
  the listing program does not end: the request MUST be answered, not wait for it.
- **FR-011**: A failed check MUST skip that item with a reason; the other items continue.

**Quarantine**

- **FR-012**: Moving to quarantine MUST be a move on the same disk, never a copy; an item on
  another disk MUST NOT be moved and is reported as failed. (Changes with
  [restore-safety](../20261219-235718-restore-safety/spec.md): reported as skipped.)
- **FR-013**: Each removal MUST create its own run with a record written before anything moves;
  if the record or the log cannot be written, nothing moves. (Changes with
  [data-files-no-links](../20261221-122204-data-files-no-links/spec.md): the record, the log and the run folders are written only by
  identity from the home folder, never through a link; a link there counts as a record that cannot
  be written.)
- **FR-014**: Delete for good MUST be a quarantine move followed by an immediate deletion, so it
  passes the same checks.
- **FR-015**: Mac Cleaner itself MUST delete files only inside its quarantine, only entries its
  records list, and links inside MUST be removed as links, never followed. (Changes with
  [purge-never-follows-links](../20261220-225901-purge-never-follows-links/spec.md): also not a
  link swapped in while the delete runs; a folder that changed stops the delete.)
- **FR-016**: Restore MUST put the item back at its original place, recreating missing parent
  folders; whatever stands there now MUST be moved into quarantine first as a Needs review entry,
  only when no program uses it. (Changes with [restore-safety](../20261219-235718-restore-safety/spec.md): restore never
  moves aside; the item is skipped, and a whole-run restore takes only what the removal moved.
  The move back reaches both ends by name and never follows a folder swapped for a link:
  [checked-moves](../20261221-121628-checked-moves/spec.md).)
- **FR-017**: Safe items MUST be deleted automatically after the retention (default 30 days;
  Settings offers 7, 14, 30, 60 or 90); Needs review items MUST stay until the user confirms
  their deletion, and the Quarantine page MUST say so. Folders in quarantine without a valid
  record MUST be shown and never deleted by the app.
- **FR-018**: The Quarantine page MUST let the user tick items, a project's folders as one row,
  or all, and Restore or Delete for good (typed `delete`); partly deleted items can only be
  deleted again. How runs open and close is in
  [collapsible cleanup runs](../20261219-181553-quarantine-collapsible-runs/spec.md).
  (Changes with [protected-place-warning](../20261221-121023-protected-place-warning/spec.md): items from a place macOS protects, and their
  run, say that other programs can read them there.)
- **FR-019**: Remove, restore and purge requests MUST run one at a time, and two purges or
  restores of one run MUST never overlap, also when the app and the command line run at once: a
  second process waits a few seconds for the run, then refuses with a clear message (the
  automatic purge passes over that run until its next start).
- **FR-020**: Removing findings and purging MUST show progress item by item for each step
  (checking, moving, deleting, running a tool), with titles only, never paths. Removing an app
  shows a bar without a count.

**Trash, tool commands and apps**

- **FR-021**: Move to Trash MUST use Finder's own move after the same checks, MUST be logged
  before anything moves, and MUST report a failure when the item is still in place. (Changes with
  [restore-safety](../20261219-235718-restore-safety/spec.md): an item still in place is skipped, and a log line that
  cannot be written aborts the request.) Where no
  Trash is available (the command line), Trash mode MUST be refused.
- **FR-022**: A tool command MUST run only for a Safe item named on its own in the request, with
  the "cannot be undone" tick; the command MUST come from the rule, and the tool only from fixed
  places. The rule MUST run again first. The removal guard refuses a request that names a tool
  command together with anything else.
- **FR-023**: Removing an app MUST need one tick for the warnings and the typed word `delete`; it
  MUST check the app again (same bundle ID, version and Homebrew cask, not running) and remove
  only data folders matched by bundle ID, a known place or the IDE's own product info. Each data
  folder is checked again: inside the home folder, not denied, owned by the user, with the size
  and newest change the scan saw (device, inode and file count are not compared, unlike a
  finding). (Changes with [protected-place-warning](../20261221-121023-protected-place-warning/spec.md):
  the warning names a ticked data folder from a place macOS protects, such as the sandbox
  container.)
- **FR-024**: One list of open files MUST be taken: a file open inside the app stops everything,
  a data folder in use is skipped. The app MUST go first; if it does not go, nothing else moves.
  Its data MUST go into one quarantine run as Needs review items.

**Record and result**

- **FR-025**: Every move, restore, replacement, deletion and tool command MUST be appended to the
  action log with the source (app or command line), the `path` field written relative to the home
  folder. Removing findings also logs its request, each skipped item and a stop; purges log their
  request, counting only the items they delete, and a purge that deletes nothing (the automatic
  purge of a run that holds only Needs review items) writes no line. Removing an app logs its
  request, then one outcome for the app: `trash`, `command` (Homebrew) or `error` (Homebrew failed
  or was not found, the Trash move failed with the bundle still in its place, or the app's place
  is not empty after the move); a refusal before
  the request line is one `abort` line, and each data folder that stayed one `skip` line.
  Restoring logs each item it passes over as a `skip` line (a move that failed halfway as
  `error`), and a run without a valid record as `abort`. A request the app's main process
  refuses (not valid, no scan yet, a missing confirmation, stopped by an error) is one `abort`
  line with a fixed reason or the error's text, never anything from the window's request; in a
  smoke run on the real home folder the refusal writes nothing at all. Every `reason` is written
  with `~` for the home folder, like `path`. Scans are not logged. (Not logged today: a Needs
  review item the automatic purge passes over; and a findings removal's `skip` line carries only
  `findingId` and `reason`, not the `ruleId`, `path` or `bytes` its move lines have.)
- **FR-026**: The result MUST list what moved, what was skipped and why, and offer Undo for a
  quarantine move. When every item was skipped, its heading says nothing was moved, named after
  the button pressed ("Nothing was moved to the Trash"), never "0 items deleted". Skipped items
  stay in their list, unticked, with the reason on their row until the next scan. An item that
  failed partway is listed apart in the result ("Did not finish, part of it may be gone; scan
  again") and stays in its list, unticked, with that note and its reason on its row; a project row
  shows a member's "did not finish" note before a skipped one. History MUST show the log newest first, a project's folders as one entry.
  (Which items count as skipped and which as failed changes with
  [restore-safety](../20261219-235718-restore-safety/spec.md).)
- **FR-027**: While a removal, restore or purge runs, closing or quitting MUST wait for the user's
  choice: keep the app open, or quit when it is done.

### Key Entities

- **Removal request**: finding IDs, the mode (quarantine, Trash, delete for good), the typed word
  and acknowledged IDs for Needs review items, the tool command chosen on its own, the
  "cannot be undone" tick.
- **Quarantine run**: one removal; its record lists every item with its original place, size,
  list, group, state and dates, and the date after which Safe items are deleted.
- **Quarantine item**: states pending, moved, restored, deleted, partly deleted, not moved.
- **Action log event**: one line per step, appended, never rewritten.
- **Retention**: days quarantine keeps Safe items, a setting in the app; the command line always
  uses 30 days.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In the test suite, 100% of items that changed, became links, are in use, are
  hidden or whose owner runs after the scan are skipped, and nothing else moves with them.
- **SC-002**: A restored item is the same object at the same place as before its removal.
- **SC-003**: Moving an item into quarantine never copies its data, whatever its size.
- **SC-004**: When the record, the log or the list of open files cannot be produced, zero items
  move.
- **SC-005**: Lint reports zero file-changing calls outside the removal module and the named
  exceptions.
- **SC-006**: No Needs review item is ever deleted for good without the user's confirmation in
  Quarantine.

## Assumptions

- Quarantine sits on the same disk as the home folder; items elsewhere are skipped.
- The open-files check is a snapshot: a program that starts a moment later can still be affected.
- Requests are queued one at a time within one process; across processes (the app and the command
  line) only purges and restores of the same run are kept apart, by a lock file in the run folder.
  A lock whose process is gone, or that was written before the Mac last started, is taken over; a
  process ID reused by another program after a crash without a restart can keep a run refused
  until that program ends. When the lock file cannot be written (a full disk, a read-only folder),
  the purge or restore goes ahead without it, kept apart only within its own process: a full disk
  is when the user most needs to purge.
- Apps that need an admin password are not moved; admin prompts are future work (M3), like
  System removal ([system-list](../20261204-163144-system-list/spec.md)).
- The command line removes only Safe items through a confirmed plan, never to the Trash and never
  by a tool command ([command-line](../20261127-160114-command-line/spec.md)).
