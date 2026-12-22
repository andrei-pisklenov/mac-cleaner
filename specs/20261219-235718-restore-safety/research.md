# Research: Restore never moves aside, and results say what really happened

No open questions came from the spec; the owner decided every behaviour. These are the design
decisions behind the plan.

## 1. Why the swap-aside goes, not just gets more checks

- **Decision**: `restore.ts` never moves what stands at the original place. Any entry found by
  `lstat` there (folder, file, link, a link that points nowhere) skips the item with "Something
  now stands at its original place (<~ path>); move it away, then restore again." The reason is
  built with `tildify(originalPath, home)` in core, so the app, the CLI and the log all show `~`.
- **Rationale**: the quarantine folder (`~/Library/Application Support/MacCleaner/Quarantine/`)
  is not covered by macOS privacy protection (TCC), so a program running as the user without Full
  Disk Access can write a run folder: a `manifest.json` that passes validation and an
  `items/<n>` entry whose device and inode match it. `originalPath` must be inside the home folder
  and not denied, but places like `~/Library/Safari` are protected by TCC, not by the deny-list.
  On Restore, the app (which may hold Full Disk Access) would move the protected folder into the
  quarantine, where the writer can read it. No field of the run can be trusted to tell a real
  recreated cache from such a folder, so the only safe rule is to never move it.
- **Alternatives considered**: deny-listing every TCC-protected place (the list is long, changes
  with macOS, and still trusts the run for everything else); signing manifests (any program
  running as the user can read the key); keeping the swap-aside for Safe items only (`list` comes
  from the run itself).

## 2. The `openFiles` option and the "replaced" result

- **Decision**: `RestoreOptions.openFiles` is removed (it only guarded the swap-aside), and so are
  its two callers' arguments (`apps/desktop/src/main/removalService.ts`,
  `apps/cli/src/core-removal.ts`). `RestoreResult.replaced` is removed from core. The CLI's port
  and its `mac-cleaner.restore` JSON keep `replaced` as an always-empty array, so the schema stays
  version 1 for scripts that read it; `docs/cli.md` says it is always empty. The CLI's text line
  "folders the tools had recreated in the meantime went into quarantine" goes.
- **Rationale**: removing a JSON field would break consumers for no gain; an empty array is
  honest.
- **Alternatives considered**: bumping `schemaVersion` to 2 (a breaking change for one field
  that has no value left).

## 3. What a whole-run restore takes

- **Decision**: with no `items`, `restoreLocked` takes only items with `origin: 'removal'`;
  `replaced-on-restore` entries are left out silently, like items already restored or purged.
  With `items`, every named item is considered, whatever its origin.
- **Rationale**: the origin field comes from the run, but it can only make restore do less, so
  reading it does not break spec FR-002. Restoring a run twice is safe from two sides: restored
  items are no longer `moved`, and the second restore never moves anything aside (it would only
  find the first restore's items at their places and skip).
- **Alternatives considered**: telling replaced entries apart by `isReplacedFindingId` (also run
  data; the origin field is the one the validator checks).

## 4. "Named by itself" on the Quarantine page

- **Decision**: the page always sends item numbers, so the window decides what a bulk tick
  covers. A new pure function in `model/quarantine.ts` returns the keys a run tick, a group tick or
  Select all may tick: every choice except `origin === 'replaced-on-restore'`. The entry's own box
  stays. This covers Delete for good too, since both buttons act on the ticks.
- **Rationale**: the core cannot tell a bulk tick from a single one; the window view already
  carries `origin` (`apps/desktop/src/shared/api/quarantine.ts`). Replaced entries have no group
  (restore dropped it when it made them), so a group tick never covered them anyway.
- **Alternatives considered**: a "whole run" flag in the restore request (a new IPC shape and a
  second meaning for the same call); excluding them only from Restore (the same tick would mean
  different things for the two buttons).

## 5. Skipped or failed: refusals are skipped, an error from the move is checked again

- **Decision**: in `quarantineEntries`, every refusal before the rename is `skipped` with its
  reason: the identity check right before the move (changed, a link), another disk, and
  `moveEntry`'s own refusals (outside the home folder, neither end in quarantine, a symbolic link,
  the destination exists), and any other error before `rename` is called (the item vanished, an
  `lstat` error). `moveEntry` throws these as a distinct refusal error (for example a
  `MoveRefused` class), so the caller tells them from an error of `rename` itself. After an error
  of `rename`, `stillInPlace` checks `lstat(item.real)`: not a link and the checked device and
  inode is `skipped` with the error's text; anything else is `failed`. `moveToTrash` does the
  same: its identity check, and any error, before `trash()` is called is a refusal (`skipped`); after `trash()` throws, or
  returns with the item still there (now `skipped`, "It is still in its place after moving it to
  the Trash"), it checks again.
- **Rationale**: a refusal happens before Mac Cleaner touches anything, so the item never moved
  by its hand, even when something else replaced it (that is what "changed since the scan"
  means; a check of identity after it would wrongly say failed). `rename` and Finder's move are
  the only steps that may have moved something, so only their errors need the second look.
- **Alternatives considered**: one identity check after any error (reports a replaced item as
  failed); matching error messages (brittle).

## 6. A swapped object

- **Decision**: after the rename, when the stored object is not the one checked:
  - put-back succeeds: `skipped`, "The moved item was not the one checked; it was put back"
    (the checked item never moved; manifest state `failed` as for other refusals);
  - put-back fails: the record takes the stored object's `device`, `inode` and `kind`, `bytes` from
    `measure()` on the stored entry (read only; a lower bound when parts cannot be read; 0 when
    measuring throws, with "; its size is unknown" added to the reason),
    `list: 'review'`, `state: 'moved'`, `movedAt`, and the reason "Not the item that was checked;
    it is in Quarantine because it could not be put back"; `origin` stays `removal` and `title`
    stays. The result is `failed` with that reason and one `error` line.
- **Rationale**: `origin: 'removal'` and state `moved` make it restorable from the Quarantine
  page and by a whole-run Undo, back to the place it was taken from, which is where it stood.
  `list: 'review'` keeps it out of the automatic purge and out of a permanent run's delete step
  (`purgeItems` with `allowReview: false`). Constitution V asks for honest sizes and an unknown
  size shown as unknown, so the object is measured where it lies, with the same `measure()` the
  re-check uses; it is real space the quarantine holds, so statistics count it as held.
- **Alternatives considered**: a new origin value (the validator, the window view and the CLI
  would all need it, for one rare case); leaving the record as `failed` (today's dead end:
  neither restorable nor deletable from the page).

## 7. A Trash request whose log line fails

- **Decision**: `moveToTrash` returns `{ items, aborted? }`. When the `request` line cannot be
  written, `aborted` is "Could not write the action log, so nothing was moved to the Trash
  (<error>)" and every item is `skipped` with "Nothing was removed", as `quarantineEntries` does
  for its journal. `removePaths` passes `aborted` on, so `removeChecked` returns it and the
  result heading says "Nothing was removed".
- **Rationale**: same shape and wording as the journal failure the user already sees.

## 8. The race between the check and the move

- **Decision**: unchanged and documented: `moveEntry` checks that nothing stands at its
  destination right before `rename`, and `rename` would replace an empty folder or a file that
  appears in that instant. Node has no exclusive rename (`renamex_np` with `RENAME_EXCL`) without
  a native module, which the constitution rules out.
- **Rationale**: the window is a few microseconds and needs a program racing the restore on
  purpose; the spec records it as an assumption, like the open-files snapshot.
