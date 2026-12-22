# Quickstart: validate the System list

Everything below reads a fixture folder that stands for `/`. Never point the System rules at the
real `/` in a test, and never remove anything from `/Library` to try a rule (constitution,
Principle VI).

## Prerequisites

`corepack enable`, then `yarn install`, from the repository root.

## Unit tests

```sh
yarn test packages/core/src/rules/system/system-rules.test.ts packages/core/src/scanner.test.ts \
  packages/core/src/deny.test.ts apps/cli/src/summary.test.ts
```

Expected: all pass. They cover:

- Time Machine local snapshots: date and time from a snapshot name; count and dates as information
  only; nothing without snapshots; not checked without `tmutil`.
- Rotated system logs: newsyslog archive names and nothing else; only archives directly in the three
  folders, one row per folder; never another user's files; never removed, whatever is asked (each
  mode, typed `delete`, warnings acknowledged); nothing in empty folders, not checked when no folder
  can be read.
- Launch jobs: a program is missing only for an absolute path the scan can check; agents and daemons
  whose program is gone, nothing else; unreadable job files are counted, never called missing.
- Scanner: the System list may show what root owns, never what another user owns.
- Deny-list: inside the System list's folders may be listed, never the folders themselves.
- CLI summary: System totals and rows, grouped as the app groups them.

## Smoke test

```sh
yarn smoke
```

The fake home has `SystemRoot/private/var/log/` with `system.log` (in use) and the archives
`system.log.0.gz` and `system.log.1.gz`. Expected: `SMOKE SYSTEM UI OK`: the System view shows one
row "Old logs in /private/var/log · 2 files" with no checkbox and no footer, the archive's removal
kind is `report`, and the main process refuses a direct removal request with "It is shown only; you
remove it yourself".

## End-to-end tests

The end-to-end fixture home has a `SystemRoot` too (`apps/desktop/e2e/fixtureHome.ts`), so no
test reads the real `/Library`, but no `apps/desktop/e2e/` spec checks the System view yet.
