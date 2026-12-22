# Research: Disk space indicators

Decisions behind the built sidebar numbers, with the dates the sources give. Sources:
`docs/PLAN.md` section 7 (M2), the code comments and the commit messages named below. Where no
alternative is recorded, it says so.

## 1. Free space as `df` reads it

- **Decision**: "Your disk" shows the free space as `statfs` reports it (`bavail × bsize`) and the
  volume's total, with a bar of the used share. The line came with the first report in the app
  (2026-11-27).
- **Rationale**: it is the space no file uses now, the number Terminal's `df` shows (the line's
  tooltip).
- **Alternatives considered**: none recorded.

## 2. Refresh after every change, and once more 2 s later

- **Decision** (2026-11-29): the disk numbers
  refresh after purge, removal and restore, and when the window comes to the front. Every refresh
  reads right away and once more after 2 s; a new change restarts the late read, and only the newest
  reading is sent (`changeNotifier`).
- **Rationale**: "APFS can give back the blocks of a large delete a moment later, so the space is
  read once more" (`diskSpace.ts`). Space freed outside the app (the Trash emptied in Finder) shows
  when the window comes back (`index.ts`).
- **Alternatives considered**: none recorded.

## 3. Space waiting to come back: two lines, sidebar only

- **Decision** (2026-12-04, decided with the user, PLAN M2): two lines under "Your disk" in the
  sidebar. "In the Trash" is what `~/.Trash` holds (measured like the `trash` rule, Full Disk Access
  needed; other drives' Trash not counted); a click opens the Trash in Finder, and the app still
  never empties it. "In quarantine" is the Quarantine page's held space; a click opens that page.
  Each line shows only when it holds something, so without Full Disk Access there is no Trash line.
- **Rationale**: it is "space that is used now and comes back later" (`heldSpace.ts` header
  comment). Sidebar only: the Overview, `stats` and the scan's Trash finding already show these numbers
  elsewhere.
- **Alternatives considered**: none recorded.

## 4. The Trash is measured again only when it changed

- **Decision** (2026-12-04, PLAN M2): the lines refresh with the disk numbers (start, every removal,
  restore and purge, the window coming back); the Trash is measured again only when its top level
  changed, in the background, and the old number stays until the new one is ready. The top level is
  compared by the folder's modification time and its sorted names, without Finder's `.DS_Store` and
  `.localized` (`listTrash` in `packages/core/src/rules/safe/trash.ts`).
- **Rationale**: the window comes to the front often, and a big Trash takes a long walk
  (`trashMeter` in `heldSpace.ts`).
- **Alternatives considered**: none recorded.

## 5. The quarantine number never waits for the Trash

- **Decision** (2026-12-04): a reading waits at most 300 ms for the Trash and otherwise
  goes out with the last known Trash value; when the measurement ends, a new reading follows on its
  own (`heldSpaceReader`).
- **Rationale**: the quarantine number is cheap and must follow a removal at once; "a long Trash walk
  does not hold back the quarantine number" (`index.ts`).
- **Alternatives considered**: waiting for the Trash in every reading, the state just before
  this decision.

## 6. Two free-space numbers

- **Decision** (2026-12-04, decided with the user, PLAN M2): "Your disk" shows the free space as
  `df` reads it (statfs) and, below it, "N available with purgeable": what macOS can make free on
  demand (`NSURLVolumeAvailableCapacityForImportantUsageKey`, the number Finder and System Settings
  show), with the purgeable part as a lighter segment of the bar. The tooltip says why deleted files
  can show there first: a Time Machine local snapshot keeps them until the next backup.
- **Rationale**: the "166 GB freed but only 131 GB free" question (PLAN M2); the statistics say
  "Deleted" for the same reason ([cleanup statistics](../20261128-130511-cleanup-statistics/spec.md)).
- **Alternatives considered**: the free space alone, the sidebar's state from 2026-11-27 to
  2026-12-04.
- **Amended** (2026-12-19, decided with the user): with purgeable space the block leads with the
  available space, "N available of M", and splits it below, "X free · Y purgeable"; without it the
  one line "N free of M" stays. Why: the user compared "203 GB free" with System Settings' 422,58 GB
  free and took the sidebar for wrong; System Settings counts purgeable space as free (on that Mac
  about 220 GB, mostly two Time Machine local snapshots kept while the backup disk was away, one
  taken minutes after a 94 GB removal). Leading with free space and adding "available with
  purgeable" below (the 2026-12-04 decision) is the alternative this replaces. Naming Time Machine
  snapshots as the cause in the sidebar (a `tmutil` read) was left for later.

## 8. A Time Machine snapshot hint under the purgeable line

- **Decision** (2026-12-19, the user: "add the Time Machine snapshot hint too"): below "X free · Y
  purgeable" the sidebar names the local snapshots, "2 Time Machine snapshots since Dec 5", read
  with the system probe's `localSnapshotDates` (`tmutil listlocalsnapshotdates /`, the read the
  cleanup statistics already use for their snapshot banner), in parallel with the other disk reads
  and cut off after 2 s. The tooltip says what a snapshot keeps and that macOS removes them as they
  age or when it needs the space, as Apple describes them (rule `system/time-machine-snapshots`).
- **Rationale**: on the Mac that raised the question, two snapshots (one taken four minutes after a
  94 GB removal) held most of the 220 GB purgeable space; the hint names the cause where the number
  shows. `tmutil` does not report a snapshot's size, so the hint gives the count and the oldest day,
  not a size.
- **Alternatives considered**: "… hold deleted files until your backup disk is connected" (the
  proposal), which would need a read of the backup disk's state that the app does not make, and is
  too long for the sidebar's 232 px; reading the snapshots only
  when purgeable space shows, which would make the disk numbers wait for a second round; a click
  that opens History, where the statistics' snapshot banner is (not asked for).

## 7. Read through `osascript`, with strict limits

- **Decision** (2026-12-04, PLAN M2): the value is read through `/usr/bin/osascript` (JavaScript for
  Automation, one volume property, no shell, 2 s timeout), at the same moments as the free space; the
  sidebar shows only "N free of M" when the read fails, the gap is under 1 GB, or the app runs on a
  fake home (smoke and e2e ask nothing beyond statfs). The code also drops a value above the disk's total
  (`diskSpaceReader`), shares overlapping reads and reuses a result for 500 ms, "short, because the
  late read after a removal must see the space APFS gave back" (`availableBytesReader`).
- **Rationale**: not recorded. Related constraint: the project uses no native Node modules
  (`docs/architecture.md`), and the property is a Foundation API (`diskSpace.ts`).
- **Alternatives considered**: none recorded.
- **Closed** ([T001](./tasks.md)): `osascript` gets a minimal environment (`PATH`, `HOME`, `LANG`), not the app's.
