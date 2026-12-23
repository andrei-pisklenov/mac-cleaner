# Feature Specification: App inventory (Apps and folders)

**Feature Branch**: none (built before Spec Kit); in the first version, later extended with the
shared JetBrains folders

**Created**: 2026-11-27

**Status**: Implemented

**Input**: Retroactive specification of the built feature (2026-12-16), from PLAN.md §2 (table row
"Big apps & items"), §2.1 "Unused apps", §2.2 "App footprint", the app inventory part of M1 and the
first bullet of M3, and deletion-design.md "Removing an app (slice C)" (user-facing part only).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See every app with everything it keeps (Priority: P1)

After a scan, the user opens Apps and folders and sees every app installed in the Applications
folders, largest first, each with the size of the app plus the data it keeps in the home folder.
The details of an app show each folder that belongs to it, why it belongs to it, and how big it is.

**Why this priority**: an app's real size is often its data, not its bundle. Seeing the whole
footprint, and how sure the match is, is what makes any later decision possible.

**Independent Test**: scan a fake home with apps in its Applications folder and data folders named
after their bundle IDs and app names; the list shows each app with the right total and parts.

**Acceptance Scenarios**:

1. **Given** an app whose data folder is named after its exact bundle ID, **When** the scan
   finishes, **Then** that folder is listed under "Belongs to" the app and counted in its total.
2. **Given** a folder that only matches the app's name, **When** the user opens the app's details,
   **Then** the folder is listed under "Matched by name only", marked as a guess, and not counted.
3. **Given** a data folder that is a symbolic link pointing outside the home folder, **When** the
   scan finishes, **Then** it is not listed and not counted.
4. **Given** any listed part, **When** the user clicks its folder button, **Then** Finder shows it.

---

### User Story 2 - Find apps that are not used any more (Priority: P2)

The user wants to know which apps they have not opened for a long time. The list marks each app as
In use, Unused, Unknown, Running or Part of macOS, and filters by Unused and Last use unknown.

**Why this priority**: unused apps with their data are often the largest single gains, but a wrong
"unused" label would push the user to remove an app they need.

**Independent Test**: give fixture apps Spotlight dates older and newer than the threshold and one
app with no date; check the labels, the filters and the count on the Overview.

**Acceptance Scenarios**:

1. **Given** an app last opened 200 days ago and a threshold of 180 days, **When** the list is
   shown, **Then** the app is "Unused" and its details say how many days it was not opened and when
   its data last changed; each data folder shows when it was created and updated
   ([created and updated dates](../20261219-182526-finding-dates/spec.md)).
2. **Given** an app with no last-use date from Spotlight, **When** the list is shown, **Then** it
   is "Unknown", never "Unused", and its details say that no date does not mean unused.
3. **Given** the user moves the "Unused after" slider, **When** it is let go, **Then** the labels,
   filters, Overview card and sidebar count follow the new threshold and the value is saved.
4. **Given** an app that is running or ships with macOS, **When** the list is shown, **Then** it is
   never "Unused".

---

### User Story 3 - Remove an app and everything of it (Priority: P2)

From an app's details the user removes the app together with the data folders that clearly belong
to it. The app goes to the Trash (or Homebrew uninstalls it), the data goes to quarantine as
Needs review items. How the removal is checked and recorded is in
[guarded removal](../20261127-160314-guarded-removal/spec.md).

**Why this priority**: removing an app by hand leaves its data behind; removing the data by hand
risks taking another app's folders.

**Independent Test**: on a fake home, remove a fixture app with the wrong confirmation word (refused),
then with "delete"; the app is in the stand-in Trash and its own data in quarantine.

**Acceptance Scenarios**:

1. **Given** an app that is not running, **When** the user opens "Remove <app>…", **Then** step 1
   lists the app, each data folder that belongs to it (all ticked, except Docker's disk since
   [docker-space-explained](../20261223-160139-docker-space-explained/spec.md)), what stays and why, and a
   warning that settings and sign-ins in the ticked folders go with it; Continue needs "I understand".
