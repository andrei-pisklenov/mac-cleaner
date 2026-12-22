# Feature Specification: A warning when an item from a place macOS protects goes to quarantine

**Feature Branch**: `claude/protected-warning`

**Created**: 2026-12-21

**Status**: Implemented

**Input**: User description: "Warn when an item from a place macOS privacy protection guards goes
to quarantine." Found in the final safety review (F3). Some places in the home folder are guarded
by macOS privacy protection: another program can read them only with Full Disk Access or, for an
app's container, with the user's consent. Mac Cleaner offers Needs review items from two of them
(older iPhone and iPad backups, sandbox containers of uninstalled apps), and Remove app takes an
app's sandbox container with it. All of these go to Mac Cleaner's quarantine, in Application
Support, which macOS does not guard. There any program running as the user can read them:
messages, photos and app data. Needs review items wait there until the user deletes them, and
nothing tells the user. The owner approved "a warning when a protected item goes to quarantine".

Amends the confirmation dialogs of the [calm removal dialogs](../20261219-221756-calm-removal-dialogs/spec.md)
feature (FR-008, FR-009, FR-010: one more note when it applies), the
[guarded removal](../20261127-160314-guarded-removal/spec.md) feature (User Story 3, User Story 4,
User Story 7), the [app inventory](../20261127-152045-app-inventory/spec.md) feature (an app's data
folders), the [collapsible cleanup runs](../20261219-181553-quarantine-collapsible-runs/spec.md)
feature (what a run row shows) and the [command line](../20261127-160114-command-line/spec.md)
feature (`scan --json`). What the app checks and moves, the quarantine's place and the retention
rules stay as they are.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Told before an item from a protected place goes to quarantine (Priority: P1)

The user ticks an older iPhone backup in Needs review and presses Move to Quarantine. Both steps
of the confirmation show one short, calm note that names the backup and says: while in
Quarantine, other programs on this Mac can read it (macOS protects it only in its own place);
delete it for good when you are sure. The user can go on, go back, or choose Move to Trash
instead. Items from ordinary places show no such note.

**Why this priority**: it is the finding: the user gives up a protection without knowing it.

**Independent Test**: on a fake home with two backups of one device, move the older one to
quarantine: both steps show the note naming it; the same with Move to Trash, or with an installer
from Downloads, shows no note.

**Acceptance Scenarios**:

1. **Given** Needs review items going to quarantine, one of them from a protected place, **When**
   step 1 or step 2 shows, **Then** one note names that item and says that while in Quarantine
   other programs on this Mac can read it, that macOS protects it only in its own place, and to
   delete it for good when the user is sure.
