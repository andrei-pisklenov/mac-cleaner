# Feature Specification: Restore stays out of protected places, and a delete that deleted nothing keeps the item

**Feature Branch**: `claude/checked-moves`

**Created**: 2026-12-21

**Status**: Implemented

**Input**: User description: "Restore stays out of protected places, and a delete that deleted
nothing keeps the item." Found in the final safety review (F4, should; F6, nit).

- F4: a quarantine run's record is a file any program running as the user can write. Restoring a
  forged or edited run moved that program's file into a folder macOS privacy protection keeps
  from it (in the reviewer's experiment, another app's container,
  `~/Library/Containers/com.example.sandboxed/Data/Library/Preferences/…`), and created the four
  missing folders there, with Mac Cleaner's Full Disk Access. The deny-list does not name every
  protected place.
- F6: when deleting for good fails before anything was deleted (the delete stopped at a changed
  folder before deleting anything, nothing could be deleted, the deleting process could not
  start), the intact item reads "Partly deleted" and can no longer be restored.

Amended on 2026-12-21 after the owner's decisions (User Story 3, FR-010 to FR-016): restoring
into a protected place that a rule's shape still allows asks first in the app, with the exact
path; the command line skips such items; refusals before the delete also keep the item
restorable; the warning list and the refusal list come from one source.

Amends [restore safety](../20261219-235718-restore-safety/spec.md) (User Story 1 scenario 2,
FR-015) and [purge never follows links](../20261220-225901-purge-never-follows-links/spec.md)
(FR-003, FR-004, FR-005).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A restore never puts anything into a place macOS protects unless a rule took it from there (Priority: P1)

The user restores a quarantine run. Its record may have been written or edited by another program.
An item whose original place lies in one of the app and system data places macOS protects
(another app's container, Safari, Mail, Messages, Calendars, the iPhone backups, …) is restored
only when the item's rule is one that takes items from exactly that place and the original place
has the shape that rule produces (for example a container folder directly inside
`~/Library/Containers`). In the user's own protected folders (Desktop, Documents, Downloads)
only items of Mac Cleaner's own rules are restored, never of an unknown one. Restore never creates a missing folder inside, or
as, a protected place. Everything else is skipped with a reason that names the place.

**Why this priority**: Mac Cleaner may hold Full Disk Access; another program without it must not
be able to use a forged run to write into places macOS keeps from it.

**Independent Test**: on a fake home, write a forged run whose item's original place is a deep path
in another app's container (the reviewer's experiment): restore skips it, nothing appears in the
container and no folder is created. A real removal of a container leftover, an iPhone backup and
Remove app's container, then their restore, still put each back.

**Acceptance Scenarios**:

1. **Given** a forged run whose item names a place deep inside `~/Library/Containers/<another app>`,
   **When** the user restores it, **Then** it is skipped with the protected-place reason, nothing is
   created or moved into the container, and the stored entry stays in quarantine.
2. **Given** a forged run whose item names a free place directly inside a protected data place for
   a rule that never takes items from there (for example `~/Library/Safari/x` for a cache rule),
   **When** the user restores it, **Then** it is skipped with the same reason.
3. **Given** an item whose missing folders on the way lie inside a protected place, **When** the
   user restores it, **Then** it is skipped with a reason that the folder it belongs in is missing
   from a protected place; nothing is created.
4. **Given** a container leftover, an iPhone backup or a sandboxed app's container removed by Mac
   Cleaner, **When** the user restores it, **Then** it goes back to its place as today.
5. **Given** a `node_modules` folder removed from a project in `~/Documents`, or an installer
   removed from `~/Downloads`, **When** the user restores it while its folder still exists,
   **Then** it goes back as today.

---

### User Story 2 - A delete that deleted nothing keeps the item restorable (Priority: P2)

