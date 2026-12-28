# Feature Specification: Command line

**Later extended by**: [cleanup commands](../20261228-145953-cleanup-commands/spec.md): `scan` prints the commands
that clean Docker and Ollama, and `scan --json` lists them

**Feature Branch**: none (built before Spec Kit); later extended with groups in the quarantine
listing, the threshold flags, the System rows and the exclusions

**Created**: 2026-11-27

**Status**: Implemented

**Input**: Retroactive specification of the built feature (2026-12-16), from `docs/PLAN.md`
section 7 (M1: the CLI dry run) and section 3 (`stale-project-artifacts`: the CLI threshold
flags), with `docs/cli.md`, `CLAUDE.md` ("Using Mac Cleaner from a prompt") and the
`clean-my-mac` skill. `docs/cli.md` stays the user-facing reference for every command, option,
exit code and JSON document.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See what can go, from a terminal or an agent (Priority: P1)

A person, or an agent working for them, runs one read-only command and gets the totals per list
(Safe, Needs review, report only, System, unused apps, hidden by the user) and every Safe item with
its size, where it is, how it would be removed and why it waits, if it does. A machine-readable
form of the same summary never contains an absolute path inside the home folder, so it can be shown
in a chat. A full report with every fact is also available, for the user's own eyes only.

**Why this priority**: every later step starts from this summary, and it must be safe to run and
safe to show.

**Independent Test**: scan a fake home with known items; check the totals, the order (largest
first), the waiting reasons, and that no output, text or machine-readable, contains the fake
home's path.

**Acceptance Scenarios**:

1. **Given** a home with Safe, Needs review and System items, **When** the user asks for the
   summary, **Then** they see the totals per list and each Safe item, largest first, with its ID,
   size, path written with `~`, how it is removed, why it waits and when it was last updated
   (created and updated in the JSON, see [created and updated dates](../20261219-182526-finding-dates/spec.md)).
2. **Given** any scan, **When** the summary is produced in machine-readable form, **Then** it has a
   schema name and version and no string in it contains the home folder's absolute path.
3. **Given** some rules failed or could not look, **When** the summary is shown, **Then** it lists
   them, and the exit code says rules failed while the summary stays valid.
4. **Given** one project's dependency folders are several paths, **When** the totals are
   shown, **Then** Needs review counts them as one item and also says how many paths there are.

---

### User Story 2 - Remove the ready Safe items through a confirmed plan (Priority: P1)

The user asks for a removal plan. It takes every Safe item that is ready and goes to quarantine,
lists them with the total, says where they go and for how long they can be restored, and gives a
short confirmation code. Only that code, used once and within 15 minutes, removes exactly those
items. Before anything moves, the items are found again and every item is checked once more; what
changed or is in use is skipped with its reason.

**Why this priority**: it is the only way the command line changes the user's Mac, so it must
remove nothing the user did not see and approve.

**Independent Test**: make a plan on a fake home, remove with its code, and check that exactly the
planned folders moved; then try the same code again, an expired code, an edited plan and a plan
whose items changed, and check that each is refused and nothing moves.

**Acceptance Scenarios**:

1. **Given** ready and waiting Safe items, **When** the user makes a plan, **Then** the plan holds
   only the ready items that go to quarantine and lists the others under "not included" with why.
2. **Given** a plan less than 15 minutes old, **When** the user removes with its code, **Then**
   exactly its items are checked again and moved to quarantine, and the output lists what moved,
   what was skipped and why, and the command that undoes it.
3. **Given** a plan that was used, expired, edited or made with other rules, **When** its code is
   used, **Then** the command refuses and nothing moves.
4. **Given** a planned item that is gone or is no longer the same kind of item, **When** the code
   is used, **Then** the whole plan is refused and the user is told to make a new one.
5. **Given** a planned item whose app runs again, or whose size moved by more than 10 % (at least
   10 MB), **When** the code is used, **Then** that item is skipped with its reason and the rest
   are removed.
