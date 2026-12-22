# Quickstart: Calmer removal confirmation dialogs

1. `yarn check` (lint, typecheck, Vitest including `model/warningGroups.test.ts`, build).
2. `yarn smoke`: the removal requests are unchanged.
3. `yarn e2e`: the review dialog, Trash, refresh, Quarantine, custom rule and app removal specs.
4. By eye: `yarn dev` with a fake home (see `apps/desktop/e2e/fixtureHome.ts`), tick several Needs
   review items including two installers and a project's node_modules, press Move to Trash:
   - the downloads warning shows once with both installers under it, one tick for the group;
   - no path or package list shows until a row is opened;
   - the Trash warning is two sentences; Continue unlocks once one row is ticked, and only the
     ticked rows move;
   - light and dark look calm and aligned.