The user deletes quarantined items for good (Delete for good, a removal that deletes for good,
the automatic purge, `quarantine purge`). When the delete deleted nothing at all, the item stays
in Quarantine as it was, restorable, with the reason the delete did not run. "Partly deleted"
stays for deletes that deleted something, or whose outcome is unknown (the time limit passed, the
deleting process ended in the middle).

**Why this priority**: an intact item that reads "Partly deleted" and loses Restore costs the user
the way back for no reason; the text says something that is not true.

**Independent Test**: on a fake home, make the delete stop before deleting anything (a folder on
the way to the stored entry changed, every part refuses deletion, the deleting process cannot
start): the item stays "in Quarantine", restorable, with the reason; Restore puts it back.

**Acceptance Scenarios**:

1. **Given** a stored entry whose delete stops at a changed folder before deleting anything,
   **When** the purge ends, **Then** the item is still in Quarantine (not partly deleted), its
   reason says why it was not deleted, and Restore puts it back.
2. **Given** a stored entry none of whose parts can be deleted, **When** the purge ends, **Then**
   the same.
3. **Given** a deleting process that cannot start, **When** the purge ends, **Then** the same.
4. **Given** a delete that deleted part of the entry, or that hit its time limit, or whose process
   ended in the middle, **When** the purge ends, **Then** the item is partly deleted as today.
5. **Given** a removal that deletes for good whose delete deleted nothing, **When** the result
   shows, **Then** the item is reported as moved to Quarantine with the reason it was not deleted,
   and the undo command restores it.

---

### User Story 3 - Restoring into a protected place asks first, with the exact path (Priority: P1)

The user restores items in the app: Restore on the Quarantine page, Undo in a removal's result,
or "Restore its data" after Remove app. When some of them would go back into a place macOS
protects (a container folder in `~/Library/Containers`, an iPhone backup, a folder in Desktop,
Documents or Downloads), a calm confirmation lists each of them with its exact `~` path before
anything moves. "Restore" puts all of them back; "Restore the others only" (when there are
others) puts back the rest and leaves the listed ones in quarantine; "Cancel" restores nothing.
Items going anywhere else restore as before, with no question. The command line's `restore`
cannot ask: it skips the listed items with a reason that sends the user to the app.

**Why this priority**: the run's record is forgeable (Assumptions), so the user's eyes on the
exact path are the last check before Mac Cleaner writes into a place macOS protects.

**Independent Test**: on a fake home, quarantine a folder from `~/Documents` and one from
`~/Library/Caches`, then press Restore for both: the confirmation lists only the Documents item
with its `~` path; Cancel restores nothing; "Restore the others only" restores the Caches item;
Restore puts back the Documents item. The command line's restore of the same run skips the
Documents item with the reason.

**Acceptance Scenarios**:

1. **Given** chosen items of which some go back into protected places, **When** the user presses
   Restore (Quarantine page), Undo or "Restore its data", **Then** a confirmation lists exactly
   those items, each with its name and `~` path, and nothing has moved yet.
2. **Given** that confirmation, **When** the user chooses Restore, **Then** every chosen item goes
   back as restore allows; **When** "Restore the others only", **Then** only the unlisted ones go
   back and the listed ones stay in quarantine; **When** Cancel or Escape, **Then** nothing moves.
3. **Given** chosen items none of which go back into a protected place, **When** the user
   restores, **Then** no confirmation shows and they restore as before.
4. **Given** a run with such an item, **When** `restore` runs on the command line, **Then** that
   item is skipped with "It goes back into a folder macOS protects (~/…); restore it in the app,
   which asks you first" and the others restore.
5. **Given** a window that sends a confirmation for an item the main process did not ask about,
   **When** the main process restores, **Then** it decides again from the run itself which items
   need confirmation and restores protected ones only when confirmed for that exact item.

### Edge Cases

