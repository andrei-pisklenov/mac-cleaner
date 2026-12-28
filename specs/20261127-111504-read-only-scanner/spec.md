# Feature Specification: Read-only scanner

**Feature Branch**: none (built before Spec Kit); in the first version, later made faster

**Created**: 2026-11-27

**Status**: Implemented

**Input**: Retroactive specification of the built feature (2026-12-16), from `docs/PLAN.md`
section 2 (table rows Safe and Review), section 3a, sections 4.1 and 4.2, section 5.1 and the
scanner part of milestone M1.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Scan with no risk at all (Priority: P1)

A user scans their Mac and gets a report of what could be removed. The scan only reads: nothing on
the Mac is created, changed, moved or deleted. Each item is in one of three lists: Safe, Needs
review or System. The report also says which rules could not look, which found nothing, and which
proposed something the scanner refused.

**Why this priority**: every other feature reads this report; a user must be able to scan without
any risk before they trust anything else.

**Independent Test**: scan a fake home with known items and compare the folder tree before and
after; check that every known item is in the expected list.

**Acceptance Scenarios**:

1. **Given** a home with a tool cache, **When** the user scans, **Then** the cache is reported with
   its size and nothing on disk has changed.
2. **Given** a rule that cannot look (no permission, tool missing, tool not running), **When** the
   user scans, **Then** the rule is reported as not checked with the reason, and the scan goes on.
3. **Given** a rule that fails with an error, **When** the user scans, **Then** the error is
   reported for that rule and every other rule still runs.
4. **Given** a running scan, **When** the user stops it, **Then** it ends without a partial report.

---

### User Story 2 - Only allowlisted items are Safe (Priority: P1)

The Safe list holds only items that a hand-written rule names, with a source saying the data is
rebuildable, and only while the owning app or tool does not run. Everything inferred goes to Needs
review. Every item carries its rule, why it is listed, what happens after removal, what the scan
checked, what it waits for and what the user accepts by removing it.

**Why this priority**: a guess that lands in Safe can cost the user data.

**Independent Test**: the rule catalog tests fail for a Safe rule without a source or with an
evidence link to a missing section.

**Acceptance Scenarios**:

1. **Given** a Safe rule's owner runs, **When** the user scans, **Then** the item is reported with
   the reason it waits.
2. **Given** the scan cannot tell whether the owner runs, **When** the user scans, **Then** the
   item waits as well.
3. **Given** a rule with no source, **When** it is added, **Then** it can only be in Needs review.

---

### User Story 3 - Protected data is never a candidate (Priority: P1)

Whatever a rule proposes, the scanner itself decides. It refuses symbolic links, paths outside the
rule's folders or the home folder, paths on another disk, paths the user does not own and anything
on the deny-list, and reports each refusal as a rule error.

**Why this priority**: a bug in one rule must not be able to reach credentials, mail or synced
folders.

**Independent Test**: fixture rules propose a link, a path outside their folders, a protected
folder and a file owned by another user; each is refused.

**Acceptance Scenarios**:

1. **Given** a rule proposes a link that points inside its folders, **When** the user scans,
   **Then** it is refused.
2. **Given** a rule declares a protected folder as its own, **When** the user scans, **Then**
   nothing inside it is offered.
3. **Given** a path typed in another letter case than on disk, **When** it is checked, **Then** it
   is still recognised as protected.

---

### User Story 4 - Honest sizes (Priority: P2)

Sizes are the space removal can give back: allocated blocks, with hard-linked files counted once.
A size with unreadable entries is a lower bound. Files that are in the cloud only use no space.

**Why this priority**: the user decides by size; an inflated number misleads.

**Independent Test**: measure fixture folders with hard links, sparse files, links and unreadable
entries and compare with the expected numbers.

**Acceptance Scenarios**:

1. **Given** a folder whose files are mostly hard-linked from a store outside it, **When** it is
   measured, **Then** the item warns that removing it frees only the rest.
2. **Given** a folder with an unreadable subfolder, **When** it is measured, **Then** the size is
   marked as partial.

---

### User Story 5 - Tool locations and tool questions are safe (Priority: P2)

Where a tool keeps its data comes from its documented default, its environment variable or its
config file. A configured location is untrusted. Where only the tool knows the answer, the scan
asks it from fixed places, without the user's shell.

**Why this priority**: a crafted setting must not point the scan at another folder, and asking a
tool must have no side effects.

**Independent Test**: set a tool's location outside the home folder, at a protected folder and at
a folder without the tool's markers; each time the default is used and the reason is shown.

