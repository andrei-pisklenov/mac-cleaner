# Quickstart: see the delete refuse a swapped link

1. `yarn install`, then `yarn vitest run packages/core/src/removal/delete-walk.test.ts`: the race
   test builds a stored entry and an outside folder in the temporary folder, swaps folders for
   links to the outside folder while the deleting process works, and expects every outside file to
   stay; the other cases cover a link inside the entry, an unreadable folder and the identity
   checks.
2. `yarn vitest run packages/core/src/removal/purge.test.ts packages/core/src/removal/quarantine.test.ts`:
   the purge outcomes as before (purged, partly deleted, retried only when asked).
3. `yarn smoke` and, after `yarn package`, `yarn workspace @mac-cleaner/desktop smoke:packaged`:
   the smoke run deletes one item for good on its fake home through the app's utility process
   ("1 item deleted for good").
4. `yarn e2e`: Delete for good from the Quarantine page on a fake home.