- The list of items needing confirmation changes between the question and the restore (the run
  was edited, the place's folder appeared): restore decides again; a protected item whose record
  changed since the question is skipped with "It changed since you confirmed it", and one not
  confirmed is skipped with the command line's reason, never restored.

- A record whose item names a protected place and a rule that does take items from there, at a
  free name in the right shape (for example a new folder directly inside `~/Library/Containers`
  for an app id that has no container yet): restored. The record cannot be trusted, so this is
  what remains of F4 (Assumptions).
- The protected place itself is missing (no `~/Library/Containers` at all): restore never creates
  it; the item is skipped.
- An item of a custom rule (the user's own rules): restored into the user's protected folders only
  when that rule is loaded in this copy of Mac Cleaner; never into a protected data place.
- An item whose not-deleted reason is kept stays a candidate of the automatic purge after its
  retention: every app start tries it again and logs one `error` line when it fails again, as a
  purge of any Safe item does.
- An item kept after a delete that deleted nothing, then restored: back at its place, its record no
  longer carries the not-deleted reason.
- A delete that deleted nothing of the entry but removed nothing else either, then the entry
  vanished: purged, as today (FR-016 of restore safety, "already gone").

## Requirements *(mandatory)*

### Functional Requirements

**Restore and protected places**

- **FR-001**: Mac Cleaner MUST keep one list of the places in the home folder that macOS privacy
  protection keeps from programs without the user's consent or Full Disk Access, in two kinds:
  app and system data places (at least `~/Library/Containers`, `Group Containers`,
  `Daemon Containers`, `Mail`, `Messages`, `Safari`, `Cookies`, `Calendars`, `Reminders`,
  `HomeKit`, `IdentityServices`, `Suggestions`, `PersonalizationPortrait`, `Biome`, `Accounts`,
  `Sharing`, `Metadata/CoreSpotlight`, `Mobile Documents`, `CloudStorage`, and in
  `~/Library/Application Support`: `MobileSync`, `AddressBook`, `CallHistoryDB`,
  `CallHistoryTransactions`, `com.apple.TCC`, `Knowledge`, `FaceTime`,
  `com.apple.sharedfilelist`; and `~/.Trash`), and the user's own protected folders (`~/Desktop`,
  `~/Documents`, `~/Downloads`). Its sources are in research.md.
- **FR-002**: Restore MUST skip an item whose original place lies inside a protected data place,
  unless the item's rule takes items from exactly that place and the original place has that
  rule's shape: `app-leftovers/containers` and Remove app (`apps/remove-app`) a folder directly
  inside `~/Library/Containers`; `backups/ios-old` a folder directly inside
  `~/Library/Application Support/MobileSync/Backup`. The reason MUST be "Its original place is in a
  folder macOS protects (<place>); Mac Cleaner restores there only what one of its rules takes from
  there".
- **FR-003**: Restore MUST skip an item whose original place lies inside one of the user's
  protected folders unless its rule is one of this copy of Mac Cleaner's rules (custom rules
  loaded in it included): many rules take their folder from the tool's own settings (a models or
  cache folder set to a place in Documents), so no narrower list holds. An unknown rule is refused
  with FR-002's reason. (Changed after review: the first version allowed only the project
  artifacts and installers rules, which would have stranded such items.)
- **FR-004**: Restore MUST never create a missing folder that lies inside a protected place or is
  one. When the original place needs such a folder, the item MUST be skipped with "The folder it
  belongs in is gone from a folder macOS protects (<place>); Mac Cleaner does not create folders
  there". Missing folders elsewhere are created as restore safety FR-015 says.
- **FR-005**: These checks MUST run before anything moves, alongside the existing checks of the
  original place (inside the home folder, not on the deny-list, no link on the way).

**Deleting for good**

- **FR-006**: The delete MUST report whether it deleted anything. When it deleted nothing (it
  stopped at a changed folder before its first deletion, or no part could be deleted), and when
  the deleting process could not start at all or ended (or was stopped) before it said it was ready
  (a request is sent only after that, so it acted on none), the item MUST stay in Quarantine (state moved),
  restorable, with the reason "Not deleted for good: <reason>; it is still in Quarantine", one
  `error` log line, and be reported as skipped by the purge.