2. **Given** several such items, **Then** the note names them (the first three, then "and N
   more") and speaks of them in the plural.
3. **Given** only some items ticked in step 1, **Then** the note follows the items the heading
   counts (the ticked ones, or all while none is ticked), and disappears when none of those
   comes from a protected place.
4. **Given** Move to Trash, or items that all come from ordinary places, **Then** no such note
   shows.
5. **Given** the note, **Then** what the user must tick and type, and what moves, stay as before:
   the note asks for no tick of its own.

---

### User Story 2 - Told when Remove app takes a protected data folder (Priority: P1)

The user removes an app whose sandbox container is among the ticked data folders. Step 1 of Remove
app says, in its warning, that the container comes from a place macOS protects and the same two
sentences. Unticking the container removes the sentence.

**Why this priority**: Remove app moves a container to quarantine as often as the leftovers rule
does, under the same warning tick.

**Independent Test**: give the fake home's app a sandbox container; open Remove app: the warning
names the container and says it; untick the container: the sentence goes.

**Acceptance Scenarios**:

1. **Given** Remove app with a ticked data folder from a protected place, **When** step 1 shows,
   **Then** its warning names that folder by its label and says that while in Quarantine other
   programs on this Mac can read it (macOS protects it only in its own place) and to delete it
   for good when the user is sure.
2. **Given** no ticked data folder from a protected place, **Then** the warning is as before.

---

### User Story 3 - The Quarantine page marks such items (Priority: P2)

On the Quarantine page, an item from a protected place that is still in quarantine says, under its
path, that other programs on this Mac can read it here. A run that holds such an item says so on
its row, also while the run is closed, with the advice to delete them for good when sure. This
holds for runs made before this version too, because the mark follows from where the item came
from.

**Why this priority**: the items stay until the user deletes them; the page is where the user
decides that.

**Independent Test**: after User Story 1 moved the backup, the Quarantine page's run says it holds
an item from a place macOS protects; opened, the backup's row says other programs can read it
here; after it is restored or deleted for good, neither shows.

**Acceptance Scenarios**:

1. **Given** a run with an item in quarantine from a protected place, **When** the page shows,
   **Then** the run shows a short note (also while closed), and the item's row, once open, says
   other programs on this Mac can read it here.
2. **Given** the item is restored or deleted for good, **Then** neither the row's line nor the
   run's note shows for it.
3. **Given** a run recorded before this version with such an item, **Then** it is marked the same
   way.

---

### User Story 4 - Scripts and agents see the mark (Priority: P3)

`scan --json` marks findings and app data folders from protected places in its full report, so a
script or an agent that reads it can tell the user why to keep them out of quarantine. The
command line never removes Needs review items, and its summary (what the `clean-my-mac` skill
reads) stays as it is.

**Why this priority**: the command line never moves these items; the mark is information only.

**Independent Test**: on a fake home with an older backup, the full JSON report's finding for it
is marked; an installer's finding is not.

**Acceptance Scenarios**:

1. **Given** a scan with a finding from a protected place, **When** the full JSON report is
   written, **Then** that finding (and an app's data folder from such a place) carries the mark,
   and other findings carry none.

### Edge Cases

- A place whose name only starts like a protected one (a folder named `ContainersOld` next to
  `Containers`): not protected.
- The protected folder itself (`~/Library/Containers`) is never a candidate (deny-list); the mark
  is for what lies inside it. The backups folder and everything inside it are marked.
- A different spelling of the same path (other letter case): marked, as macOS treats it as the
  same place.
- A tool command or report-only item has no path: never marked.
- A Safe item from a protected place: no rule offers one today; if one did, the Safe confirmation
  in quarantine mode shows the same note.
- An item that changed or is open is skipped by the guard as before; the note only informs.
- A group of a project's folders: project folders do not lie in protected places; if one did,
  its row would be named in the note like any item.
- A forged quarantine record naming a protected place: only adds a warning; nothing else follows
  from the mark.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The app MUST treat a path as coming from a protected place when it lies inside
  `~/Library/Containers` or `~/Library/Group Containers`, or is or lies inside
  `~/Library/Application Support/MobileSync`, compared without regard to letter case. Every place
  on the list MUST cite an Apple source or a recorded test that a program without Full Disk Access
  cannot read it; places a program without Full Disk Access can read MUST NOT be on it.
- **FR-002**: Every finding with a path from a protected place, and every data folder of an app
  from such a place, MUST carry a mark derived from its real path when the scan reports it.
  Findings without a path MUST carry none.
- **FR-003**: Each item on the Quarantine page MUST carry the same mark, derived from its recorded
  original place when the page is read, so runs recorded before this version are marked too. (Changes
  with [data-files-no-links](../20261221-122204-data-files-no-links/spec.md): the recorded place is
  also read as the disk resolves it, from its deepest existing folder, so a respelled record or a
  linked folder on the way cannot hide the mark.)
- **FR-004**: The Needs review confirmation in quarantine mode MUST show, on both steps, one note
  when one of the items it would move is marked: it names the marked items (at most three, then
  "and N more") and says, in at most two sentences after the names, that while in Quarantine other
  programs on this Mac can read them, that macOS protects them only in their own place, and to
  delete them for good when the user is sure. The Safe confirmation in quarantine mode MUST show
  the same note when a marked item is in it.
- **FR-005**: The note MUST NOT show for Move to Trash, for deleting for good, for tool commands,
  or when no item it would move is marked; it MUST NOT add a tick, change the typed word or change
  which items move.
- **FR-006**: Remove app's step 1 warning MUST add the same sentences, naming the marked ticked
  data folders by their labels, while at least one ticked data folder is marked.
- **FR-007**: The Quarantine page MUST say, under the path of each marked item still in
  quarantine, that other programs on this Mac can read it here, and MUST show on the row of a run
  that holds such an item, also while the run is closed, one short note with the advice to delete
  them for good when sure. Restored, deleted and partly deleted items MUST NOT be counted.
- **FR-008**: The full JSON report of `scan --json` MUST carry the mark on marked findings and app
  data folders; the summary and the plans stay as they are.
- **FR-009**: `SECURITY.md` MUST say that items moved to quarantine lose the protection macOS
  gave their place, which places the app marks, and that macOS may protect other places it does
  not know of.

### Key Entities

- **Protected-place mark**: a yes on a finding, an app's data folder or a quarantine item, derived
  from its path; never stored, never trusted for anything but showing the note.
- **Protected places**: the closed list of FR-001, each with its source. (Since
  [restore-protected-places](../20261221-125240-restore-protected-places/spec.md) FR-016 these places are the marked entries of one
  list that restore's refusals share; the warning still uses only them.)

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In 100% of confirmations that would move a marked item to quarantine, the user sees
  the note naming it before the final button, on both steps.
- **SC-002**: 0 notes show for Move to Trash, deleting for good, or items from ordinary places.
- **SC-003**: Every marked item still in quarantine is marked on the Quarantine page, from the
  run's closed row down to the item's row, including runs recorded before this version.
- **SC-004**: The note adds no step, tick or typed word: confirming takes the same actions as
  before.

## Assumptions

- The owner's approved text is used as written for one item: "While in Quarantine, other programs
  on this Mac can read it (macOS protects it only in its own place). Delete it for good when you
  are sure." The plural form changes only "it" to "them" and "its" to "their".
- The list of places is closed and small (FR-001): Apple documents the protection of app
  containers (macOS 14 and later) and app group containers (macOS 15 and later); the backups
  folder was tested on macOS 27.3 with a program without Full Disk Access, and the backups rule
  already says it needs Full Disk Access. Web storage, web data and app scripts folders that Remove
  app takes were readable without Full Disk Access in the same test, so they are not marked.
- macOS protects more places than the list (Apple's own data, which the rules never offer, and on
  macOS 27.3 some ordinary apps' folders in Application Support). The app cannot test protection
  itself while it has Full Disk Access, so the rest is covered by a general sentence in
  `SECURITY.md`, not by a guess.
- The Trash looked protected in the same test, but the note does not say so: one test on one
  version is not enough to promise it. Whether to name Move to Trash as the way to keep the
  protection is left to the owner.
- No clarification round: the owner approved the shape and the text; the rest follows the existing
  dialogs' style.
