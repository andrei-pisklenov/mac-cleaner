# Quickstart: validate Home, one map of the disk

Everything runs on fake homes in the temporary folder. Never try it by changing your own home folder
(constitution, Principle VI).

## Story 1: folders that do not answer

```bash
yarn test reads scan-process pool scanner
```

The tests block reads for real with a named pipe (research, section 1) and use short limits.
Expected:

- one blocked folder: named as not checked, every rule that met it "not checked", the other rules as
  before, nothing inside it offered;
- a blocked folder with evidence outside a rule's own folders (an installed app, a project that uses a
  browser or Node version): that rule offers nothing;
- ten blocked folders over several rules: the wait limit of the whole scan holds;
- a rule that would say "nothing found" about a blocked folder says "not checked";
- Stop during a blocked read: settled within 1 second and no process left behind;
- a slow but healthy read: the same report as without the delay;
- the second scan after a blocked one works;
- a removal whose rule meets a blocked folder: the item is skipped, the app stays usable and quits.

## Stories 2 to 5: the map

```bash
yarn test disk-map claims homeView diskMapStore
```

Expected: every fixture file in one group; hard links across pieces once; worktree share right;
deny-listed folders not entered, `/Library/Keychains`
and `/private/var/db` in the fixture's system folder included; the rows add up to the used space; an unused app's Safe cache counts
once; removed files do not come back in the kept map after a new scan or a restart; a damaged or linked
`disk-map.json` is ignored and never written through.

## The app

```bash
yarn smoke
```

```bash
yarn e2e
```

The new `home.spec.ts` checks: first start, scan, cards that filter, an opened row and its link to
the list, no removal button, keyboard use, restart with the kept map, Stop during the map.

## On a real Mac, read only

After the user's yes: measure once and note the time, the share in Other files (SC-007) and the
slowest healthy read. Write down numbers only, no paths.
