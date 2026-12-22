# Feature Specification: Custom rules and the skill that finds them

**Feature Branch**: none (a work branch, merged)

**Created**: 2026-12-19

**Status**: Implemented

**Input**: User description: "Custom cleanup rules and one user skill to find them. People clone Mac
Cleaner, build it, clean up, and then want to know what else takes space on THEIR Mac and whether it
can go. A single project skill (the rebuilt `add-cleanup-rules`, for Claude or any other AI agent)
scans the Mac read-only, shows the user what takes space and what no rule covers, researches the
owners' documentation, explains per item what could be deleted and why (or why not), and, with the
user's yes, writes rules for that Mac as code. These custom rules join the global rule set but are
marked custom: the app, the CLI summary and the generated rules doc show it. Custom rules are always
Needs review (never Safe, never a tool command that deletes for good, never in CLI plans); the
registry enforces it and stamps the origin, and their IDs live under `custom/`. Custom rules must
survive `git pull` of upstream: they touch only files upstream never edits, and no bump of the
global rule set version. They still need evidence, fixture tests with negative cases and generic
code, so they can be sent upstream later, where they become global rules. Global rules are added by
maintainers without the skill (`docs/adding-rules.md` stays the contributor path). README and
CLAUDE.md tell users about the one skill. The skill also carries the search-pattern knowledge of the
2026-12-19 research. It never removes anything itself; removal stays in the app's Needs review
dialog."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Learn what still takes space, and whether it can go (Priority: P1)

