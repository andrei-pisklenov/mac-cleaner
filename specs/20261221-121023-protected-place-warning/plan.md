# Implementation Plan: A warning when an item from a place macOS protects goes to quarantine

**Branch**: `claude/protected-warning` | **Date**: 2026-12-21 | **Spec**: [spec.md](./spec.md)

## Summary

A new pure helper in core, `privacyProtectedPlace(realPath, home)` in
`packages/core/src/privacy-places.ts`, returns the protected place (`~/Library/Containers`,
`~/Library/Group Containers` or `~/Library/Application Support/MobileSync`) a path lies in, or null;
case-insensitive like the deny-list, built on `isStrictlyInside`. The scanner sets
`privacyProtected: true` on a finding with a path in such a place (`measuredEntry`), and the app
inventory on such an app data folder (`AppPart`). The desktop main process passes both on
(`FindingView.privacyProtected`, `AppPartView.privacyProtected`) and computes the same mark for
each quarantine item from its recorded `originalPath` (`QuarantineItemView.privacyProtected`) in
`toRunView`, so older runs are marked too and nothing new is stored in the manifest. The renderer
shows one note, built by a small model function (`model/protectedNote.ts`), in the Needs review
confirmation (both steps) and the Safe confirmation when the mode is quarantine and a marked item
would move; one sentence more in Remove app's step 1 warning while a ticked data folder is marked;
and on the Quarantine page a line under a marked item still in quarantine and a short note on its
run's row. `scan --json` carries the new optional field without code changes. `SECURITY.md`,
`docs/cli.md` and the amended specs say it.

## Technical Context

**Language/Version**: TypeScript (strict, ESM) on Node 24

**Primary Dependencies**: Electron, React (renderer only); no new dependency

**Storage**: none (the mark is derived from paths, never stored)

**Testing**: Vitest: `privacy-places.test.ts` (each place, inside versus the folder itself,
sibling prefix `ContainersOld`, case variant, outside the home, MobileSync itself, unrelated
places such as `Library/HTTPStorages`); scanner test (a finding in `Library/Containers` is marked,
one in `Library/Caches` is not); inventory test (the sandbox container part is marked, the cache
part is not); `removalViews` test (a quarantine item from a container is marked); renderer model
test for the note text (one, several, more than three, none). Playwright e2e on a fake home with
two backups of one device: the note on both steps in quarantine mode, none in Trash mode; the
Quarantine page's run note and item line; Remove app with a sandbox container. Each check gets an
altered-copy proof (the check removed, the test fails).

**Target Platform**: macOS (desktop app and command line)

**Project Type**: desktop app (Electron + React) with a core library and a CLI

**Performance Goals**: none (a string comparison per finding)

**Constraints**: the mark never changes what is moved, checked or stored; it cannot make the app
offer more; no edit in `packages/core/src/removal/**` (agent A) or the journal, settings and plan
stores (agent B)

**Scale/Scope**: one new core file and test, two small core hunks (`scanner.ts`, `apps/inventory.ts`),
three main/shared hunks (`shared/api/scan.ts`, `shared/api/quarantine.ts`, `main/scanService.ts`,
`main/removalViews.ts`), one renderer model file, three renderer hunks (`RemovalDialog.tsx`,
`RemoveAppDialog.tsx`, `QuarantinePage.tsx`), one e2e spec, fixture helper, docs and spec pointers

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | How the design meets it | Result |
|---|---|---|
| I. Scanning only reads | The helper compares strings; no file is read or written for it. | PASS |
| II. Safe is an allowlist | No rule changes; nothing is offered that was not before; `RULES_VERSION` unchanged. | PASS |
| III. Protected data never offered | The deny-list is unchanged; the mark only adds a warning. | PASS |
| IV. Removal guarded and reversible | No change in removal or the guard; the mark adds no tick and changes no request; the quarantine stays the default way back. | PASS |
| V. Explain every item | The user learns what quarantine changes for these items before confirming and on the Quarantine page. | PASS |
| VI. Real home never a test subject | Unit tests use string paths and fake homes; e2e uses the fixture home. The research probe only listed folders (read only) and printed counts. | PASS |
| VII. Open, local | No IPC channel added; the views gain one boolean each, validated like the rest (main builds them). | PASS |

Post-design re-check: PASS (no new channel, no stored field, no removal change).

## Project Structure

### Documentation (this feature)

```text
specs/20261221-121023-protected-place-warning/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── protected-note.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/core/src/
├── privacy-places.ts          # new: privacyProtectedPlace(), the closed list with sources
├── privacy-places.test.ts     # new
├── scanner.ts                 # Finding.privacyProtected, set in measuredEntry
├── apps/inventory.ts          # AppPart.privacyProtected
└── index.ts                   # export the helper (main uses it in removalViews)

apps/desktop/src/
├── shared/api/scan.ts         # FindingView.privacyProtected, AppPartView.privacyProtected
├── shared/api/quarantine.ts   # QuarantineItemView.privacyProtected
├── main/scanService.ts        # pass the marks on
├── main/removalViews.ts       # mark quarantine items from originalPath
└── renderer/src/
    ├── model/protectedNote.ts # new: the note's text for marked titles
    ├── dialogs/RemovalDialog.tsx
    ├── dialogs/RemoveAppDialog.tsx
    ├── pages/QuarantinePage.tsx
    └── testing/fakeFinding.ts # the new field's default

apps/desktop/e2e/
├── fixtureHome.ts             # addIosBackups()
└── protected-place.spec.ts    # new
```

**Structure Decision**: the existing workspaces; one new core file as the brief asks, the rest
small hunks in existing files.

## Complexity Tracking

None.
