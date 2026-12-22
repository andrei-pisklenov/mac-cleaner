# Implementation Plan: Restore stays out of protected places, and a delete that deleted nothing keeps the item

**Branch**: `claude/checked-moves` | **Date**: 2026-12-21 | **Spec**: [spec.md](./spec.md)

## Summary

F4: a new `removal/protected-places.ts` holds the list of protected places (two kinds) and the
table of restore shapes (research R1, R2). `restore.ts` checks every item's original place
against them before it moves anything (FR-002, FR-003), and refuses when a missing folder on the
way lies inside or is a protected place (FR-004); the checked move's `create` count never reaches
one. F6: the delete walk counts what it deleted and reports it (`deleted`), `parseReply` requires
it, `openDeleter` marks an outcome as "nothing deleted" for a zero count and for a process that
could not start, `purgeEntry` throws a `NothingDeleted` error for it, and `purge.ts` keeps such an
item in state moved with "Not deleted for good: <reason>; it is still in Quarantine" (FR-006);
`quarantineEntries` reports it as moved in a permanent removal (FR-008). Docs and the amended
specs follow.

## Technical Context

**Language/Version**: TypeScript 6.0 (`strict`, ESM) on Node 24 (Electron 45)

**Primary Dependencies**: none new

**Storage**: manifest unchanged in format; an item whose delete deleted nothing keeps state
`moved` with a `reason` (data-model.md)

**Testing**: Vitest on fake homes: `protected-places.test.ts` (the table against the registry),
`restore.test.ts` (forged runs, legitimate restores), `delete-walk.test.ts` (the count),
`purge.test.ts`, `quarantine.test.ts`; the reviewer's `forged-restore.mjs` and a copy that picks
the best rule; `yarn smoke`, `yarn e2e`, `smoke:packaged`

**Target Platform**: macOS

**Project Type**: desktop app with shared core and CLI

**Performance Goals**: restore's extra checks are string comparisons

**Constraints**: restore never creates folders in protected places; nothing in the record widens
what restore does

**Scale/Scope**: `protected-places.ts` (new), `restore.ts`, `delete-walk.ts`, `delete-protocol.ts`,
`moves.ts` (`purgeEntry`), `purge.ts`, `quarantine.ts`, tests, SECURITY.md, `docs/cli.md`, the
CLI's quarantine list text, specs

## Constitution Check

| Principle | Check | Result |
|---|---|---|
| I | No scan changes | Pass |
| II | No rule changes; the table reads rule IDs only | Pass |
| III | Restore stops writing into protected places | Pass |
| IV | All changes in the removal module; nothing restored without the existing checks; every refusal logged as a skip | Pass |
| V | Each refusal and each kept item has its reason; "partly deleted" only when true or unknown | Pass |
| VI | Fake homes only | Pass |
| VII | No new dependency, no native code | Pass |

Post-design: unchanged, Pass.

## Project Structure

```text
specs/20261221-125240-restore-protected-places/
├── plan.md, research.md, data-model.md, quickstart.md, tasks.md, checklists/requirements.md
packages/core/src/removal/
├── protected-places.ts (+ .test.ts)   # new
├── restore.ts, restore.test.ts
├── delete-walk.ts, delete-walk.test.ts, delete-protocol.ts
├── moves.ts (purgeEntry), purge.ts, purge.test.ts, quarantine.ts, quarantine.test.ts
apps/cli/src/commands/quarantine.ts    # only if its texts name the kept state
SECURITY.md, docs/cli.md, specs (pointers)
```

**Structure Decision**: removal module only, plus docs.

## Complexity Tracking

None.

## Amendment 2026-12-21: asking first, refusals kept, one list

**Summary**: core gains `restorePreview(home, runId, { items })` (read only) and a `confirmed`
option on `restoreItems`; both use one predicate, "passes every restore check and lies in a
protected place" (`needsAsking`). Restore skips a protected item that is not confirmed (FR-011),
so the command line, which never confirms, skips them with the reason. The app's main process
gets `removal:restorePreview` and passes confirmation numbers, checked like item numbers, to core
(FR-013). The renderer's three restore paths share one hook and one confirmation dialog
(`ProtectedRestoreDialog`) in the calm dialogs' style (FR-012). Purge refusals before the walk
throw `NothingDeleted` (FR-015). The places list moves to `packages/core/src/privacy-places.ts`
with a `warning` mark on the three warning places; `privacyProtectedPlace` reads only the marked
ones with their own rules, `removal/protected-places.ts` reads all (FR-016).

**Touch points**: `packages/core/src/privacy-places.ts` (+ test), `removal/protected-places.ts`,
`removal/restore.ts` (+ test), `removal/moves.ts` (`purgeEntry` refusals), `removal/purge.test.ts`,
`removal/index.ts` (export), `apps/desktop/src/main/removalService.ts` (+ test),
`apps/desktop/src/main/ipc/removal.ts`, `apps/desktop/src/shared/api.ts`,
`apps/desktop/src/preload/index.ts`, `apps/desktop/src/renderer/src/dialogs/ProtectedRestoreDialog.tsx`
(new), `QuarantinePage.tsx`, `RemovalDialog.tsx`, `RemoveAppDialog.tsx`, an e2e test, `docs/cli.md`,
the `clean-my-mac` skill, SECURITY.md.

**Constitution Check (amendment)**: IV: the window still sends only run IDs and item numbers; core
decides what needs asking; every refusal is a skip line. V: each item shows its exact path and the
reason when skipped. VII: the new IPC handler checks the sender like the others and validates
numbers. Pass.

## Amendment 2026-12-21: re-review 2 (a move back that cannot be blocked)

A blocked move back after landing (FR-017) retries to a fresh `.MacCleaner-held-<16 hex>` name in
the run's `items` folder, with a fresh staging name. That needs one record field, `storedName`
(data-model.md), and `itemStoredPath` in `journal.ts`. That file belongs to the journal's owner, so
the change is limited to the field, its check in `isManifestItem`, and the path helper. Restore,
purge, the record's moved check and `stagingLeftover` (which also finds staging names with a fresh
suffix) read the stored path through it. A move back that stops halfway keeps the record `moved`
and reports the move's own reason. This is still in the removal module only (Constitution IV: Pass).

Re-review 3: when the record could not be written after a move to a held name, `adoptStored`
(moves.ts) finds the recorded object at `<n>` or a held-form name by device and inode, and records
that name. It runs in restore's checks before the move, in the purge before anything is counted
as gone, and in the repair of partly purged items. Re-review 4: it checks the recorded entry first
and reads the `items` folder only when that fails, once per call (`heldListing`, an index by device
and inode), and not at all when the folder is a link; 8000 items take under a second either way.