A person who cloned and built Mac Cleaner has cleaned up with the existing lists and still sees
little free space. They ask their AI agent, in the repository, to find out what else takes space.
The agent follows the project skill: it runs a read-only scan, an inventory of the installed apps
and of the top-level folders in the Library and the dot-folders, and a look at the largest folders.
It maps all of it to the existing rules and shows the user, largest first, what takes space and is
not covered. For each item it says what it is (owner, what the owner's documentation says), how big
it is, and a verdict with the reason: a candidate for a custom rule, data to keep (settings,
credentials, user documents, something that cleans itself), something the owner's own tool or the
app's Apps list should handle, or unknown.

**Why this priority**: this is the question users actually have after a first cleanup. It is useful
on its own, even when no rule is written.

**Independent Test**: on a fake home with a few uncovered folders (a tool cache next to a token
file, an app's settings, a large unknown folder), follow the skill's inventory and coverage steps;
the report lists each folder with size, owner, verdict and reason, and nothing on the Mac changes.

**Acceptance Scenarios**:

1. **Given** a Mac where 5 GB lie in folders no rule covers, **When** the user asks the agent what
   else takes space, **Then** the agent shows those folders largest first, each with its size, its
   owner (or "unknown"), a verdict and the reason, and the sources it read.
2. **Given** a folder that holds credentials or settings next to a cache, **When** the agent
   reports it, **Then** it names only the cache part as a candidate and says why the rest stays.
3. **Given** any step of the skill, **When** it runs, **Then** nothing in the home folder is
   created, changed, moved or deleted, no cleanup command is run, and no file that can hold secrets
   is printed.

---

### User Story 2 - Turn a finding into a custom rule (Priority: P1)

For a candidate the user wants Mac Cleaner to offer from now on, the agent asks for a yes, then
writes a custom rule: the rule as code in the custom rules area, an evidence section in the custom
evidence file, and fixture tests with the negative cases every rule needs. It runs the repository's
checks and a read-only scan to show that the rule finds exactly the folders meant. After a rebuild,
the app shows the rule's items in the Needs review list with a Custom mark; the user removes them
there, through the existing review dialog, to quarantine or the Trash.

**Why this priority**: without it the research has to be repeated by hand on every cleanup.

**Independent Test**: add one custom rule for a fixture cache folder; the checks pass, a scan of the
fixture home lists the folder in Needs review marked Custom, and a scan of a home without it finds
nothing.

**Acceptance Scenarios**:

1. **Given** the user said yes to a candidate, **When** the agent writes the rule, **Then** the rule
   lives in the custom area, its ID starts with `custom/`, it has an evidence section and fixture
   tests, and the repository's checks pass.
2. **Given** a custom rule in place, **When** the app scans, **Then** its items appear only in
   Needs review, each marked Custom, with the rule's why, risk, evidence and sources.
3. **Given** a custom rule that declares the Safe list, a command that deletes for good, or an ID
   outside `custom/`, **When** the checks run or the app starts, **Then** the rule is refused with a
   message that names it and says why, and no item of it is offered.
4. **Given** custom items in Needs review, **When** the user makes a CLI removal plan, **Then** no
   custom item is in it.

---

### User Story 3 - Keep custom rules across updates (Priority: P2)

The user later pulls the newest Mac Cleaner. Their custom rules stay, the pull does not conflict
with them, and the checks still pass, because custom rules live only in files the project itself
never edits after shipping them, and adding one does not change the global rule set version.

**Why this priority**: a rule lost or conflicting on every update would make custom rules a
one-off.

**Independent Test**: with two custom rules committed on a local branch, merge an upstream change
that adds a global rule and edits the global rule list, the global evidence and the generated rules
doc; the merge has no conflict and the checks pass.

**Acceptance Scenarios**:

1. **Given** custom rules committed locally, **When** an upstream change to the global rules is
   merged, **Then** no file conflicts and the checks pass without regenerating anything by hand.
2. **Given** a global rule added upstream for a folder a custom rule already finds, **When** the
   app scans, **Then** the folder shows once, as the global rule's item, and the custom rule's
   duplicate is left out with a note in the scan's details.

---

### User Story 4 - See which rules are custom (Priority: P2)

Everywhere a rule or its items show, the user can tell a custom rule from a global one: a Custom
mark on the item and in its details in the app, a mark in the CLI summary, and a separate generated
document that lists the custom rules the way the rules doc lists the global ones.

**Why this priority**: custom rules are reviewed by one person and an agent, not by the project;
the user must see which judgement an item rests on.

**Independent Test**: scan a fixture home with one custom and one global Needs review item; the app
row and details, the CLI summary and the generated custom rules doc each mark the custom one only.

**Acceptance Scenarios**:

1. **Given** a custom item in Needs review, **When** the user opens it, **Then** the row and the
   details show "Custom" and say it is a rule written on this Mac, not reviewed by the project.
2. **Given** the CLI summary, **When** it lists Needs review items, **Then** custom items are marked
   and counted separately.
3. **Given** custom rules in the repository, **When** the rules docs are generated, **Then** the
   global rules doc does not change and the custom rules doc lists each custom rule.

---

### User Story 5 - Offer a custom rule to the project (Priority: P3)

A user whose custom rule would help others can send it upstream. The skill and the contributor docs
say how a custom rule becomes a global one: move it to the global rules, move its evidence section,
drop the custom mark, and go through the project's review, where it may also be promoted to Safe if
a source supports it.

**Why this priority**: it grows the global rule set from real Macs, but nothing breaks without it.

**Independent Test**: follow the documented steps for one custom rule; the result is a global
Needs review rule that passes the checks, with no code rewritten beyond the move.

**Acceptance Scenarios**:

1. **Given** a custom rule with evidence and tests, **When** the user follows the documented steps,
   **Then** it becomes a global Needs review rule with the same behaviour and its tests still pass.

---

### Edge Cases

- A custom rule's code fails while scanning: the scan goes on, and the rule shows under "could not
  check" or errors like any rule.
- A custom rule is deleted while its items are in quarantine: restore and the quarantine's own
  deletion still work, because they rely on what was recorded at removal, not on the rule.
- Two custom rules find the same folder, or a custom rule finds a folder inside another rule's
  folder: the same overlap handling as for global rules applies; the checks flag custom rules whose
  folders lie in `~/Library/Caches` without declaring them, as they do for global rules.
- A custom rule written on one Mac contains a user name, an absolute home path or a value from that
  Mac: the checks or the skill's own review catch it before it is committed.
- The user excludes a custom rule or item ("never suggest"): exclusions work by rule ID as for any
  rule.
- The repository has no custom rules: the app, the CLI and the docs look exactly as today.
- An agent other than Claude follows the skill: the skill uses only plain shell commands, the
  repository's scripts and questions to the user, no tool that only one agent has.

## Requirements *(mandatory)*

### Functional Requirements

**Custom rules**

- **FR-001**: The rule set MUST accept custom rules from one place in the repository that the
  project ships empty and never edits afterwards, and add them to the global rules at the end of the
  Needs review list.
- **FR-002**: Every custom rule MUST be marked custom by the registry itself, not by the rule file,
  so a rule file cannot present itself as global.
- **FR-003**: A custom rule MUST be refused, with a message naming it and the reason, when it
  declares a list other than Needs review, an action that deletes for good, or an ID that does not
  start with `custom/`, or when its ID repeats another rule's, uses the prefix kept for refused
  rules, or when its version, title, why or after text is missing. A refused rule offers nothing;
  the checks fail on it.
- **FR-004**: Custom rules MUST meet the same bar as global rules otherwise: an evidence section (in
  the custom evidence file), a `risk` text, sources or a written reasoning, fixture tests with
  negative cases, roots inside the home folder, and generic code.
- **FR-005**: Adding, changing or removing a custom rule MUST NOT change any file the project edits
  (the global rule list, the global evidence, the generated global rules doc, the global rule set
  version).
- **FR-006**: The repository MUST generate a separate custom rules document from the custom rules,
  and the checks MUST fail while it is out of date, as they do for the global rules doc.
- **FR-007**: When a custom rule proposes a path that is, holds or lies inside a folder a global
  rule offers, works on with its own tool (uv, pnpm) or speaks for, the scan MUST leave out the
  custom item, keep the global rule's, and say so in the scan's details.
- **FR-008**: Custom items MUST never appear in the Safe list or in a CLI removal plan; they are
  removed only through the app's Needs review dialog and its guard, quarantine and log.

**Showing custom**

- **FR-009**: The app MUST mark each custom item, in its row and in its details, as "Custom" and
  explain that the rule was written on this Mac and is not reviewed by the project.
- **FR-010**: The CLI summary (text and JSON) MUST mark custom items and count them separately.
- **FR-011**: Scan reports MUST carry the custom mark per item, and the number of custom rules, so
  statistics and saved reports can tell them apart; the global rule set version keeps its meaning.

**The skill**

- **FR-012**: The repository MUST have one project skill for users, the rebuilt `add-cleanup-rules`,
  that finds what takes space on the user's Mac, explains per item whether and why it can go, and
  writes custom rules on the user's yes. README and CLAUDE.md MUST point users to it.
- **FR-013**: The skill MUST only read the Mac: no file in the home folder created, changed, moved
  or deleted outside the repository, no cleanup command run, no app quit, no secrets printed, no
  scan output with absolute paths committed or pasted.
- **FR-014**: The skill's report MUST list uncovered space largest first, each item with size,
  owner, verdict (custom rule candidate, keep, owner's tool or Apps list, unknown), reason and
  sources with their kind; sizes that could not be read completely are shown as lower bounds.
- **FR-015**: The skill MUST ask the user before writing a rule and before committing, commit only
  on a local branch, and end by telling the user how to rebuild and open the app to review and
  remove the custom items.
- **FR-016**: The skill MUST carry the detection patterns (fixed cache folder of a named tool, keep
  the newest or the versions in use, owner uninstalled, stale by inactivity, redundant copy,
  tool-reported report only, narrowing a shared folder to its cache part) with an existing rule to
  copy for each, and the known traps (tokens, settings and user data next to caches, data that
  cleans itself, folders that only look like caches).
- **FR-017**: The skill MUST work with any AI agent that can run shell commands and ask the user: it
  names no tool that only one agent has.
- **FR-018**: The contributor docs MUST keep describing how maintainers add global rules without the
  skill, and describe how a custom rule becomes a global one.

### Key Entities

- **Custom rule**: a rule written for one Mac, in the custom area; always Needs review; ID under
  `custom/`; has evidence, tests, sources or reasoning; marked custom by the registry.
- **Custom evidence**: the evidence sections of the custom rules, in their own file, linked from
  each rule as global rules link to theirs.
- **Custom rules doc**: generated from the custom rules; lists each with its list, why, risk,
  removal, sources and evidence.
- **Finding origin**: on every scan item, whether its rule is global or custom.
- **Skill report**: the agent's answer to "what takes space": items with size, owner, verdict,
  reason, sources.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Following the skill, a user gets a list of the ten largest uncovered folders on their
  Mac, each with a verdict and a reason, in one session and without anything on the Mac changing.
- **SC-002**: With custom rules committed locally, merging an upstream change to the global rules
  conflicts in 0 files, and the checks pass without manual steps.
- **SC-003**: 0 custom items ever appear in the Safe list or a CLI removal plan; every refused
  custom rule (wrong list, deleting command, wrong ID, duplicate ID) is reported by name.
- **SC-004**: 100% of custom items are marked as custom in the app's row and details, in the CLI
  summary and in the generated custom rules doc; with no custom rules the app, CLI and docs are
  unchanged.
- **SC-005**: A custom rule becomes a global Needs review rule by moving its files and its evidence
  section and dropping the custom mark, with no other code change and its tests still passing.

## Assumptions

- Custom rules are TypeScript code in the user's clone, built from source like every rule; they are
  committed on the user's own local branch. No rule is downloaded or loaded from a data file.
- The constitution's Principle II (evidence in `docs/rules-evidence.md`, listed in `docs/rules.md`)
  and the scanner research's "no user-written rules" are amended through `/speckit-constitution`
  for custom rules: Needs review only, own evidence file and generated doc, same tests.
- Global rules found in the 2026-12-19 research are added later by maintainers in their own changes
  (research notes outside the repository); this feature adds none.
- Duplicate-file detection is a separate feature with its own spec and constitution change.
- The rules area is being restructured in a parallel change (shared helpers moving); the skill names
  the helpers by what they do and is updated when that change lands.