**Acceptance Scenarios**:

1. **Given** a config file that also holds credentials, **When** the scan reads the location,
   **Then** it reads only that one setting.
2. **Given** a tool is not installed in any of its fixed places, **When** the user scans, **Then**
   the rule reports that the tool is not installed.

---

### User Story 6 - A fast scan with the same results (Priority: P3)

The folders a rule finds are measured several at a time, and the walk that finds projects is
reused for unchanged folders. The results are exactly the same as one at a time.

**Why this priority**: scans of homes with millions of files took minutes.

**Independent Test**: scan the same fixture with and without parallel measuring and compare the
reports field by field.

**Acceptance Scenarios**:

1. **Given** parallel measuring fails to start or misbehaves, **When** the user scans, **Then** the
   rest is measured one at a time and the report is the same.
2. **Given** a project folder changed since the previous walk, **When** the next walk runs,
   **Then** that folder is read again and its change is found.

### Edge Cases

- A rule is stopped by a protected folder: not checked, with a hint that Full Disk Access may help.
- A found folder cannot be measured: that item is not checked; the rest of the rule is reported.
- macOS never answers for a folder: the scan names it while it waits, skips it after 20 seconds and
  goes on ([Home, story 1](../20261228-144920-home-disk-map/spec.md)). A rule that met it offers nothing, because a failed look can
  read as "not there".
- Two rules share an ID: the scan refuses to start.
- A rule proposes its own folder, not something inside it: refused.
- A tool command item has no path: it is reported with the size the tool states (0 when unknown).
- Error messages name paths: they show the home folder as `~`.
- The app gets fewer environment variables than a shell, so a location set only in a shell variable
  can differ between the app and the command line.
- A folder changed within 2 seconds of the walk's start, an unreadable folder or a cut-off walk is
  never reused.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A scan MUST only read; it MUST NOT create, change, move or delete anything.
- **FR-002**: Every finding MUST belong to one list: Safe, Needs review or System.
- **FR-003**: Safe MUST hold only items of a hand-written rule that names the location, cites at
  least one source and waits while the owner runs. Rules backed only by reasoning MUST be in
  Needs review. A rule's source MUST be labelled as official documentation, the owner's source code
  or the owner's forum.
