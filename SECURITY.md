# Security policy

Mac Cleaner moves and deletes files, and the app may hold Full Disk Access. A bug that makes it
offer or remove the wrong thing is a security issue for us, not only a crash.

## Reporting a vulnerability

Please report privately through GitHub: open the repository's **Security** tab and choose
**Report a vulnerability**. Do not open a public issue for it.

Say what you found, how to reproduce it (a fake home folder or a fixture is best), and what it
could remove or expose. You get an answer within a week. We fix confirmed issues on `main` and
credit you in the fix unless you prefer otherwise.

## What counts

- Any way to make the scanner offer, or the removal module move or delete, something outside what
  a rule names: user documents, settings, credentials, other users' files, anything on the
  deny-list (`packages/core/src/deny.ts`) or outside the home folder.
- Ways around the checks the removal module repeats right before acting (links, races, changed
  folders, open files), or around the confirmation steps: Needs review items deleted for good, a
  plan code that removes twice, or a plan, hand-written or not, that makes `remove` act on
  anything a fresh `plan --safe` would not offer. (A plan code is a checksum against mistakes, not
  a signature: anyone who can write your files can make a plan file with a matching code. That
  alone is not a vulnerability, because `remove` trusts only the IDs in it and checks them against
  a fresh scan.)
- Any way to make restore or purge move or delete anything other than a quarantine run's own
  stored entries. A quarantine run folder and its manifest are files in your home folder that any
  program running as you can write, so Mac Cleaner checks them like any other input: restore never
  moves aside what stands at an item's original place, and nothing in a run folder decides what
  restore moves. Deleting for good never follows a link, also one another program swaps in while
  the delete runs: it confirms every folder by device and inode before it lists or deletes
  anything in it, and stops the entry at the first folder that changed
  ([spec](specs/20261220-225901-purge-never-follows-links/spec.md)). Moves into and out of the
  quarantine (removal, Remove app's data, restore) never follow a folder swapped for a link at
  either end: a process of their own reaches both ends from the home folder one name at a time,
  confirming every folder, and moves in two steps through the deepest folder both ends share, by
  names relative to confirmed folders only; afterwards it confirms the moved object is the checked
  one, or puts it back ([spec](specs/20261221-121628-checked-moves/spec.md)). Restore never puts an
  item into a folder macOS protects (another app's container, Safari, Mail, Calendars, the iPhone
  backups, Documents, …) unless one of Mac Cleaner's rules takes items from there, in that rule's
  shape, and never creates folders there
  ([spec](specs/20261221-125240-restore-protected-places/spec.md)).
- Any way to make Mac Cleaner write, append to, replace, create or read a file outside its own
  data folders (`~/Library/Application Support/MacCleaner`, `~/Library/Application Support/Mac
  Cleaner`, `~/Library/Logs/MacCleaner`) through something another program put there. Mac Cleaner
  reaches every file in them one folder at a time from the home folder, names each checked folder
  by its device and inode (macOS's `/.vol`), never opens a data file through a link, a second name
  or a named pipe, and replaces whole files only under a new random name in the same checked
  folder. A link there makes the step stop with a message saying where it is
  ([spec](specs/20261221-122204-data-files-no-links/spec.md)).
- Ways for the app window, a web page or another program to run code with the app's rights or
  its Full Disk Access.
- Absolute paths or other personal data leaking where the docs say they do not (`scan --summary`,
  `stats --json`, the app window).

A Safe rule that turns out to remove data that is not rebuildable is also worth a private report
when it can lose data; otherwise an issue with the rule-proposal template is fine.

## Known and accepted

These are documented trade-offs, not vulnerabilities. Reports that show a way to make them worse
are still welcome.

- **Developer tools run with the app's rights.** A scan runs your own developer tools (`docker`,
  `pnpm`, `uv`, `simctl`, and `brew` when an app installed as a Homebrew cask is removed). Some are
  found in folders you can write to (`~/.local/bin`, `~/.cargo/bin`, `~/.docker/bin`,
  `~/Library/pnpm`, nvm's folders, and usually `/opt/homebrew/bin` and `/usr/local/bin`), and
  macOS may let these child processes use the app's Full Disk Access. A program running as you
  could replace such a tool. Restricting the tool locations, brew's included, is planned
  ([docs/architecture.md](docs/architecture.md), "Not built yet").
- **The move to the Trash goes through Finder.** Finder takes a path and looks it up itself, so its
  move cannot be tied to the folders Mac Cleaner checked right before it. A program that swaps a
  folder above an item for a link in that instant can make Finder move another object to the
  Trash. Nothing is deleted: the Trash keeps it and Put Back returns it. Mac Cleaner reports such a
  move as failed and tells you to check the Trash, when it can tell: the item is still at its
  place, its folder is now a link, or the Trash (readable with Full Disk Access) does not hold it
  ([spec](specs/20261221-121628-checked-moves/spec.md), FR-009 and FR-010).
- **A forged quarantine run can still restore into the shapes Mac Cleaner's rules produce.** A
  run's record can be written by any program running as you, and it names the item's rule. So a
  forged run can still make restore move that program's file to a free name in a protected place
  that one of the rules takes items from: a new folder directly in `~/Library/Containers` or in the
  iPhone backups folder, or a new entry at any free name inside an existing folder in Desktop,
  Documents or Downloads for an item of any of its rules (many rules take their folder from the
  tool's settings, which can point there). The app asks before any such restore and shows each
  item's exact place; the user's yes holds only for the record that was shown (a record rewritten
  since is skipped), and the command line never restores into a protected place. Restore never
  overwrites, never creates folders in protected places, and never writes anywhere else protected.
  Closing this completely needs a record no other program can write, which Mac Cleaner does not
  have ([spec](specs/20261221-125240-restore-protected-places/spec.md), Assumptions, User Story 3).
- **What another program did to an item while it sat in quarantine can outlast its restore.** The
  quarantine is readable and writable by any program running as you, so such a program can change
  the item's content there. A restore into a place macOS protects refuses an item with a file that
  has more than one name (a hard link) or that holds another volume: it checks before the move, and
  again once the item has landed, where a program without Full Disk Access can no longer add a
  name; an item found with one then goes back to Quarantine, to a fresh unpredictable name in its
  run when its old name is taken. Not covered: the moment between the landing and that second
  check; a program that stops every move back at that moment, by making Mac Cleaner's own
  quarantine folders unusable (a link in place of the run folder, a folder made read-only) or by
  locking the item through its other name (`chflags uchg`), after which the item stays at its place
  and the result and the log say so plainly; a file the program opened while the item sat in quarantine and keeps
  open after the restore; and content it changed there. An item with hard links for ordinary
  reasons (`git clone --local`, `cp -al`) stays in Quarantine with the reason; restore it elsewhere
  by hand if you need it.
- **The instant around a move's renames.** Each step of a move into or out of the quarantine is
  checked and then made by name inside a confirmed folder. Another program that swaps the staging
  name, in a folder it can write, in the microseconds between the check and the rename, can have its
  own object land where the item belongs. Mac Cleaner sees it right after and moves it straight out
  to a fresh name in the shared folder, and the result says so. For that instant the object stands
  at the item's place ([spec](specs/20261221-121628-checked-moves/spec.md), FR-004, FR-008).
- **The optional local signing certificate.** `scripts/create-signing-identity.sh` creates a
  certificate that any program running as you can use through `codesign`, without a prompt, to
  sign code that macOS then treats as Mac Cleaner, with its Full Disk Access. The README explains
  this before you create it; the default ad hoc signing does not have this problem.
- **Quarantine is not a protected place.** macOS privacy protection guards some places: another
  program can read them only with Full Disk Access or, for an app's container, with your consent.
  The quarantine (`~/Library/Application Support/MacCleaner/Quarantine`) is not one of them, so
  an item moved there from such a place can be read by any program running as you until it is
  restored or deleted for good; Needs review items wait there until you decide. The app marks
  items from `~/Library/Containers`, `~/Library/Group Containers` and
  `~/Library/Application Support/MobileSync` (iPhone and iPad backups), says so before they move
  to quarantine and on the Quarantine page, and shows nothing for the Trash or deleting for good
  ([spec](specs/20261221-121023-protected-place-warning/spec.md)). macOS protects more places than
  these (Apple's own data, which no rule offers, and on newer versions some apps' folders); an
  item from a place the app does not know loses its protection in quarantine all the same.
- **Chromium's own files.** The window's session lives in memory, and Chromium's session data
  (caches, storage, Local State) goes to a new folder of each start in the per-user temporary
  folder, so Chromium writes almost nothing by path into `~/Library/Application Support/Mac
  Cleaner`: only the single-instance lock entries (`Singleton*`). The app checks that folder before
  Chromium starts and refuses to start when it is a link, and a refused start ends before Chromium
  starts. Chromium gets the per-start folder by its identity (`/.vol/<device>/<inode>`), so
  renaming it and putting a link in its place does not redirect Chromium. What Chromium writes
  inside its folders is still Chromium's own: Mac Cleaner cannot keep it from following a link
  another program plants inside the new folder, which that program must find and race first. The per-start folders are left to macOS's
  clean-up of the temporary folder, because deleting them would walk a folder another program can
  change.
- **A home folder on a disk without `/.vol`.** On a disk where folders cannot be reached by
  identity (a network home), Mac Cleaner refuses to write or read its data folders rather than
  fall back to paths, so removal, restore and saving settings stop with a message.

## Supported versions

Only the newest release and the latest `main` are supported. No binaries are published: build
from source as the README describes.
