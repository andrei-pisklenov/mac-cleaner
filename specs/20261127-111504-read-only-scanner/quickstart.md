# Quickstart: validate the read-only scanner

Everything below runs on temporary fake homes. Never validate the scanner by changing files in
your real home folder.

## Prerequisites

`corepack enable`, then `yarn install`, from the repository root.

## Unit tests

```sh
yarn test packages/core/src/scanner.test.ts      # path checks, refusals, not checked, cancel, workers
yarn test packages/core/src/deny.test.ts         # deny-list, case, System roots, walkAccess
yarn test packages/core/src/measure/measure.test.ts # allocated bytes, hard links, links, sparse files
yarn test packages/core/src/measure/pool.test.ts # same results as in-process, fallback, re-measure
yarn test packages/core/src/system/probe.test.ts # runTool environment, parsers, isolated probe
yarn test packages/core/src/paths.test.ts packages/core/src/measure/size.test.ts packages/core/src/limit.test.ts
yarn test packages/core/src/rules/index.test.ts  # unique IDs, Safe sources, evidence anchors, https
yarn test packages/core/src/rules/doc.test.ts    # docs/rules.md matches the rules
yarn test packages/core/src/rules/shared/projects/walk.test.ts  # walk reuse finds every change
yarn test packages/core/src/rules                # every rule's fixture tests
```

Expected: all pass. `yarn check` runs them with lint, typecheck and build.

## Smoke test

```sh
yarn smoke
```

Builds the app and starts it hidden, scanning a fixture home with an isolated system probe. It
prints `SMOKE OK` when the scan finished, the expected fixture findings and groups are there, no
absolute path reached the window, progress events arrived and the measuring utility processes
answered at least once (`workerAnswers > 0`).

## End-to-end

```sh
yarn e2e
```

`apps/desktop/e2e/scan.spec.ts` scans the fixture home (`e2e/fixtureHome.ts`) and checks the Safe
and Needs review items and one grouped project row.

## Not covered by automated tests

- Measuring processes reading `~/Library` with Full Disk Access in the packaged app (see
  [tasks.md](./tasks.md)).
- The speed numbers in [research.md](./research.md) were measured by hand on 2026-12-04.