- **FR-004**: Whether an owner runs MUST be yes, no or unknown; unknown MUST make the item wait.
- **FR-005**: Rules MUST only propose; the scanner MUST check every proposed path: it exists, is
  not a symbolic link, resolves (with on-disk case) strictly inside one of the rule's folders and
  inside the home folder (System list excepted), lies on the same disk as that folder, is owned by
  the user (the System list may also show what the system owns, never another user's files) and is
  not on the deny-list. A refused path MUST be reported as a rule error.
- **FR-006**: The deny-list MUST be closed: system folders, other users' homes, other disks,
  Keychains, Mail, Messages, iCloud Drive, cloud storage folders, the privacy database, the app's
  own data and log, photo and music libraries, `.git`, `.ssh` and `.gnupg` folders are never
  candidates; the home folder, its main folders and the System list's folders are never candidates
  themselves. Comparisons MUST ignore letter case.
- **FR-007**: Measuring MUST read metadata only, never open a file, never follow a symbolic link
  and never leave the disk it starts on.
- **FR-008**: Sizes MUST be allocated blocks with each hard-linked file counted once; a size with
  unreadable entries MUST be marked partial; files with content but no blocks on disk MUST count
  as using no space.
- **FR-009**: When hard links from outside make up at least 10 MB and a tenth of an item, the item
  MUST warn that removing it frees only the rest.
- **FR-010**: Each finding MUST carry a stable ID (rule and key), rule ID and version, title, size,
  file count, newest change, device and inode (for the removal check), facts, wait reasons,
  warnings, how it is removed, why, after removal, sources, evidence link and its group if any.
- **FR-011**: Facts MUST state only what the scan checked. Command lines of running processes MUST
  be used to match only and never reach the report.
- **FR-012**: The report MUST list findings largest first and keep rules that could not look,
  rules that found nothing and rule errors apart, each with a message.
- **FR-013**: Tool locations MUST come from the documented default, the tool's environment variable
  or its config file, reading only that one setting. A configured location MUST be used only when
  it is strictly inside the home folder, not protected and holds the tool's own marker entries;
  otherwise the default is used and the reason is shown.
- **FR-014**: Tools MUST run from fixed places, without a shell, with a fixed minimal environment,
  in the home folder, with a timeout, and without letting a package manager's launcher download
  anything. A tool that did not finish by itself MUST count as failed.
- **FR-015**: A catch-all rule MUST leave every folder another rule speaks for to that rule.
- **FR-016**: The scan MUST report progress per rule and stop within 1 second when cancelled, also
  while macOS does not answer for a folder. Such a folder MUST be skipped, named as not checked and
  never offered ([Home](../20261228-144920-home-disk-map/spec.md) FR-001 to FR-006).
- **FR-017**: Parallel measuring MUST give exactly the results of measuring one folder at a time;
  what a measuring process found partly unreadable or could not read MUST be measured again in the
  scan process, except a folder macOS did not answer for; if a process fails, the rest MUST be
  measured in the scan process.
- **FR-018**: A repeated walk of the same home MUST read again every folder whose identity or
  change time differs, and MUST NOT reuse folders changed within 2 seconds of its start,
  unreadable folders or cut-off walks. The walk MUST be kept in memory only;
  the app hands it from one scan process to the next.
- **FR-019**: The app and the command line MUST use the same rules. Every rule MUST link an
  existing evidence section, and the generated rule list MUST match the rules.
- **FR-020** (2026-12-19, [custom rules](../20261219-185945-custom-rules/spec.md)): The rules MUST
  include the user's custom rules (`rules/custom/`), checked and marked custom by their loader;
  their findings MUST carry `origin: 'custom'`. A custom finding that is, holds or lies inside a
  folder a global rule offers, works on with its tool or speaks for MUST be left out, with a
  "Left to <rule>" note under the custom rule.

### Key Entities *(include if feature involves data)*

- **Rule**: ID, version, list, title, why, after removal, risk, reasoning, how it is removed
  (moved, the tool's own command, or report only), sources, evidence, its folders, the folders it
  speaks for, and how it finds candidates.
- **Candidate**: what a rule proposes: a key, a path or a tool's size, facts, wait reasons,
  warnings, an optional group and optional [cleanup commands](../20261228-145953-cleanup-commands/spec.md)
  the user can run.
- **Finding**: a checked and measured candidate (FR-010).
- **Finding group**: findings of one rule that belong together (one project's folders), shown as
  one row; each stays its own finding.
- **Scan report**: start and end time, findings, not checked, nothing found, errors.
- **Measurement**: bytes, files, folders, newest change, links, other disks, unreadable entries,
  files not on disk, bytes shared through hard links.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A scan of a fake home changes no file (tests compare the tree before and after).
- **SC-002**: 100% of Safe rules have a source and every rule links an existing evidence section;
  the test suite fails otherwise.
- **SC-003**: 100% of fixture paths outside the rule's folders, linked, protected or owned by
  another user are refused.
- **SC-004**: Parallel and one-at-a-time measuring give identical findings (sizes, file counts,
  newest change, partial flag, order).
- **SC-005**: Measuring several folders at a time made scans faster without changing a finding.
  Reference values measured on 2026-12-04, not limits: a fake home with 100 projects and 478,069
  files, 3.2 to 3.3 s (from 4.7 to 6.9 s); a home with 11.4 million files measured, 113 to 115 s
  (from 173 to 177 s).
- **SC-006**: Reusing the project walk made a repeated walk of 89,143 folders take 0.55 s instead
  of 6.3 s (reference value, 2026-12-04), with the same findings. Handing the walk to a new scan
  process adds to that: about 0.4 s on a fake home with 23,000 folders (2026-12-28).

## Assumptions

- One macOS user, the start-up disk on APFS. Other disks are out of scope.
- The rule catalog itself is [docs/rules.md](../../docs/rules.md) (generated) with its sources in
  [docs/rules-evidence.md](../../docs/rules-evidence.md); adding a rule follows
  [docs/adding-rules.md](../../docs/adding-rules.md).
- Showing the report: [findings report](../20261127-141652-findings-report/spec.md). The System
  list: [System list](../20261204-163144-system-list/spec.md). Apps: [app
  inventory](../20261127-152045-app-inventory/spec.md). Hidden items:
  [exclusions](../20261204-164216-exclusions/spec.md). Removal and its re-checks:
  [guarded removal](../20261127-160314-guarded-removal/spec.md). The command line:
  [command line](../20261127-160114-command-line/spec.md). How Large folders uses the deny-list:
  [Large folders](../20261204-165329-large-folders/spec.md).
- Copy-on-write clones cannot be told apart cheaply, so shared clone blocks may be counted twice.
