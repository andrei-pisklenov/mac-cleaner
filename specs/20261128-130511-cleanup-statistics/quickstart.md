# Quickstart: validate cleanup statistics

Everything below runs on fixtures and temporary fake homes, never on your real home folder
(constitution VI).

## Prerequisites

`corepack enable`, then `yarn install`, from the repository root.

## Unit tests (Vitest)

```sh
yarn test packages/core/src/stats/stats.test.ts
yarn test apps/cli/src/core-removal.test.ts
```

`stats.test.ts` covers (US1 to US3): a quarantine then a purge counted once; held, restored and
neither as freed; failed or partly purged items never held; stale manifest and missing log lines;
log alone when the record is gone; tool commands freed and Trash apart; damaged lines skipped and
counted; invalid sizes ignored; items moved aside on restore not counted; breakdown by list and
"Other"; removed apps; split by how with "unknown" for old purges; the snapshot note and measured
free space; and, on a fake home, that the numbers match what the removal module did.

`core-removal.test.ts` ("reports the space freed, held and restored with stats") covers US4:
`stats --json` empty, then one deleted and one held, the text after a restore, no home path in the
output, and the usage error for an extra argument.

## Smoke test

```sh
yarn smoke
```

Step 5 reads the statistics through the window API after the smoke removals: the permanent npm
item is the only deleted item, its size matches, it counts this month, nothing is held after the
restore, the Trash items count apart, and the History band renders.

## End-to-end test

```sh
yarn e2e
```

`history.spec.ts` checks that the band shows on History after a removal and a restore.

## Before a commit

`yarn check`.
