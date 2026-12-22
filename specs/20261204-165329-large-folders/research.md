# Research: Large folders

Decisions behind the built view and the measurements behind its time left. Sources:
`docs/PLAN.md` (section 7, M1, and section 4.1), the code comments and the commit messages named
below. Numbers are kept as the sources state them. Where no alternative is recorded, it says so.

## 1. Measured on demand, never during a scan

- **Decision**: one sidebar entry, measured when the user asks, never during a scan
  (2026-12-04, PLAN M1). The scan is refused while a walk runs, and a walk while a scan runs
  ("both walk the disk", `apps/desktop/src/main/ipc/scan.ts`).
- **Rationale**: a home walk takes minutes and competes with the scan for the disk.
- **Alternatives considered**: none recorded.

## 2. Read only in v1

- **Decision**: no removal from the view in v1; a folder a rule covers links to its finding, where
  it is removed with the usual checks (PLAN M1; constitution, Principle I).
- **Rationale**: not recorded beyond the constitution, Principle I: features that only look stay
  read only until a spec adds a removal path.
- **Alternatives considered**: none recorded.

## 3. The deny-list, entered only partly

- **Decision** (2026-12-04, PLAN section 4.1): Photos, Music and similar libraries and `.git`
  folders are sized from metadata (lstat and readdir, never a file opened) and shown as one
  protected row, never listed or offered; every other protected tree (Mail, Messages, Keychains,
  iCloud Drive, CloudStorage, `.ssh`, `.gnupg`, the app's own data, other users) is not entered at
  all (`walkAccess` in `deny.ts`; a new deny entry is closed by default). Cloud folders at the top
  of the home folder (Dropbox, OneDrive...) are not entered either.
- **Rationale**: a synced folder is not entered "so the walk never makes the service fetch
  anything" (`measure/tree.ts`); why libraries and `.git` folders are sized rather than closed is
  not recorded.
- **Alternatives considered**: none recorded.

## 4. Three levels per walk, deeper ones when opened

- **Decision**: the home folder's folders largest first, three levels per walk and deeper ones
  measured when opened (PLAN M1). Opening a deeper folder leaves the folders above as measured;
  only Measure again puts the new walk into the folders above and works out their totals again
  (2026-12-04).
- **Rationale**: a second walk counts hard links again, so mixing it into the totals above would
  change them for no real change on disk (`largeFoldersService.ts`, `keep`).
- **Alternatives considered**: none recorded.

## 5. Cloud files count as using no space

- **Decision**: files not downloaded from iCloud count as using no space (PLAN M1); the details say
  how many there are.
- **Rationale**: they have content but no blocks on this disk.
- **Alternatives considered**: none recorded.
- **Open**: on a Mac with iCloud Desktop & Documents, whether reading an evicted folder makes macOS
  fetch its list of names (never file contents are read) is not verified yet ([tasks.md](./tasks.md)).

## 6. Time left from the previous walk's count

- **Decision** (2026-12-04, PLAN M1): while it measures, the view shows the time left. The estimate
  is the previous walk's count of files and folders, scaled by how much the disk's used inodes
  changed since, divided by the walk's speed (the average mixed with the last half minute).
- **Rationale**, as measured: three read-only walks of a home folder of 16.7 million files and 2.7
  million folders (488 GB) took 5.6, 4.4 and 5.4 minutes. The count barely changed between walks
  (under 0.01%); the speed did, by up to 2x within one walk while other work used the disk. The
  estimate was within about 15% while the speed held and up to 1.7x too high when it rose.
- **Alternatives considered**: bytes ("useless for it": 40% of the bytes were counted at 90% of the
  time); the disk's used inodes alone (overestimate by 1.3 to 2.4x, as an upper bound); Spotlight
  (did not answer within 2 minutes).
- **Detail from the code**: the change of used inodes scales the count by at most half or double,
  "so an odd reading cannot run away" (`expectedEntries` in `timeLeft.ts`).

## 7. Early in a walk, the previous walk's speed

- **Decision** (2026-12-04): early in a walk the speed leans on the previous walk's
  average speed, and the more of the walk is done, the more on its own (weighted by the share
  done).
- **Rationale**, as measured: a fourth walk, three hours later, started slowly (12% of the entries
  in the first 30% of the time) and showed 14 minutes when 5 were left, 3x too high for two
  minutes. Replayed on all 20 pairs of the five walks, the label was within 0.57 to 1.9x of the real
  time left (0.67 to 3.3x without), and never went up; the low end is a slow walk after a fast one
  (3 minutes shown, 5 left).
- **Alternatives considered**: this walk's speed alone, the state before this decision (0.67 to 3.3x).

## 8. Smoothing starts with the estimate

- **Decision** (2026-12-04): the recent speed is smoothed over about 30 seconds,
  starting at 10 seconds from the average so far (`timeLeft.ts`).
- **Rationale**: "a short burst in the first moments (folders already in the cache) never weighs
  more than its share of the time".
- **Alternatives considered**: none recorded.

## 9. Coarse steps that only go down

- **Decision** (PLAN M1, `timeLeft.ts`): the view shows the time left only after 10 seconds, in
  steps (whole minutes, then a minute, 45, 30, 20 and 10 seconds, then "almost done" from 99%) that
  only go down unless the estimate stays two steps higher for 10 seconds, and the bar fills by the
  share of entries done. The code adds one step that PLAN does not name: 5 seconds, shown as "a
  few seconds left"; whole minutes start above 90 seconds and show at least 2.
- **Rationale**: the speed changes between and within walks, "so the estimate is approximate and
  shown in coarse steps that only go down" (`timeLeft.ts` header comment).
- **Alternatives considered**: none recorded.

## 10. The first walk shows the time so far

- **Decision** (PLAN M1): the first walk on a Mac has nothing to compare with and shows the time so
  far instead.
- **Rationale**: it "has nothing to compare with" (PLAN M1).
- **Alternatives considered**: none recorded.

## 11. The count kept across restarts, numbers only

- **Decision** (PLAN M1): the count and duration of the last home walk are kept across restarts
  in `large-folders.json` in the app's data folder: numbers only, no paths. "Measure again" and
  deeper folders use the counts and speed of the walk in memory. The file also holds its `version`
  and the walk's date (`walkCountStore.ts`); a walk of a subfolder keeps no count.
- **Rationale**: a lost or broken file only costs the estimate of one walk, so it is written in
  place, not atomically (`walkCountStore.ts`).
- **Alternatives considered**: none recorded.