6. **Given** two removals of the same code at the same time, **When** both pass the checks,
   **Then** only one removes.

---

### User Story 3 - Undo, and give the space back on purpose (Priority: P2)

After a removal, the user lists what is in quarantine, puts back a whole run, single items or a
project's folders, and, once the retention is over, deletes the Safe items for good to free their
space. The command line never deletes for good on its own.

**Why this priority**: quarantine is the promise that makes removal safe; the user also needs to
know that quarantined items still use their space.

**Independent Test**: remove on a fake home, list the quarantine, restore one item and then the
rest; set the clock past the retention and purge; check that Needs review items are left.

**Acceptance Scenarios**:

1. **Given** a removal run, **When** the user lists the quarantine, **Then** they see each run with
   its items, sizes, states and the date after which it may be purged.
2. **Given** a run ID and optionally items, numbers or a group ID, **When** the user restores,
   **Then** those items go back, and anything that stands at an original place now is moved
   aside, never overwritten. (Changes with [restore-safety](../20261219-235718-restore-safety/spec.md):
   anything standing at an original place stays where it is and the item is skipped with the
   reason; a run restored without items takes only what its removal moved.)
3. **Given** runs past their retention, **When** the user purges expired items, **Then** only
   their Safe items are deleted for good, and Needs review items are listed as not deleted.

---

### User Story 4 - An agent cleans the Mac for the user (Priority: P2)

A user asks an agent to clean their Mac or free up space. The agent follows one fixed flow: scan,
show the summary, ask, plan, show the plan and its code, and remove only after the user's explicit
yes to that plan in the same conversation. It never removes Needs review items and has no way to
skip the confirmation.

**Why this priority**: agents act fast and read text from many sources; the flow must make the
user's yes the only thing that unlocks a removal.

**Independent Test**: follow the skill's steps on a fake home and check that `remove` is reachable
only with a plan code, that no option skips the plan, and that Needs review items are never
planned.

**Acceptance Scenarios**:

1. **Given** the user asked to clean their Mac, **When** the agent has shown the plan and its code,
   **Then** it removes only after the user said yes to that plan.
2. **Given** any command line, **When** a removal is attempted without a plan code, or with an
   option that would skip it, **Then** the command refuses it as wrong usage.
3. **Given** a plan was refused or expired, **When** the agent goes on, **Then** it makes a new
   plan and asks again.

---

### User Story 5 - Settings the app shares with the command line (Priority: P3)

The user can tell the scan and the plan when a project counts as inactive, within the same limits
as the app's Settings, and sees which values the scan used. The command line also honours and lists
what the user chose never to have suggested in the app, and reports how much Mac Cleaner has
deleted so far.

**Why this priority**: useful, but the defaults already give the right result for the Safe list.

**Independent Test**: scan and plan with threshold values inside and outside the limits; remove
with a plan made with non-default values and check the fresh scan used them.

**Acceptance Scenarios**:

1. **Given** a threshold outside its limits or not a whole number, **When** the user passes it,
   **Then** the command refuses it as wrong usage.
2. **Given** a plan made with non-default thresholds, **When** it is used, **Then** the items are
   found again with the plan's values.

---

### Edge Cases

- Nothing is ready: the plan says so, gets no code and nothing is stored.
- A Safe rule fails while planning: the plan is still made, says which rules are missing from it,
  and the exit code says rules failed.
- An `--exclude` names something that is not a Safe item of this scan: wrong usage.
- The code is typed in lower case, without the dash, or with letters that look like digits: it is
  still accepted; anything that cannot be a code is refused and never names another file.
- Open files cannot be listed at removal time: nothing is removed and the command reports it as
  refused.
- The user's "Never suggest this" choices cannot be read: the scan says so and hides nothing; plan
  and remove refuse. An item excluded after the plan was made is skipped with that reason.