- **FR-007**: "Partly deleted" (state `purge-incomplete`, not restorable as a whole) MUST be kept
  for a delete that deleted something, and for one whose outcome is unknown: the time limit passed,
  the process ended or sent an answer that is not valid before it answered.
- **FR-008**: A removal that deletes for good MUST report an item whose delete deleted nothing as
  moved to Quarantine, with the reason of FR-006, so its undo command applies.

**Asking first (added 2026-12-21)**

- **FR-010**: Core MUST decide, from the run's record and the home folder only, which chosen items
  would go back into a protected place (FR-001's list, in a shape FR-002 or FR-003 still allows):
  the items that need the user's confirmation. It MUST offer this as a read-only preview listing
  each such item's number, title and `~` path.
- **FR-011**: Restore MUST put such an item back only when the request confirms that exact item
  as the question showed it: its number and a token of its record at that moment (the run, the
  original place, the stored object's device and inode). The main process keeps the question's
  tokens itself, per run, for one restore and at most ten minutes; the window sends only numbers.
  A confirmed item whose record changed since is skipped with "It changed since you confirmed it
  (~/…); restore it again to see where it goes" (added after the final review A, MUST-1). An item
  not confirmed is skipped with "It goes back into a folder macOS
  protects (~/…); restore it in the app, which asks you first". Items not needing confirmation
  restore as before. The decision is made again at restore time, never taken from the window.
- **FR-012**: The app's three ways to restore (the Quarantine page's Restore, Undo in a removal's
  result, "Restore its data" in Remove app) MUST ask for the preview first and, when it lists any
  item, show a confirmation before anything moves: a heading that counts the items ("Put 1 item
  back into a folder macOS protects?"), one calm sentence ("Other programs cannot read these
  folders without your permission. Put them back only if you removed them yourself."), one line
  per item with its title and `~` path, and the buttons Cancel, "Restore the others only" (only
  when other items are chosen) and "Restore". Cancel and Escape restore nothing.
- **FR-013**: The main process MUST check every confirmation number it receives the way it checks
  item numbers today, and pass only those to core; it never decides which items need asking.
- **FR-014**: The command line's `restore` MUST never confirm on the user's behalf: such items are
  skipped with FR-011's reason, which `docs/cli.md` and the `clean-my-mac` skill describe.

- **FR-017**: A restore into a protected place MUST refuse an item that is, or holds, a file with
  more than one name (a hard link), or that holds another volume, checked over every file of a
  folder right before the move and again once the item has landed (where a program without Full
  Disk Access can no longer add a name). The reason is neutral: hard links also come from
  ordinary tools ("It has more than one name (a hard link), so it could still be reached from
  another place…"). (Review A SHOULD-1; re-review RR-1.) Found after landing, the item MUST go back to Quarantine
  with the checked move and stay restorable with the reason; when its stored entry's name (or the
  fixed staging name) is taken, it MUST go to a fresh unpredictable name in the run's items folder
  instead, recorded as the item's stored name (re-review 2 RR2-1). Only when that also fails, with
  the item still at its place, is it reported plainly, recorded as restored with the reason. A move
  back that stops halfway MUST NOT say the item is at its place: the reason is the move's own, and
  the record stays in quarantine so restore and purge still find it at the staging name (RR2-2).
  When an item's recorded stored entry is missing or is not the recorded object (a full disk kept
  the held name out of the record), restore and purge MUST look in the run's `items` folder for the
  recorded object (same device and inode, no link) at `<n>` or a `.MacCleaner-held-<16 hex>` name,
  record that name, and use it; a purge MUST never record such an item as purged while its data is
  still in the run (re-review 3 RR3-1). A record whose entry holds the object MUST be kept as it is;
  the folder MUST be read at most once per restore or purge, so the time grows linearly with the run's size,
  and never through a link in place of the `items` folder (re-review 4 RR4-1). SECURITY.md names what remains.
- **FR-018**: The question MUST show each place whole: wrapped, never cut, and with control, bidi
  and invisible characters written out as ⟨U+XXXX⟩ (review A, NIT-3).
- **FR-019**: Protected places MUST be matched the way the home volume compares names: Unicode case
  folding (ſ, K and the like) and normalization ignored (review A, NIT-2).

**Deleting for good (added 2026-12-21)**

- **FR-015**: A purge refused before the delete starts (the stored entry is a link, lies outside the
  quarantine or the home folder) deleted nothing: the item MUST stay in Quarantine, restorable,
  with "Not deleted for good: <reason>; it is still in Quarantine", like FR-006.

**One list of protected places (added 2026-12-21)**

- **FR-016**: The places macOS protects MUST be listed once, with a mark for the places the
  protected-place warning names (its closed, sourced list: `~/Library/Containers` and
  `~/Library/Group Containers` for what lies inside them, `~/Library/Application Support/MobileSync`
  including itself). The warning MUST keep using only the marked places and its rules; restore
  MUST keep using all of them, as FR-001 to FR-004 say.

**Documentation**

- **FR-009**: SECURITY.md MUST say that restore never writes into a place macOS protects unless one
  of Mac Cleaner's rules takes items from there, and what remains (Assumptions). The restore safety
  spec MUST point to this spec at User Story 1 scenario 2 and FR-015; the purge spec at FR-003,
  FR-004 and FR-005; the command line's docs where they describe restore and partly deleted items.

### Key Entities

- **Protected place**: a folder in the home folder, relative to it, with its kind (data or the
  user's own folder).
- **Restore shape**: for a rule (or Remove app), the protected data place it takes items from and
  that its items lie directly inside.
- **Delete answer**: done; or not done with its reason and whether anything was deleted.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The reviewer's forged-restore experiment restores nothing and creates 0 folders in
  the container (today: the file lands there and 4 folders are created).
- **SC-002**: A second forged run that picks the most permissive rule and a conforming name restores
  only into the shape that rule produces (one new folder directly inside the place), and the report
  names this as what remains.
- **SC-003**: Container leftovers, iPhone backups, Remove app's containers, project artifacts in
  `~/Documents` and installers in `~/Downloads` removed by Mac Cleaner restore as before in the
  tests.
- **SC-005**: In the app, every restore of an item into a protected place shows its `~` path and
  waits for the user (end-to-end test); on the command line such items are skipped (test).
- **SC-006**: A restore request whose confirmation names an item the preview did not list, or
  names none, never restores a protected item that was not confirmed (test).
- **SC-004**: An item whose delete deleted nothing is restorable afterwards in 100% of the three
  cases of User Story 2; the cases of acceptance scenario 4 stay partly deleted.

## Assumptions

- The list of protected places follows Apple's documented Files & Folders and Full Disk Access
  categories and well-known Full Disk Access locations (research.md). A place missing from the
  list is protected only by the deny-list; adding places only makes restore refuse more.
- The run's record cannot be trusted: another program can name any rule. FR-002 and FR-003 limit a
  forged restore to the shapes Mac Cleaner's own rules produce: in the data places a new folder
  directly inside `~/Library/Containers` or `MobileSync/Backup` at a free name; in the user's own
  protected folders any free name, at any depth, inside a folder that exists, for any rule Mac
  Cleaner knows. It
  never overwrites (FR-001 of restore safety) and never creates folders in protected places. Closing
  it completely needs proof the other program cannot forge (a record kept where it cannot write),
  which is out of scope; SECURITY.md says so.
- Whether something was deleted is known only from the deleting process's own answer; when no
  valid answer comes after it started, the outcome is unknown and the item stays partly deleted.
