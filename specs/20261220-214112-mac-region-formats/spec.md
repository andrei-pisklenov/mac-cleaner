# Feature Specification: Numbers and dates follow the Mac's region

**Feature Branch**: `claude/cleanup-ui`

**Created**: 2026-12-20

**Status**: Implemented

**Input**: User description: "Numbers and dates follow the Mac's region." Found in the
pre-publication review: the window mixed formats. Some counts were always written the American
way ("1,234 items"), others followed the Mac's language ("1.234 files"), sizes always used a
point ("1.5 GB"), and dates followed the Mac's language, not its region. On a Mac set to English
with the region Germany, the window showed "1,234" and "Dec 20, 2026" where the rest of the Mac
shows "1.234" and "20 Dec 2026". The owner decided that numbers and dates in the window follow
the Mac's region settings, with the window's words staying English, and that the command line
follows the terminal's locale while its JSON output stays the same on every Mac. Amends the
[findings report](../20261127-141652-findings-report/spec.md) feature (the window's text) and the
[command line](../20261127-160114-command-line/spec.md) feature (its text and JSON output).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The window writes numbers and dates the way the Mac does (Priority: P1)

A user whose Mac is set to the region Germany scans their Mac. Every number in the window (item
and file counts, sizes, decimals, percentages, the scan's duration) and every date reads the way
the rest of their Mac writes it: "1.234 files", "1,5 GB", "20 Dec 2026, 16:31". The words stay
English, the window's only language.

**Why this priority**: mixed formats make sizes and counts easy to misread (is "1.234" one
thousand or one point two?), and the app's whole job is honest numbers (constitution V).

**Independent Test**: start the app as on a Mac with the region Germany; scan; the scan's duration
reads with a decimal comma ("1,2 s"), sizes use a decimal comma, and a date reads "20 Dec 2026".
Start it as on a Mac with the region United States: "1.2 s", "1.5 GB", "Dec 20, 2026".

**Acceptance Scenarios**:

1. **Given** a Mac with the region Germany, **When** the window shows a size, a count of 1,000 or
   more, a decimal or a date, **Then** each follows the German region's formats with English words
   ("1,5 GB", "1.234 files", "1,2 s", "20 Dec 2026").
2. **Given** a Mac with the region United States, **When** the window shows the same values,
   **Then** they read "1.5 GB", "1,234 files", "Dec 20, 2026", as before.
3. **Given** a Mac whose region has no English formats of its own, **When** the window shows
   numbers and dates, **Then** they use the plain English formats ("1,234.5", "Dec 20, 2026").
4. **Given** any region, **When** an item's details show facts or warnings the scan wrote (for
   example "1,234 cached" or "About 1.5 GB of it is hard-linked"), **Then** their numbers use the
   same formats as the rest of the window.

---

### User Story 2 - The command line follows the terminal, its JSON stays the same (Priority: P2)

A user or an agent runs the command line. Its text output writes numbers in the terminal's locale
(the one the terminal sets for programs). With `--json`, numbers inside text fields are written
the same way on every Mac (American English), so programs that read them never see two formats.

**Why this priority**: the command line is also read by agents; its JSON must stay stable.

**Independent Test**: run a command with the terminal's locale set to German: sizes and counts read
"1,5 GB", "1.234"; run it with `--json`: the same text fields read "1.5 GB", "1,234".

**Acceptance Scenarios**:

1. **Given** a terminal set to a German locale, **When** the user runs a command without `--json`,
   **Then** sizes, counts and seconds use the German formats.
2. **Given** any terminal locale, **When** the user runs a command with `--json`, **Then** numbers
   inside its text fields use the American English formats, as before.

### Edge Cases

- The region cannot be read: the window uses the plain English formats.
- The user changes the Mac's region while the app runs: the new formats apply from the next start
  of the app.
- A count below 1,000 has no separator in any region ("999 files").
- Words that stand for a date ("today", "3 days ago") stay English in every region.
- macOS lets the user pick number separators or a 24-hour clock apart from the region; those
  separate choices are not followed, only the region.
- Tests run in a fixed region, so their expected text is the same on every developer's Mac.
- Dates the scan writes into an item's title or facts ("Backup of iPhone from 2026-11-02", the
  newest change of a project) stay ISO 8601 (YYYY-MM-DD) in the window, the command line and its
  JSON: they are part of the scan's text, which `--json` keeps the same on every Mac (FR-007).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Every number the window shows (counts, sizes, decimals, percentages, durations) MUST
  be written in the formats of the Mac's region, with English words.
- **FR-002**: Every date and time the window shows MUST be written in the formats of the Mac's
  region, with English month names and words.
- **FR-003**: When the Mac's region has no English formats of its own, or cannot be read, the
  window MUST use the plain English formats.
- **FR-004**: Text the scan writes about an item (facts, warnings, reasons) MUST use the same
  formats as the rest of the window.
- **FR-005**: Counts in the window MUST all go through the same formats, so a count of 1,000 or
  more is written with the region's separator wherever it appears.
- **FR-006**: The command line's text output MUST write numbers in the terminal's locale.
- **FR-007**: Numbers inside the text fields of the command line's `--json` output MUST be written
  in American English formats on every Mac.
- **FR-008**: Automated tests MUST run in a fixed region, so the same expected text holds on every
  Mac, and at least one test MUST prove that another region changes the window's formats.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: On a Mac with the region Germany, 100% of the numbers and dates checked in the window
  (sizes, counts of 1,000 or more, durations, dates) use the region's formats; none uses the
  American formats.
- **SC-002**: The same value never appears in two formats in one window.
- **SC-003**: The command line's JSON output is identical in its number formats whatever the
  terminal's locale.
- **SC-004**: The test suites pass with the same expected text on Macs of any region.

## Assumptions

- The window's text is English only, so the formats are "English as written in the Mac's region"
  (for Germany: English month names, German separators and date order). Regions with no such
  English formats fall back to plain English; the owner accepted this.
- "The Mac's region" is the region in System Settings, General, Language & Region.
- The command line has no window and reads no Mac settings; the terminal's locale is its region.
- No new visible words: only how numbers and dates are written changes.
