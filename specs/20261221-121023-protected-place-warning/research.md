# Research: A warning when an item from a place macOS protects goes to quarantine

## 1. Which places macOS protects from other programs

**Decision**: the closed list is the inside of `~/Library/Containers`, the inside of
`~/Library/Group Containers`, and `~/Library/Application Support/MobileSync` with everything in it.

**Sources and tests**:

- **App containers (macOS 14 and later)**: WWDC23 session 10053, "What's new in privacy": "macOS
  Sonoma ... ensures that they give permission before an app can access data in an application
  data container from a different developer." Apps with Full Disk Access and apps of the same
  developer team are exempt. [Protecting local app data using containers on macOS | Apple
  Developer](https://developer.apple.com/documentation/xcode/protecting-local-app-data-using-containers)
  says the same and that any app outside the container's app group gets a prompt. Already cited in
  `docs/rules-evidence.md` section 24. Documented, not probed: reading inside another app's
  container can raise a consent prompt on the owner's screen, so the research did not try.
- **App group containers (macOS 15 and later)**: the same Apple page ("In macOS 15 and later, app
  group containers also offer ... protection ... Any app not in the app group that attempts to
  access locations protected by an app group or app data container, results in a prompt") and
  WWDC24 session 10123. No global rule offers anything there (the folder is on the deny-list
  exactly; a custom rule could offer inside it), so it is on the list for custom rules and for
  completeness.
- **iPhone and iPad backups**: Apple documents no list of the places Full Disk Access opens; its
  support article on Full Disk Access ([support.apple.com/149699](https://support.apple.com/149699))
  speaks of "messages, emails, photos and videos, data from other user accounts, and more". A test on
  macOS 27.3 (Darwin 27.3, December 2026), from a shell whose app has no Full Disk Access, listed
  folders read only and printed whether each could be read, how many entries it had and, for
  the subfolders of a few Library folders, the names of those it could not read (kept out of the
  repository): `~/Library/Application
  Support/MobileSync` and `.../MobileSync/Backup` gave "Operation not permitted", as did
  `~/Library/Safari`, `~/Library/Messages` and `~/.Trash` (controls known to need Full Disk
  Access), while `~/Library/Caches` and `~/Library/Application Support` could be read. The
  backups rule already reports "this needs Full Disk Access" when it cannot list the folder
  (`rules-evidence.md` section 27).

**Places Remove app takes that are not protected**: in the same test `~/Library/HTTPStorages`,
`~/Library/WebKit` and `~/Library/Application Scripts`, and every folder in them, could be read
without Full Disk Access. They are not marked (the review finding F3 named web storage and
cookies; the test does not support it). `Library/Caches/<id>`, `Application Support/<id>`, `Logs`,
`Preferences` and `Saved Application State` are ordinary places.

**More protected places the list leaves out**: the same test found Apple's own data unreadable
(for example `~/Library/Suggestions`, `~/Library/Cookies`, `~/Library/Application
Support/AddressBook`, some Apple folders in `~/Library/Caches`) and, on macOS 27.3, two ordinary
apps' folders in Application Support. Those carry extended attributes that could not be read
either, so their protection may be attached to the folder and travel with it; no mechanism was
found in the sources read. No global rule offers any of them: Apple folders are left
out by the rules (`APPLE_PREFIXES`, the unnamed caches' Apple list) or denied, and Remove app takes
a folder by an app's name only as a guess that is never removed. A path list cannot know every
such place, and the app cannot test protection itself while it has Full Disk Access (its child
processes inherit it). So the list stays closed, and `SECURITY.md` says in general words that
anything moved to quarantine loses the protection macOS gave its place.

**Alternatives considered**:

- Test at run time from a process without Full Disk Access (a `launchd` job): complex, a new
  system interaction for a warning, and still blind to consent-based container protection.
  Rejected.
- Mark every folder Apple names (`com.apple.*`): no rule offers them; a guess list from one Mac.
  Rejected.

**The premise that quarantine is readable**: in the same test, the app's own data folder and its
`Quarantine` folder could be listed, and a run's `manifest.json` read, without Full Disk Access
(read only; only counts printed). That a protected item stays protected after a move to another
place was not tested: it would mean moving a protected folder in the real home folder, which
this project never does, and fake homes in the temporary folder are not protected places. So
whether the protection follows the path (as the final safety review assumed) or partly travels
with the folder is not proven. The note informs only: if an item kept some protection, the note
was cautious, and nothing else depends on it.

## 2. Where the mark lives

**Decision**: derived from the path wherever it is shown: at scan time for findings and app data
folders (core), when the Quarantine page is read for quarantine items (main, from the manifest's
`originalPath`). Never stored.

**Rationale**: works for runs recorded before this version and for custom rules without a rule
change; nothing new in the manifest (the journal belongs to other work, and another program can
write the manifest anyway: a forged record can only add a warning).

**Alternatives considered**: a field set by each rule (misses custom rules and Remove app, needs
rule version bumps); a field stored in the manifest (older runs unmarked, journal change).

## 3. How the dialogs say it

**Decision**: a separate note, not a finding warning. Shown only when the mode is quarantine and a
marked item would move; one note per dialog that names the marked items (three titles, then "and
N more") followed by the owner's two sentences, in the plural when more than one. It asks for no
tick.

**Rationale**: the statement is about quarantine. In the Trash the item keeps a protection (the
test above), and deleting for good leaves nothing to read, so a warning attached to the finding,
shown for every mode, would be wrong for two of three modes. Finding warnings also drive the
grouping and per-item acknowledgement of the calm removal dialogs (FR-001, FR-003, FR-006); a
mode-dependent warning there would change what the user ticks.

**Wording**: the owner's approved text, "While in Quarantine, other programs on this Mac can read
it (macOS protects it only in its own place). Delete it for good when you are sure." It does not
contradict the step 2 note ("Restorable from Quarantine for N days"): Needs review items are
restorable for that long and then wait for the user (guarded removal User Story 4), never deleted
automatically. Leading line: "<title> comes from a place macOS protects." /
"<n> items come from places macOS protects: <titles>." Remove app: "Its <label> comes from a
place macOS protects." with the same two sentences (labels joined with "and").

**Not said**: that Move to Trash keeps the protection. The test saw `~/.Trash` protected on one
macOS version; Apple does not document it. Left to the owner as a decision.

## 4. Quarantine page

**Decision**: a marked item whose state is `moved` shows "Other programs on this Mac can read it
here; macOS protects it only in its own place." under its path; its run shows, also while closed,
a small note: "Holds an item from a place macOS protects: other programs on this Mac can read it
here. Delete it for good when you are sure." (plural for several). Restored, deleted and partly
deleted items are not counted (a partly deleted item may still hold readable parts, but it can
no longer be restored and the purge already asks for a delete; the note would add nothing to
do).

## 5. Command line

**Decision**: `Finding.privacyProtected` and `AppPart.privacyProtected` are optional and present
only when true, so the full JSON report gains them without a schema change, as `sizeUnknown` did.
The summary and plans are unchanged (the CLI never removes Needs review items; no Safe rule offers
an item from these places).
