# Research: Created and updated dates, sortable lists

## 1. Where Created comes from

- **Decision**: `lstat(root).birthtimeMs` of the item itself, read where the root is already
  `lstat`ed (the walker's `measure`, the Large folders walk for each listed folder). A value of
  0 or less, or `NaN`, is unknown.
- **Rationale**: APFS and HFS+ keep a birth time and Node exposes it on macOS; it costs no extra
  call. For a `node_modules` folder it is the first install, which is what "created" means to the
  user.
- **Alternatives**: the oldest `mtime` inside (needs a second pass over the same numbers and is
  misleading: npm writes package files with a fixed 1985 time); `ctime` (changes on every
  permission or rename, not a creation time).

## 2. Where Updated comes from

- **Decision**: the existing `newestChangeMs` (newest `mtime` of anything inside, the root
  included); unchanged.
- **Rationale**: already measured and already used by the removal guard; the user picked it.
- **Alternatives**: the root's own `mtime` (misses changes deeper inside); `atime` (macOS does not
  update it reliably, `noatime`-like behaviour).

## 3. Measure pool

- **Decision**: add `createdMs` to `MEASUREMENT_KEYS`, so a worker's reply must carry it as a
  finite number (0 when unknown).
- **Rationale**: the pool trusts only listed numeric fields; leaving it out would drop the value.

## 4. Group rows

- **Decision**: a group's Created is the oldest known Created of its members, its Updated the
  newest known Updated; unknown when no member has one.
- **Rationale**: "how old is this project's stuff" is answered by the oldest creation and the
  latest activity.

## 5. Date form

- **Decision**: `dateForm: 'relative' | 'absolute'` in `SettingsView`, default `relative`,
  sanitized like the other settings and saved through the existing `saveSettings`. The window
  shares it through a React context, so one click changes every date at once. Relative text uses
  `Intl.RelativeTimeFormat('en')` (English like the rest of the window) with `numeric: 'always'`
  on whole days, months (≥ 30 days) and years
  (≥ 365 days), so one month reads "1 month ago", an age, not "last month", a calendar period;
  less than a day reads "today". The formatter takes `now` for tests. Absolute uses the existing
  medium date format. The other form is the `title`.
- **Rationale**: the user asked for the choice to survive a restart; settings already persist and
  validate values.
- **Alternatives**: `localStorage` (the renderer has a sandboxed origin; settings is the one place
  the app keeps choices, and the main process validates it).

## 6. Sorting

- **Decision**: a sort is `{ key: 'size' | 'created' | 'updated', descending: boolean }`. A click
  on the active header flips the direction; a click on another header picks it with its first
  direction (Size descending, dates ascending: oldest first). Unknown dates go last in both
  directions; ties go largest first, then by title. The sort is applied to each section's entries
  and kept per list in the App component's state (lost on restart).
- **Rationale**: matches the spec; sections keep their meaning; a pure comparator is easy to test.

## 7. Command line

- **Decision**: `SummaryItem` gets `created` and `updated` (ISO or `null`); the text summary adds
  "updated <date>" to each Safe item line. `scan --json` gets `created` / `createdMs` on findings
  next to the existing `newestChange` / `newestChangeMs` (which is Updated). `schemaVersion` stays
  1: the fields are additive.
- **Rationale**: renaming `newestChange` would break the guard and readers of the full report.
