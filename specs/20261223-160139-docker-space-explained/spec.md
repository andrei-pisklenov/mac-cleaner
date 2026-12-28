# Feature Specification: Docker's space, explained

**Later changed by**: [cleanup commands](../20261228-145953-cleanup-commands/spec.md): the item also shows every
Docker cleanup command, for the user to run

**Feature Branch**: none (built on `main`)

**Created**: 2026-12-23

**Status**: Implemented

**Input**: User description: "Explain Docker's space clearly, adding no new deletion. (1) When Docker
is installed but not running, show a report-only item with the real size of Docker Desktop's data and
the next step: open Docker and scan again. Never count it twice with the Unused apps total. (2) When
Docker runs, show a breakdown of images, containers, volumes and build cache, and how freed space
returns to macOS. (3) On the Apps page and in the app removal dialog, name what Docker's data folder
holds, warn about it specifically and leave that folder unticked by default."

Docker Desktop keeps everything in one disk file that can take tens of gigabytes. Until now a scan
with Docker closed only said "not checked", with no size, and Remove app ticked the folder with that
file as "Sandbox container", without a word about the databases it may hold.

Amends the [read-only scanner](../20261127-111504-read-only-scanner/spec.md) (one more report-only
item, totals), the [app inventory](../20261127-152045-app-inventory/spec.md) (User Story 3, FR-013: a
folder that starts unticked) and the [command line](../20261127-160114-command-line/spec.md) (totals,
`scan --json`).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See Docker's space with Docker closed (Priority: P1)

The user scans while Docker Desktop is closed. Needs review shows "Docker's disk space" with the
space it really uses on disk, says Docker is not running, and says to open Docker and scan again to
see what is inside.

**Why this priority**: this is the question that started the feature: tens of gigabytes, and the app
seemed not to know about them.

**Independent Test**: scan a fake home with Docker Desktop installed, its data folder present and
Docker not answering.

**Acceptance Scenarios**:

1. **Given** Docker Desktop is installed and closed, **When** a scan ends, **Then** Needs review shows
   the item, report only, with the measured size, that Docker is not running and the next step.
2. **Given** that item, **When** the user looks at any total (Overview, sidebar, section header,
   list footer, hidden items, command line), **Then** its size is in none of them.
3. **Given** Large folders was measured, **When** the user reaches Docker's folder, **Then** it links
   to the item.
4. **Given** Docker Desktop is not installed, **When** a scan ends, **Then** the item is not shown.

---

### User Story 2 - Remove Docker without losing a database by accident (Priority: P1)

The user removes Docker from Apps and folders. Its data folder is named for what it holds and starts
unticked. When the user ticks it, the dialog says that images, containers and volumes go with it and
that volumes can hold the only copy of a database.

**Why this priority**: the only place the app offers to remove this data must not be the one that
explains it least.

**Independent Test**: a fake home with a Docker app and its container folder; open Remove app.

**Acceptance Scenarios**:

1. **Given** Docker is installed, **When** the user opens its details, **Then** the folder is called
   "Disk with images, containers and volumes" and a line says what can be lost with it.
2. **Given** Remove Docker is opened, **Then** that folder is not ticked, every other data folder is,
   and the size in the heading leaves it out.
3. **Given** the user ticks it (alone or with "All data folders"), **Then** a warning says what is lost
   and to back up first; unticking takes the warning away.
4. **Given** Docker was removed and the folder stayed, **When** it is later offered as a leftover of
   an uninstalled app, **Then** the leftover carries the same warning.

---

### User Story 3 - See what is inside with Docker running (Priority: P2)

With Docker running, the same item lists images, containers, volumes and build cache, each with its
size, count and how many are in use, and says how freed space returns to macOS.

**Independent Test**: the same fake home with Docker answering for Docker Desktop's own engine.

**Why this priority**: it tells the user which part is worth looking at; the existing Docker items
already show the commands.

**Acceptance Scenarios**:

1. **Given** Docker Desktop runs, **When** a scan ends, **Then** the item's facts give each kind's
   size, count and number in use, as Docker reports them.
2. **Given** Docker's current context is another engine (another machine, Colima, OrbStack), **When**
   a scan ends, **Then** the item shows the size on disk and says why the inside was not read, and
   never shows the other engine's numbers.

### Edge Cases

- The folder is a link, or not a folder: no item.
- Some of it cannot be read (no Full Disk Access): the size is a lower bound; when nothing can be
  measured, the item is "not checked" with the reason.
- The disk file is sparse: the size is what it uses on disk, never its maximum size.
- The user moved Docker's disk to another place in Docker's settings: only the default folder is
  looked at.
- Docker answers with a kind missing or unreadable: that line is left out, the others stay.
- Another copy of Docker is installed: the folder stays disabled in Remove app, as today.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: When Docker Desktop is installed and its data folder exists, the scan MUST list one
  report-only item in Needs review with the space the folder uses on disk.
- **FR-002**: With Docker not running, the item MUST say so and name the next step; the existing
  Docker rules' "not checked" reason MUST name the same step.
- **FR-003**: With Docker Desktop's own engine answering, the item MUST show size, count and number in
  use for images, containers, volumes and build cache.
- **FR-004**: Numbers of any other engine MUST NOT be shown as the contents of this folder.
- **FR-005**: The item MUST say that freed space returns to macOS only when Docker shrinks its disk
  file, and link Docker's documentation.
- **FR-006**: The item's size MUST NOT be added to any total; the row and details still show it.
- **FR-007**: The item MUST never be tickable or removable, and MUST warn against deleting the disk
  file by hand. No image, container or volume removal is added.
- **FR-008**: An app data folder known to hold data that may exist nowhere else MUST say what it
  holds in the app's details and in Remove app, start unticked there, and show a specific warning
  while ticked. Docker Desktop's data folder is the only one for now.
- **FR-009**: The leftover of an uninstalled Docker Desktop MUST carry the same warning.
- **FR-010**: `scan --json` MUST mark the item as not counted and the folder with what it holds.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: With Docker closed, the user finds Docker's size and the next step in Needs review
  after one scan, without opening another tool.
- **SC-002**: The item adds 0 bytes to every total.
- **SC-003**: Confirming Remove Docker without touching a tick leaves 100% of its images, containers
  and volumes in place.
- **SC-004**: No new way to delete Docker data exists after this change.

## Assumptions

- Docker Desktop's default folder on macOS is `~/Library/Containers/com.docker.docker` (Docker's docs).
- The size and Docker's own figures differ a little: the file also holds the engine's own files and
  space not yet given back.
- The command line lists the item under its Needs review list like the other report-only items.
