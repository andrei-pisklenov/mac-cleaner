# Quickstart: validate the findings report

Everything below runs on a fixture home in the temporary folder, in a hidden window that never
takes focus. Never validate the report by changing files in your real home folder.

## Prerequisites

`corepack enable`, then `yarn install`, from the repository root.

## Unit tests

```sh
yarn test apps/desktop/src/main/scanService.test.ts     # display paths only, removal kind, commands, source allowlist, group nouns
yarn test apps/desktop/src/main/fullDiskAccess.test.ts  # granted, denied, unknown; probes stay in place
yarn test apps/desktop/src/renderer/src/model/groups.test.ts  # one row per group, attribution
yarn test apps/desktop/src/renderer/src/model/scan.test.ts  # earlier report kept
```

## Smoke test

```sh
yarn smoke
```

Expected `SMOKE OK`: the scan finished, the fixture findings and the grouped `node_modules` row are
in the report, no absolute path reached the window, progress arrived, unknown IDs cannot be shown
in Finder and links no rule lists are refused.

## End-to-end

```sh
yarn e2e
```

`apps/desktop/e2e/scan.spec.ts`:

- scans from the Overview; Safe items that can be moved start ticked, Needs review items do not,
  and one project's two `node_modules` folders are one row;
- opens Safe to remove before any scan: "No scan yet", "Scan this Mac", no removal buttons; the
  card's button scans and the items appear on the same tab, the button then says "Scan again";
- the built window carries the strict Content Security Policy.

`apps/desktop/e2e/exclusions.spec.ts` also checks a group's details: its members' heading and its
Removal line.

## Not covered by automated tests

The Full Disk Access note itself: the check reads this Mac's real permission, also on a fixture
home (it only lists folders and opens and closes one file), so the tests see whatever this Mac
grants. The note shows on the Overview, before any scan, whenever the app has no Full Disk Access;
"Open System Settings" opens Privacy & Security › Full Disk Access. The classification is covered
by `fullDiskAccess.test.ts`.
