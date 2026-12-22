# Quickstart: validate exclusions

Everything below runs on temporary fake homes. Never hide or un-hide items in your own app's
settings to try this feature from a test, and never run `remove` on your real home while working on
the repository (constitution, Principle VI; `CLAUDE.md`).

## Prerequisites

`corepack enable`, then `yarn install`, from the repository root.

## Unit and CLI tests

```sh
yarn test packages/core/src/exclusions.test.ts apps/cli/src/exclusions.test.ts
```

Expected: all pass. They cover:

- `applyExclusions`: the report as it is without exclusions; one item, one group and a whole rule
  hidden and nothing else; exclusions that match nothing are ignored; the report's problems never
  change.
- `sanitizeExclusions`: well-formed entries kept once, the rest dropped; no more than the limit and
  nothing that is not a list.
- `readExclusions`: read from the app settings file below the given home; none without a file; an
  error for a damaged or unreadable file.
- The command line: excluded items left out of the summary and counted; a whole rule hidden from the
  full scan with its IDs listed; an excluded item never planned and `--exclude` for it accepted; an
  item excluded after the plan skipped while the rest is removed; nothing planned when the
  exclusions cannot be read; `exclusions list` and where to change them.

## Smoke test

```sh
yarn smoke
```

Expected: `SMOKE EXCLUSIONS OK` and `SMOKE EXCLUSIONS UNDO OK`. On the fixture home the window hides
the npm cache from its details (notice, gone from the list, "hidden by you" note, back after Undo);
through the bridge it hides one item, one project and one rule (`review:3,safe:1` hidden); a removal
request and "Show in Finder" for the hidden item do nothing; unknown targets and kinds are refused;
the CLI's reader sees the three entries in the same file; Settings lists them and "Suggest again"
brings everything back. No absolute path reaches the window.

## End-to-end tests

```sh
yarn e2e exclusions.spec.ts
```

Three tests in the hidden window on a fresh fake home: "Never suggest this" hides an item, Undo and
Settings bring it back (and the folder is still on disk); "Never suggest this project" hides both
folders of a project and Undo brings them back; "Never suggest anything this rule finds" hides
every item of the rule and Undo brings them back.
