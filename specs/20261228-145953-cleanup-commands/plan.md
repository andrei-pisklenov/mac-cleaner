# Implementation Plan: Cleanup commands for Docker and Ollama

**Branch**: none (Git branches stay as they are) | **Date**: 2026-12-28 | **Spec**: [spec.md](./spec.md)

## Summary

A rule can declare **cleanup options**: commands the user runs in Terminal, each with what it deletes,
what stays, whether the tool asks first and whether the data can be had again. A finding carries the
options that apply to it. The Docker options are fixed texts in one shared file, used by the disk item
(all of them) and by the containers, images and volumes items (their own group). The Ollama rule reads
its model index files and makes one ready command per model, with the space it frees. The window, the
command line and `docs/rules.md` show the same options. Nothing runs them, and removal does not change.

## Technical Context

**Language/Version**: TypeScript (strict, ESM) on Node 24

**Primary Dependencies**: none new

**Storage**: none

**Testing**: Vitest (options, rules, scanner, view mapping, copy, command line, rules document);
Playwright e2e on fake homes

**Target Platform**: macOS (desktop app and command line)

**Project Type**: desktop app with a core library and a CLI

**Performance Goals**: no new tool call in a scan; reading Ollama's index files and the metadata of the
files they name (hundreds per model) stays under a second for ten models

**Constraints**: no change in `packages/core/src/removal/`; no command of this feature is ever passed to
the program runner; no new IPC channel; a scan starts neither Docker nor Ollama

**Scale/Scope**: five rules, two new core files, one new optional field on rules, candidates and
findings, one changed IPC argument, their views and docs

## Constitution Check

*GATE: passed before Phase 0; checked again after Phase 1.*

| Principle | How the design meets it | Result |
|---|---|---|
| I. Scanning only reads | Reuses the Docker answers of today; reads Ollama's index files. `ollama` is never called, because its commands open the app ([research 4](./research.md)). | PASS |
| II. Safe is an allowlist | All five rules stay in Needs review. Evidence sections 25, 26 and 40, rule versions and `RULES_VERSION` are updated; negative tests for links, bad names and unreadable files. Custom rules cannot declare options. | PASS |
| III. Protected data never offered | Nothing new is offered for removal. The volumes texts warn that they can hold the only copy of data. The walker still opens no file; one rule reads the index files of the store it already names, as other rules read their tool's settings. | PASS |
| IV. Removal guarded and reversible | No removal path, checkbox or button is added; the removal module is untouched. The app only shows and copies text. | PASS |
| V. Explain every item | Every deleting command must fill in the four explanations, or it does not compile. Unknown sizes say unknown. | PASS |
| VI. Real home never a test subject | Fake homes and a fake probe only. The commands are never run, in tests or by hand on the developer's Mac. | PASS |
| VII. Open, local | The window sends IDs only; the main process looks the command up in its latest scan. | PASS |

Post-design re-check: PASS. No amendment is needed.

## Project Structure

### Documentation (this feature)

```text
specs/20261228-145953-cleanup-commands/
├── spec.md, plan.md, research.md, data-model.md, quickstart.md
├── contracts/window-api.md, contracts/command-line.md
├── checklists/requirements.md
└── tasks.md             # by /speckit-tasks, not yet written
```

### Source Code (repository root)

```text
packages/core/src/
├── rules/types.ts                         # CleanupOption; `cleanup` on Rule and Candidate
├── rules/shared/docker-cleanup.ts (+ test)   # new: the Docker options and their texts
├── rules/shared/docker-df.ts              # which engine the context names, also while it is closed
├── rules/shared/docker-report.ts          # the group's options instead of one command
├── rules/shared/ollama-store.ts (+ test)  # new: models, names and sizes from the index files
├── rules/review/docker-{disk,stopped-containers,unused-images,unused-volumes}.ts
├── rules/review/ollama-models.ts
├── rules/custom-rules.ts                  # refuses `cleanup` in a custom rule
├── rules/doc.ts                           # lists every option
└── scanner.ts                             # carries the options to the finding, checks them
apps/cli/src/commands/scan.ts              # prints them
apps/desktop/src/
├── shared/api.ts, shared/api/scan.ts      # CleanupOptionView; copyCommand names the option
├── preload/index.ts, main/ipc/scan.ts, main/scanService.ts
└── renderer/src/ components/CleanupOptions.tsx (new), pages/{FindingInspector,FindingList}.tsx,
    model/findings.ts, App.tsx
apps/desktop/e2e/cleanup-commands.spec.ts  # new; docker-space.spec.ts adjusted
docs/                                      # evidence 25, 26, 40; rules.md (generated); adding-rules.md;
                                           # cli.md; architecture.md
.claude/skills/clean-my-mac/SKILL.md       # an agent shows these commands, never runs them
```

**Structure Decision**: the existing workspaces; new code is in `packages/core/src/rules/shared/` and
one window component.

## Order of work

1. The option type, the scanner's check and the rules document (nothing visible yet).
2. Docker: the texts, the engine check while Docker is closed, the four rules (User Stories 1 and 2).
3. Ollama: the store reader and the rule (User Story 3).
4. The window: options, copying, row texts, e2e.
5. The command line (User Story 4), then the docs, skill and amended specs.

Steps 2 and 3 do not depend on each other. The planned Home tab may touch `FindingView`, `App.tsx` and
`docs/architecture.md` too; whichever lands second merges those.

## Risks

- **A wrong text can cost data.** The Docker texts are fixed and tested word for word for the volumes
  warnings; each command is checked against the tool's documentation in the evidence sections.
- **Ollama changes its store format.** Anything the reader does not understand gives "size unknown" or
  no command, never a guess.
- **The user's Terminal points elsewhere.** `DOCKER_HOST` or `OLLAMA_HOST` set only in a shell is not
  visible to the app. The texts say the command acts on what Terminal uses.

## Complexity Tracking

None.
