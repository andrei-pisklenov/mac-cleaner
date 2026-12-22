# Research: restore stays out of protected places; a delete that deleted nothing keeps the item

## R1. Which places in the home folder macOS privacy protection (TCC) keeps from other programs

**Decision**: one list in `packages/core/src/removal/protected-places.ts`, two kinds (data places;
the user's own folders), as FR-001 of the spec names them.

**Sources and reasoning**:
- Files & Folders: `~/Desktop`, `~/Documents`, `~/Downloads`, iCloud Drive and third-party cloud
  storage (FileProvider) are protected per app (Howard Oakley, "Privacy: How locations are
  protected", eclecticlight.co, 2026-04-20; "Gaining access to privacy-protected folders",
  2025-02-24). iCloud Drive is `~/Library/Mobile Documents`, FileProvider storage
  `~/Library/CloudStorage`; both are on the deny-list already.
- App data: `~/Library/Containers` has been protected since macOS 14 Sonoma (the same author, in
  the 2025 article's replies); `~/Library/Cookies` and Safari's container need Full Disk Access
  (a reader's report there). The CIS macOS benchmark (2.6.2.1, "Audit Full Disk Access") names
  Mail, Messages and Safari data as what Full Disk Access opens.
- The rest of the data places (`Group Containers`, `Daemon Containers`, `Calendars`, `Reminders`,
  `HomeKit`, `IdentityServices`, `Suggestions`, `PersonalizationPortrait`, `Biome`, `Accounts`,
  `Sharing`, `Metadata/CoreSpotlight`, and in Application Support `MobileSync`, `AddressBook`,
  `CallHistoryDB`, `CallHistoryTransactions`, `com.apple.TCC`, `Knowledge`, `FaceTime`,
  `com.apple.sharedfilelist`; `~/.Trash`) are the folders commonly reported as unreadable without
  Full Disk Access (Terminal without it gets "Operation not permitted" there). They were not
  probed on this Mac: the project never touches the real home folder.

**Why a list that may be too long is fine**: the list only makes restore refuse more. A place
wrongly listed costs a restore that a rule could not have needed anyway (no rule takes items from
there, FR-002), except the user's own folders, where the rules that look there stay allowed.

**Alternatives considered**:
- The rule registry's roots for the item's rule (the reviewer's "narrowing" idea): roots are
  computed per scan (project discovery, tool locations, the system probe), so restore would need a
  full scan context; and the rule ID comes from the forgeable record, so it narrows the same way a
  static table does. A static table of shapes is simpler and can be tested against the rules.
- Asking again for every protected place: a dialog is the window's work (agent C owns the
  protected-items warning); out of scope here.

## R2. Shapes the rules produce in protected data places

| Rule | Place | Shape |
|---|---|---|
| `app-leftovers/containers` | `~/Library/Containers` | a folder directly inside (`roots` is that folder; each leftover is a bundle-ID folder) |
| `apps/remove-app` | `~/Library/Containers` | `Library/Containers/<bundle id>` (inventory's `bundleIdPlaces`) |
| `backups/ios-old` | `~/Library/Application Support/MobileSync/Backup` | a folder directly inside (one per device) |

No other rule's roots lie in a protected data place (checked with a test over the registry
with a fake context, `protected-places.test.ts`). Remove app's other places (`HTTPStorages`,
`WebKit`, `Application Scripts`, …) are not in the list.

In the user's own folders (first version; widened after review to any rule this copy knows,
because the cache and model rules take their folder from the tool's settings, which can point into
Documents): the project artifacts rules (`project-artifacts/node-modules`,
`project-artifacts/python-venv`, `project-artifacts/build-output`) find projects anywhere under the
discovered roots, which include folders in Documents and Desktop; `downloads/installers` looks in
`~/Downloads`; custom rules may look anywhere.

## R3. Knowing that a delete deleted nothing

**Decision** (with a handshake added after review: the process sends `{ ready: true }` and gets
a request only after that, so one that ends or times out before it is ready provably acted on
none; a real fork of a missing worker file emits `spawn` then `exit` code 1, `fork-missing.mjs`):
the delete walk counts what it deleted (`unlink` and `rmdir` that succeeded) and
puts `deleted` in its `changed` and `problems` answers; `parseReply` requires it (a whole number,
0 or more). A process that could not be started (the spawn itself threw before the request was
sent) also deleted nothing.

**Why not a "started" message**: the walk is synchronous; a message sent before it may not have
left the process when it is killed at the time limit, so its absence would not prove nothing was
deleted. Only the walk's own final answer proves it. Without a valid answer, the outcome stays
unknown and the item stays partly deleted.

**Consequence**: an item kept as moved after a failed delete is still a candidate of the automatic
purge when its retention is over (Safe items), so every start tries it again and logs one `error`
line per failure, as today for any Safe item whose purge fails before deleting; spec edge cases.