- Mac Cleaner itself fails: a distinct exit code, and in machine-readable mode the output holds
  only an error document, with the home folder written as `~` (only the whole folder: with the
  home `/Users/al`, `/Users/alice` stays as it is).
- Run as root: refused before any command runs.
- A restore names an unknown run or items: nothing is restored and the command reports it as
  refused.
- Docker's disk is listed but in no total ([docker-space-explained](../20261223-160139-docker-space-explained/spec.md)).
- Items the owning tool deletes for good (Docker build cache, uv cache, pnpm store), Needs review
  items and report-only items are never in a plan.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The command line MUST offer these commands: `scan` (full report), `scan --summary`,
  `plan --safe`, `remove --plan <code>`, `quarantine list`, `quarantine purge --expired`,
  `restore <run-id> [<item>...]`, `stats` and `exclusions list`, each with an optional
  machine-readable output. The exact options, outputs and exit codes are in `docs/cli.md`.
  (Changes with [protected-place-warning](../20261221-121023-protected-place-warning/spec.md): the full `scan --json` report marks
  findings and app data folders from places macOS privacy protection guards.)
- **FR-002**: `scan`, `scan --summary`, `stats`, `quarantine list` and `exclusions list` MUST NOT
  change any file; `plan` MUST write only its own plan record. (Changes with
  [data-files-no-links](../20261221-122204-data-files-no-links/spec.md): plan records are written and read only by identity from the home
  folder, never through a link; a link there refuses `plan` and `remove` with exit code 3.)
- **FR-003**: The summary MUST be built from an explicit list of fields, MUST write the home
  folder as `~` in every string and MUST NOT contain raw facts or environment values.
- **FR-004**: Every machine-readable document MUST carry a schema name and version; removing,
  renaming or changing the meaning of a field MUST raise the version.
- **FR-005**: Exit codes MUST tell apart: done, rules failed (output still valid), wrong usage,
  refused, run as root, and Mac Cleaner itself failed.
- **FR-006**: A plan MUST hold only Safe items that are ready (not waiting) and go to quarantine,
  minus the user's `--exclude` choices and anything hidden by "Never suggest this", largest first.
- **FR-007**: A plan MUST get a short confirmation code derived from the scan time, the plan time,
  the rules version, the mode, both inactivity thresholds and the exact item IDs and sizes, so
  editing any of them makes the plan unusable.
- **FR-008**: A plan MUST be usable once, for 15 minutes from its creation; a plan with a creation
  time in the future, edited content or another rules version MUST be refused.
- **FR-009**: `remove` MUST find the items again with a fresh scan of the plan's rules and the
  plan's thresholds, and MUST refuse the whole plan when a planned item is gone or is no longer the
  same kind of item (list, rule version, removal kind).
- **FR-010**: `remove` MUST skip, with a reason, single items that wait now, whose size moved by
  more than 10 % (at least 10 MB) since the plan, or that were hidden after the plan was made.
- **FR-011**: `remove` MUST hand only item IDs and the fresh scan to the guarded removal step, which
  checks every item again ([guarded removal](../20261127-160314-guarded-removal/spec.md)); the plan
  record MUST never supply paths.
- **FR-012**: Of two removals with the same code, at most one MUST remove; a plan record edited back
  to "unused" MUST stay used.
- **FR-013**: The removal output MUST list what moved, what was deleted, what was skipped and why,
  and, when something went to quarantine, the command that undoes it.
- **FR-014**: Deleting for good MUST happen only with a plan made with `--permanent`, and its output
  MUST say that it cannot be undone.
- **FR-015**: The command line MUST NOT remove Needs review items, report-only items, System items
  or items that their own tool deletes, and MUST NOT offer any option that skips the plan.
- **FR-016**: Quarantined items MUST stay restorable for 30 days; the command line MUST NOT purge on
  its own, and `quarantine purge --expired` MUST delete only Safe items whose run is past its
  retention.
