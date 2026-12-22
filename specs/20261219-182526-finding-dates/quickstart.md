# Quickstart: check created and updated dates

Prerequisites: `corepack enable`, `yarn install`. Everything runs on fake homes.

1. `yarn test`: the walker, pool, scanner, Large folders tree, inventory, settings, date formatting,
   sorting and summary tests pass.
2. `yarn smoke`: the smoke run reports that findings and Large folders entries reach the window
   with `created` and `newestChange` set.
3. `yarn e2e`: `finding-dates.spec.ts` scans the fixture home, checks that rows show Created and
   Updated, clicks Updated and sees the oldest change first in its section, clicks a date and sees
   every date switch to the absolute form, and finds the form stored in the fixture's
   `settings.json`.
4. CLI: in a test, `buildSummary` on a report with known dates gives `created` and `updated` per
   Safe item and the text line ends with "updated …".
5. By hand (`yarn dev` or `yarn smoke --screenshots` when available): the columns line up in Safe
   to remove, Needs review, System and Large folders, and an app's data folders show both dates.
