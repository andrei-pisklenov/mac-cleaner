# Data Model: A warning when an item from a place macOS protects goes to quarantine

## Protected places (core, `privacy-places.ts`)

| Place (relative to the home folder) | Marked | Source |
|---|---|---|
| `Library/Containers` | strictly inside | Apple: app containers, macOS 14+ |
| `Library/Group Containers` | strictly inside | Apple: app group containers, macOS 15+ |
| `Library/Application Support/MobileSync` | itself and inside | test on macOS 27.3 without Full Disk Access; backups rule |

`privacyProtectedPlace(realPath: string, home: string): string | null` returns the place in `~`
form (for example `~/Library/Containers`) or null. Compared in lower case (the volume ignores case;
matching more only warns more). Relative or outside-home paths: null.

## Marks

| Where | Field | Set when |
|---|---|---|
| `Finding` (core) | `privacyProtected?: true` | the finding has a path (`measuredEntry`) and the helper names a place for its real path |
| `AppPart` (core) | `privacyProtected?: true` | the part's real path is in a place |
| `FindingView` (desktop) | `privacyProtected: boolean` | from `Finding` |
| `AppPartView` (desktop) | `privacyProtected: boolean` | from `AppPart` |
| `QuarantineItemView` (desktop) | `privacyProtected: boolean` | the helper names a place for the item's recorded `originalPath` |

Never stored in the manifest, the log or settings; never read by removal, the guard, restore or
purge.

## Note (renderer, `model/protectedNote.ts`)

Input: the titles of the marked items (or the labels of marked data folders). Output: null for
none, else the lead and the two sentences, singular or plural; at most three titles, then
"and N more".
