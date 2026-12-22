# Quickstart: Collapsible sections in the findings lists

Prerequisites: `corepack enable`, `yarn install`. Everything runs on fake homes.

1. `yarn check`: lint, typecheck, the unit tests of `model/sections.ts`, build.
2. `yarn smoke`: the list UI check (`sectionFolds`) closes Safe to remove's Ready section, checks it
   shows no rows and its header ends in "· N selected", and opens it again.
3. `yarn e2e` (about a minute, hidden window): `apps/desktop/e2e/list-sections.spec.ts` checks
   - closing "Waits until an app quits" and "You can choose" in Needs review hides their rows; the
     header keeps name, count and size; Enter opens again ([contract](./contracts/window-ui.md));
   - ticks in the closed first section: header "· N selected", footer unchanged, the confirmation
     lists every ticked item; opening hides the count;
   - Safe to remove's sections stay open while Needs review's are closed;
   - a page change and a new scan keep the fold; after the scan the closed "Ready" counts the
     ticked Safe items;
   - Large folders opening an item in a closed section opens it.
4. By hand (`yarn dev`): close a section, check the chevron turns and the details switch to an open
   row.