2. **Given** step 2, **When** the user types `delete` and confirms, **Then** the app moves to the
   Trash or is uninstalled by Homebrew, and the ticked folders move to quarantine.
   Any other word of that length (`Delete`) keeps the button off and shows "Type the word delete
   in lowercase, nothing else.", as the Needs review and Quarantine confirmations do.
3. **Given** the result, **When** the user clicks "Restore its data", **Then** the data folders go
   back, and the window says how the app itself comes back (Put Back in Finder, or
   `brew install --cask`).
4. **Given** an app that is part of macOS, running, of unknown running state, or Mac Cleaner itself,
   **When** the user looks at its details, **Then** no removal is offered, or it is refused with
   the reason. (Which apps the checks refuse at the moment of removal is in guarded removal,
   User Story 7.)

---

### User Story 4 - Folders two JetBrains builds share stay with both (Priority: P3)

Two builds of a JetBrains IDE can use one data folder name (a rollback copy the JetBrains Toolbox
keeps, two builds side by side). Removing one build must not take the other's settings, plugins
and caches.

**Why this priority**: a rare case, but the loss (settings and plugins of an IDE still in use)
cannot be undone by the user without a backup.

**Independent Test**: two fixture IDE builds with one data folder name; the folders show as
"Shared with another app", are not counted, and removal of either build leaves them.

**Acceptance Scenarios**:

1. **Given** two installed builds with one data folder name, **When** the user opens either one,
   **Then** the folders are under "Shared with another app", with the other build named.
2. **Given** the other builds cannot be listed completely, **When** the scan finishes, **Then** the
   folders count as shared.
3. **Given** a shared folder sent in a removal request, **When** removal runs, **Then** it is skipped
   with the reason, also when the sharing build appeared after the scan.

### Edge Cases

- An app without a valid bundle ID: its ID comes from its path (home folder as `~`); only name
  matches are found, and its running state is unknown, so it is not removed (FR-011). A bundle ID
  not in reverse-DNS form (fewer than three labels, such as `Google`), or a folder whose name on
  disk differs from the ID in case, gives only name matches.
- Two copies of one app (same bundle ID): both are listed with their own IDs; removing either keeps
  the data folders, and the dialog says so. When Spotlight cannot check for other copies, the
  data stays too.
- A copy of an app or a JetBrains build in the Trash is not counted as installed.
- A bundle ID or data folder name from the app's own files that would reach outside its folder
  (separators, `..`) is ignored.
- Parts on the deny-list, not owned by the user or outside the home folder are never listed.
- A data folder changed since the scan, partly unreadable, or with files open: that folder is skipped,
  the rest go on. Files open inside the app itself: nothing moves.
- Homebrew fails to uninstall, the Trash move fails with the same bundle still in its place, or the
  app is still in its place after the move: nothing else moves; the result says what to try. The
  data follows only when nothing at all stands at the app's place after the move (also after
  Finder reported an error); another bundle there, or a place that cannot be read, keeps the data.
- The action log cannot be written: nothing moves.
- An app that only looks like a Homebrew cask by its name: the list, the dialog and removal use
  Homebrew only when Homebrew's own record links to exactly this app; otherwise the app goes to the
  Trash. When that record appeared or went away since the scan, nothing moves (scan again).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The scan MUST list every app in `/Applications` and `~/Applications`, and one folder
  below them, after the cleanup rules have run, and only read while doing so.
- **FR-002**: For each app the list MUST show its name, version, bundle ID, origin (App Store,
  Homebrew cask, macOS, or downloaded), last-open date and open count from Spotlight when known,
  whether it is running (or unknown), and whether it has extensions that work without opening it.
- **FR-003**: A data folder MUST count as the app's only when it is named after the exact bundle ID
  in a known Library location, is a data folder this app is known to use, or comes from a JetBrains
  IDE's own product information. Folders matched by name only MUST be shown apart and not counted.
- **FR-004**: A part MUST be listed only when it exists, is not a symbolic link, resolves strictly
  inside the home folder, is not on the deny-list and is owned by the user.
