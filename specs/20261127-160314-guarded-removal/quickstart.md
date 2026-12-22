# Quickstart: validate guarded removal

Everything below runs on temporary fake homes. Never try a removal, restore or purge on your real
home folder (constitution VI).

## Prerequisites

`corepack enable`, then `yarn install`, from the repository root.

## Unit tests (Vitest)

```sh
yarn test packages/core/src/removal    # guard, quarantine, moves, lock, restore, purge, journal, Trash, tool commands, apps
yarn test apps/desktop/src/main/removalService.test.ts apps/desktop/src/main/settings.test.ts
yarn test apps/cli/src/core-removal.test.ts   # the same module through the CLI's plans
```

What they prove (one test file per module in `packages/core/src/removal/`):

- Safe item to quarantine and back exactly; permanent mode through the quarantine; a half-finished
  permanent purge reported as failed (US1, US5).
- Skips for changed items, links, running or unknown owners, open files; nothing moves when
  `lsof` fails or the journal cannot be written; an edited report cannot turn Review into Safe
  (US2).
- Review items never deleted for good and only with the typed word and acknowledgements (US3).
- Restore swaps aside what the tool recreated, never what a program has open, never through a
  link (changes with [restore-safety](../20261219-235718-restore-safety/spec.md): restore skips
  an item whose place is taken); tampered and damaged manifests are not trusted; purge removes
  links as links, waits for
  Review items, marks partly purged items, serialises concurrent purges, also from another
  process (`lock.test.ts`), repairs gone items (US4).
- Moves only into or out of the real quarantine, never onto a dangling link; a linked quarantine
  folder gets nothing created at its target; an item swapped right before its rename is put back.
- Trash mode refused without a trasher, logged first, failure when the item stays (FR-021).
- Tool commands only when named on their own, from the tool list, uv and pnpm measured before and
  after (US6).
- App removal: Trash or the matching Homebrew cask (the same check as the dialog's), never
  name-only or shared folders, nothing when the app cannot go, its cask changed since the scan, or
  the log cannot be written; every failure after the request is logged (US7).
- The `open files (real lsof)` block runs the real `lsof` read-only to check parsing.

## Smoke test

```sh
yarn smoke
```

Builds the app and starts it hidden on a fake home. Through the window API it removes the
fixture's npm cache to quarantine, refuses a purge without `delete` and an empty selection,
restores, refuses an unconfirmed Review item and an unticked permanent removal, deletes a Safe
item for good, refuses a tool command bundled with another item, moves Safe and Review items to
the fake home's `.Trash`, removes `Fixture.app`, removes and restores a project's two
`node_modules` folders as one group, and deletes one ticked item in Quarantine through the page.

## End-to-end tests (Playwright, hidden window)

```sh
yarn e2e
```

| Spec | Covers |
|---|---|
| `safe-removal.spec.ts` | Move to Quarantine and Undo; Cancel removes nothing (US1) |
| `review-dialog.spec.ts` | Tick all warnings, type `delete`, move to quarantine (US3) |
| `review-trash.spec.ts` | Needs review to the Trash: the warning in both steps, the item in the fake Trash (US3) |
| `tool-command.spec.ts` | A tool command (a stand-in uv in the fake home) runs alone, after the "cannot be undone" tick |
| `app-removal.spec.ts` | Remove an app: both steps, the lowercase hint, data to quarantine, shared folders stay |
| `quarantine.spec.ts` | Restore one item, delete another for good; Escape deletes nothing (US4) |
| `history.spec.ts` | Confirmation, move and restore listed newest first (US8) |
| `settings.spec.ts` | Retention saved, used by the removal dialog, kept after a restart (FR-017) |
| `guard.spec.ts` | The e2e mode quits at once without a fake home |

## Before a commit

`yarn check` (lint includes the file-changing ban of FR-001).