- **FR-017**: `restore` MUST accept a run, item IDs, item numbers or a group ID, and report what
  came back, what was moved aside to make room and what was skipped. (Changes with
  [restore-safety](../20261219-235718-restore-safety/spec.md): nothing is moved aside any more;
  `replaced` stays in the JSON, always empty.)
- **FR-018**: The command line MUST refuse to run as root.
- **FR-019**: `scan` and `plan` MUST accept the two inactivity thresholds within the limits of the
  app's Settings (30–730 and 7–365 days) and show the values used; `remove` MUST use the plan's.
- **FR-020**: The command line MUST honour the user's "Never suggest this" choices and only list
  them; when they cannot be read, `plan` and `remove` MUST refuse
  ([exclusions](../20261204-164216-exclusions/spec.md)).
- **FR-021**: `stats` MUST read only this Mac's own records and contain no paths
  ([cleanup statistics](../20261128-130511-cleanup-statistics/spec.md)).
- **FR-022**: Agents MUST follow the `clean-my-mac` flow: scan, show, ask, plan, show the plan with
  its code, and remove only after the user's yes to that plan in the same conversation.
- **FR-023**: Plan records MUST be kept where no rule can offer them for removal, readable only by
  the user, and MUST hold IDs, sizes and display text only.
- **FR-024** (2026-12-19, [custom rules](../20261219-185945-custom-rules/spec.md)): With custom
  rules, the summary MUST add `customRules` and `totals.review.custom` and say "N custom" on the
  Needs review line; the full report MUST add `customRules` and each custom finding's `origin`;
  the plain scan MUST mark custom items. A plan MUST never take a custom item. Without custom
  rules every output stays as before.
- **FR-025** (2026-12-20, [mac-region-formats](../20261220-214112-mac-region-formats/spec.md)): Text output MUST write numbers in the
  terminal's locale; numbers inside `--json` text fields MUST be American English on every Mac.

### Key Entities

- **Summary**: totals per list, the Safe items with their removal kind and waiting reasons, the
  System rows, the thresholds used, rules not checked and rules that failed.
- **Removal plan**: the planned items, the items not included and why, mode (quarantine or
  permanent), times, rules version, thresholds, retention and whether it was used.
- **Confirmation code**: eight characters in two groups of four, derived from the plan's content;
  it names exactly one plan.
- **Plan claim**: the one-time mark that a code was used, made before anything moves.
- **Removal result**: moved, deleted and skipped items, the quarantine run and the undo command.
- **Quarantine run**: owned by [guarded removal](../20261127-160314-guarded-removal/spec.md).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: No summary, plan, removal, quarantine, purge, restore, stats or exclusions output
  contains the home folder's absolute path; only the full report (`scan` without `--summary`)
  does, by design.
- **SC-002**: Zero files change without a plan code that is under 15 minutes old and used for the
  first time.
- **SC-003**: 100 % of plans with edited items, sizes, times, rules version, mode or thresholds are
  refused.
- **SC-004**: Every planned item appears exactly once in the removal output, as moved, deleted or
  skipped with a reason.
- **SC-005**: Zero Needs review items are ever planned or removed from the command line.
- **SC-006**: An agent reaches a removal in three commands (summary, plan, remove) with one
  question to the user before the plan and one before the removal.

## Assumptions

- The command line runs from a clone of the repository after a one-time setup, as the user who owns
  the home folder.
- The command line sees the shell's environment and the app sees fewer variables, so a location set
  only in a shell variable can differ between the two
  ([read-only scanner](../20261127-111504-read-only-scanner/spec.md)).
- "Works once" guards against mistakes, not against someone who can edit the user's files: they
  could reset the record, and `remove` still moves only Safe items a fresh scan finds ready.
- The command line and the app do not coordinate their locks on quarantine runs; the app's Trash
  mode is not available on the command line
  ([guarded removal](../20261127-160314-guarded-removal/spec.md)).
- Retention is 30 days for command line runs; the app's runs keep the app's setting.
- Unused apps in the summary use 180 days, not a flag.