- **FR-005**: A JetBrains data folder another installed build uses, or whose sharing cannot be ruled
  out, MUST show as "Shared with another app", naming the other builds, and MUST NOT be counted or
  removed with either build.
- **FR-006**: The list MUST be sorted by app plus counted data, largest first, and MUST offer the
  filters All, Unused and Last use unknown with their counts.
- **FR-007**: An app MUST be "Unused" only when Spotlight has a last-open date older than the
  threshold, it is not running and it is not part of macOS. An app without a date MUST be "Unknown".
- **FR-008**: The threshold MUST default to 180 days, be adjustable from 30 to 730 days in steps of
  10 in the list and in Settings, and be saved when the slider is let go.
- **FR-009**: The Overview MUST show the number and size of unused apps with their data, and how
  many apps have no known last use; the sidebar entry MUST show the number of unused apps.
- **FR-010**: Removing an app MUST need a ticked warning and the typed word `delete`, checked
  again by the app itself, whatever the window sent.
- **FR-011**: Removal MUST be refused for apps that are part of macOS, Mac Cleaner itself, apps
  outside the Applications folders (and one level below), links, running apps and apps whose
  running state is unknown; a fresh look at the app MUST find the same bundle ID, version and
  Homebrew cask.
- **FR-012**: The app MUST go first: to the Trash, or through `brew uninstall --cask` when
  Homebrew's record links to exactly this bundle and the list shows the app as a Homebrew cask
  (an App Store app goes to the Trash). If it does not go, nothing else MUST move. When the cask
  installed other apps that are still there, removal MUST be refused, naming them, since
  `brew uninstall --cask` would remove them all.
- **FR-013**: Only the ticked data folders that belong to the app MUST go, to quarantine as one run
  of Needs review items, never purged automatically; name-only and shared folders MUST always stay.
  (Changes with [protected-place-warning](../20261221-121023-protected-place-warning/spec.md): a data folder from a place macOS privacy
  protection guards, such as the sandbox container, is marked, and Remove app says that other
  programs can read it in quarantine.)
- **FR-014**: The result MUST list what moved and what was skipped with the reason, and offer
  "Restore its data" and, when the app needs an admin password, "Show in Finder".
- **FR-015**: Paths in the home folder MUST reach the window with `~`; the window MUST name an app
  by its ID and its parts by ID or `~` path, never choose anything by an absolute path.

### Key Entities *(include if feature involves data)*

- **App entry**: one installed app: name, bundle ID, version, location, origin, Homebrew cask, last
  use and count, running state, extensions, part of macOS, app size, counted data size, size of
  name-only matches, total, newest change in its data, and its parts.
- **App part**: the app itself or one folder or file of it, with its label, match kind, strength,
  size, newest change and, when another app uses it, who.
- **Match kind**: the app, bundle ID, known folder, IDE data (strong); name only (weak).
- **Unused threshold**: days without opening after which an app counts as unused; one setting.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of apps without a Spotlight date show as "Unknown"; none shows as "Unused".
- **SC-002**: No folder matched by name only, and no folder shared with another installed build, is
  ever counted in an app's total or removed with it (fixture tests for both).
- **SC-003**: From the list, the user sees an app's whole footprint and where each part is in one
  click.
- **SC-004**: When the app itself cannot be moved or uninstalled, 0 data folders move.
- **SC-005**: Every removed data folder can be restored from the result or from Quarantine until the
  user deletes it there.

## Assumptions

- Apps live in `/Applications` and `~/Applications`; apps elsewhere are not listed.
- Spotlight's last-open date is the only "last use" signal; the newest change in the app's data is
  shown to help, but does not decide "Unused".
- Only data in the home folder is looked at; system-wide data of an app is not part of its footprint.
- Admin-owned apps are removed by the user in Finder; admin prompts are a later milestone.
- The largest folders, once planned in the same list, are the
  [Large folders](../20261204-165329-large-folders/spec.md) view.
- The command line lists apps and unused apps (fixed 180 days) but does not remove them; see
  [command line](../20261127-160114-command-line/spec.md).
