# Implementation Plan: Numbers and dates follow the Mac's region

**Branch**: `claude/cleanup-ui` | **Date**: 2026-12-20 | **Spec**: [spec.md](./spec.md)

## Summary

One helper, core's `format.ts`, holds the display locale of each process and writes every number
(`formatNumber`, `plural`, and `formatBytes` through it) and every date (`dateFormat`). The main
process builds the locale once at start: English with the Mac's region from
`app.getLocaleCountryCode()` (`en-DE`), or plain `en` when ICU has no English for that region or
the region cannot be read. It sets it in core, so the scanner's facts and warnings use it, and
hands it to the window as a command-line argument of the renderer (`additionalArguments`), which
the preload exposes as `macCleaner.locale`; the renderer sets it in its own copy of core before it
renders. Every count the window writes goes through `formatNumber`. The command line keeps the
process default (the terminal's LANG/LC_ALL) and sets `en-US` for `--json`. Test runs read the
region from `MAC_CLEANER_REGION` (two capital letters, honoured only in a smoke or e2e run); the e2e
harness sets `US`, and one e2e test starts the app with `DE`.

## Technical Context

**Language/Version**: TypeScript (strict, ESM) on Node 24

**Primary Dependencies**: Electron (`app.getLocaleCountryCode`, `webPreferences.additionalArguments`),
`Intl` (`NumberFormat`, `DateTimeFormat`); no new dependency

**Storage**: none

**Testing**: Vitest: core `format.test.ts` (locales, rounding, dates), main `locale.test.ts`
(region to locale, fallback, test override), CLI test (`--json` en-US); `vitest.config.ts` pins
`LC_ALL=en_US.UTF-8` for the test processes. Playwright e2e: the harness pins `MAC_CLEANER_REGION=US`;
a new test starts the app with `DE` and checks a decimal and a date in the window.

**Target Platform**: macOS (the desktop app) and the command line

**Project Type**: desktop app + CLI sharing `packages/core`

**Performance Goals**: formatters are cached per locale and options (no new work per row)

**Constraints**: the window is sandboxed with context isolation (constitution VII): the locale
reaches it only through the preload, as a validated string; the region is read once at start;
JSON output unchanged (en-US)

**Scale/Scope**: core `format.ts` (+ `measure/size.ts`), three rule files' one-line count calls,
main `locale.ts`, `index.ts`, `window.ts`, preload, shared `api.ts`, renderer `main.tsx`,
`model/format.ts`, `disk.ts`, `StatsBand.tsx` and the files with counts, CLI `cli.ts` and its
count lines, e2e `app.ts` and one new spec, docs/cli.md

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | How the design meets it | Result |
|---|---|---|
| I. Scanning only reads | Only how text is written changes. | PASS |
| II. Safe is an allowlist | Rules match and offer the same items; fact wording is unchanged in en-US, so no rule version bump (docs/adding-rules.md). | PASS |
| III. Protected data never offered | No change. | PASS |
| IV. Removal guarded | No change to removal; the CLI's plan and remove flow is unchanged. | PASS |
| V. Explain every item | Numbers read as the rest of the Mac writes them: fewer misread sizes. | PASS |
| VI. Real home never a test subject | Tests run on fake homes; the region override is read only in test runs; no Electron probe uses the real profile. | PASS |
| VII. Open, local | The locale goes main → preload → page as a checked string; no new IPC channel; the page still has no Node. | PASS |

Re-checked after design: no change.

## Project Structure

### Documentation (this feature)

```text
specs/20261220-214112-mac-region-formats/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── formats.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/core/src/format.ts              # setDisplayLocale, formatNumber, plural, dateFormat
packages/core/src/measure/size.ts        # formatBytes writes its digits through formatNumber
packages/core/src/rules/{helpers,shared/cache-folder,review/huggingface-cache}.ts  # counts
apps/desktop/src/main/locale.ts          # displayLocale(region), testRegion(env, test)
apps/desktop/src/main/index.ts           # builds the locale, sets it in core, gives it to the window
apps/desktop/src/main/window.ts          # additionalArguments: --mac-cleaner-locale=<tag>
apps/desktop/src/preload/index.ts        # exposes macCleaner.locale (checked)
apps/desktop/src/shared/api.ts           # MacCleanerApi.locale
apps/desktop/src/renderer/src/main.tsx   # setDisplayLocale before the first render
apps/desktop/src/renderer/src/**         # dates through dateFormat, counts through formatNumber
apps/cli/src/cli.ts and commands/*       # en-US for --json; counts through formatNumber
apps/desktop/e2e/app.ts, region.spec.ts  # region pinned to US; one test in DE
```

**Structure Decision**: the format helper stays in core (shared by CLI, main and renderer); main
owns reading the Mac's region; the renderer only receives it. Findings report FR-016 and command
line FR-025 point to this spec.

## Complexity Tracking

No violations.
