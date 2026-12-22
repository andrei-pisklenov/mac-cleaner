---

description: "Task list for numbers and dates following the Mac's region"
---

# Tasks: Numbers and dates follow the Mac's region

**Input**: Design documents from `/specs/20261220-214112-mac-region-formats/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/formats.md

**Tests**: the spec asks for tests in a fixed region and one test in another region (FR-008); the
constitution asks for an e2e test for window changes. Included.

**Organization**: grouped by user story. All paths are from the repository root. Tasks marked [X]
at creation were already done on this branch and are listed
so the record is whole.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1, US2)

---

## Phase 1: Setup

No setup: no new dependency or configuration.

---

## Phase 2: Foundational

- [X] T001 Create packages/core/src/format.ts with the process's locale (`setNumberLocale`), `formatNumber` (cached `Intl.NumberFormat` per digits) and `plural`; export it from packages/core/src/index.ts and as `@mac-cleaner/core/format` in packages/core/package.json
- [X] T002 [P] Write formatBytes' digits through `formatNumber` in packages/core/src/measure/size.ts, keeping its rounding (contracts/formats.md, sizes)
- [X] T003 [P] Route the rules' counts through format.ts: `plural` in packages/core/src/rules/helpers.ts, `formatNumber` in packages/core/src/rules/shared/cache-folder.ts and packages/core/src/rules/review/huggingface-cache.ts (no rule version bump: en-US text unchanged)
- [X] T004 Pin the test processes to en-US in vitest.config.ts (`LC_ALL=en_US.UTF-8` before they start) and add packages/core/src/format.test.ts (de-DE counts, sizes, decimals, rounding) (FR-008)
- [X] T005 Rename `setNumberLocale` to `setDisplayLocale` and add a cached `dateFormat(options)` in packages/core/src/format.ts (cache cleared when the locale changes); update its callers and format.test.ts with a date in en-DE and en-US (data-model.md, one value per process)

**Checkpoint**: one helper writes every number and date in the process's display locale.

---

## Phase 3: User Story 1 - The window writes numbers and dates the way the Mac does (Priority: P1) 🎯 MVP

**Goal**: the window and the scanner's text use `en-<region>` (FR-001 to FR-005).

**Independent Test**: start the app with region DE: the scan's duration shows a decimal comma and a
date reads day before month; with region US as before.

- [X] T006 [US1] Create apps/desktop/src/main/locale.ts: `displayLocale(region)` (`en-<region>` when `Intl` keeps the region, otherwise `en`; the region must be two capital letters) and `testRegion(env, test)` (`MAC_CLEANER_REGION`, two capital letters, only in a test run), with apps/desktop/src/main/locale.test.ts (DE, US, RU and BR fallbacks, empty, bad input, override ignored outside tests) (data-model.md; research.md sections 1, 2, 5)
- [X] T007 [US1] In apps/desktop/src/main/index.ts build the locale once from `testRegion(process.env, switches.test) ?? app.getLocaleCountryCode()`, call `setDisplayLocale` with it on ready (replacing `app.getLocale()`), and pass it to `createWindow` (research.md section 4; FR-004)
- [X] T008 [US1] In apps/desktop/src/main/window.ts add `additionalArguments: ['--mac-cleaner-locale=<tag>']` to the window's webPreferences (research.md section 3)
- [X] T009 [US1] Expose `locale` in apps/desktop/src/preload/index.ts (read from `process.argv`, kept only when it matches the pattern in data-model.md, otherwise `undefined`) and add it to `MacCleanerApi` in apps/desktop/src/shared/api.ts
- [X] T010 [US1] Call `setDisplayLocale(window.macCleaner.locale)` before the first render in apps/desktop/src/renderer/src/main.tsx
- [X] T011 [US1] Write every date through core's `dateFormat` in apps/desktop/src/renderer/src/model/format.ts, apps/desktop/src/renderer/src/model/disk.ts (snapshot day) and apps/desktop/src/renderer/src/components/StatsBand.tsx (month labels), so no formatter is built before the locale is set (FR-002)
- [X] T012 [P] [US1] Route the renderer's numbers through `formatNumber`/`plural`: model/format.ts re-exports core's helpers; disk.ts, the sidebar percentage and the Overview's seconds (FR-001)
- [X] T013 [P] [US1] Route the remaining renderer counts through `formatNumber` in ListFilterBar.tsx, ProgressBar.tsx, Sidebar.tsx, model/progress.ts, model/acknowledge.ts, model/sections.ts, model/disk.ts, RemovalDialog.tsx, RemoveAppDialog.tsx, WarningGroups.tsx, AppsList.tsx and SettingsPage.tsx under apps/desktop/src/renderer/src/ (FR-005)
- [X] T014 [US1] e2e: in apps/desktop/e2e/app.ts replace the `--lang=en-US` switch with `MAC_CLEANER_REGION: 'US'` in the test environment, let `withApp` take extra environment; add apps/desktop/e2e/region.spec.ts that starts the app with `MAC_CLEANER_REGION: 'DE'`, scans, and checks the Overview's line: duration `/\d+,\d s/` and a 24-hour time without AM/PM; in US `/\d+\.\d s/` and a time with AM or PM (FR-002, FR-008; contracts/formats.md)

**Checkpoint**: User Story 1 works on its own.

---

## Phase 4: User Story 2 - The command line follows the terminal, its JSON stays the same (Priority: P2)

**Goal**: CLI text in the terminal's locale, `--json` in en-US (FR-006, FR-007).

**Independent Test**: a test sets another locale, runs a command with `--json`, and finds en-US
formats; without `--json` the process default applies.

- [X] T015 [US2] In apps/cli/src/cli.ts set `en-US` for `--json` and the process default otherwise, with a test in apps/cli/src/cli.test.ts; scan's seconds through `formatNumber` in apps/cli/src/commands/scan.ts (FR-006, FR-007)
- [X] T016 [P] [US2] Route the CLI's counts through `formatNumber` in apps/cli/src/summary.ts, excluded-scan.ts and commands/{scan,remove,quarantine,stats,plan,exclusions}.ts (FR-006)
- [X] T017 [P] [US2] Say both rules in docs/cli.md (text output in the terminal's locale; JSON text fields in en-US) (contracts/formats.md)

**Checkpoint**: both stories work.

---

## Phase 5: Polish & Cross-Cutting Concerns

- [X] T018 Add the pointer lines: findings report FR-016 in specs/20261127-141652-findings-report/spec.md, command line FR-025 in specs/20261127-160114-command-line/spec.md
- [X] T019 [P] Update comments that still describe the old behaviour (the locale comment in packages/core/src/format.ts and apps/desktop/src/renderer/src/model/format.ts) and list the spec in docs/architecture.md
- [X] T020 Run `yarn check`, `yarn smoke` and `yarn e2e`, and once `yarn test` and `yarn e2e` with `LC_ALL=de_DE.UTF-8 LANG=de_DE.UTF-8` (quickstart.md steps 1 to 4)

---

## Dependencies & Execution Order

- T005 before T006 to T011 (they call `setDisplayLocale` and `dateFormat`).
- T006 before T007; T007 before T008 (window gets the tag); T008, T009, T010 in that order; T011
  after T005; T014 after T007 to T011.
- User Story 2 depends only on Phase 2.
- T019 any time; T020 last.

## Parallel Example

```text
After T005: T006 (main/locale.ts) and T011 (renderer dates) together.
```

## Implementation Strategy

MVP is User Story 1 (T005 to T014): it is what the owner asked for. User Story 2 is already done.

---

## Phase 6: Convergence

- [X] T021 Write the run's counts and the " · N selected" count through `formatNumber` in apps/desktop/src/renderer/src/pages/QuarantinePage.tsx (lines with `String(n)` and `String(rowCount(ticked))`) per FR-005 (partial)
- [X] T022 Write `ageDays` through `formatNumber` in "Nothing changed for N days" in packages/core/src/rules/shared/projects/candidate.ts per FR-004 (partial)
- [X] T023 Record in spec.md Edge Cases that dates the scan writes into item titles and facts stay ISO 8601 (YYYY-MM-DD) in the window, the command line and its JSON, so FR-007 holds per FR-002 (partial)

---

## Phase 7: Convergence

- [X] T024 Write the counts the rules put into scan text through `formatNumber` ("and N more" in packages/core/src/rules/helpers.ts `shortList`; the unreadable count in rules/safe/playwright-old-browsers.ts; the in-use, without-lockfile, not-ignored and unsure counts and the day thresholds in rules/review/stale-node-modules.ts, rules/review/project-artifacts.ts and rules/shared/projects/candidate.ts; JetBrains' minimum days in rules/safe/jetbrains-old-caches.ts) per FR-004, FR-005 (partial)

---

## Phase 8: Convergence

- [X] T025 Write the ages, counts and day thresholds in scan text through `formatNumber` in packages/core/src/rules/review/old-logs.ts, app-leftovers.ts, installers-in-downloads.ts, unnamed-caches.ts and pipx-run-cache.ts, with a de-DE assertion in a rule test (no rule version bump: only number formats change, not what the rules match or do) per FR-004, FR-005 (partial)
- [X] T026 Write the counts through `formatNumber` in packages/core/src/rules/review/xcode-unavailable-simulators.ts ("and N more", unmeasured), packages/core/src/rules/system/orphan-launch-jobs.ts (unreadable, not judged), the title of packages/core/src/rules/system/time-machine-snapshots.ts and "N other JetBrains builds" in packages/core/src/apps/inventory.ts per FR-004, FR-005 (partial)
- [X] T027 Write the CLI's remaining text numbers through `formatNumber`: "in a plan now: N items" and "not opened for N+ days" in apps/cli/src/summary.ts, "used N days ago" and "Not opened for N+ days" in apps/cli/src/commands/scan.ts, the retention days in apps/cli/src/commands/remove.ts and apps/cli/src/commands/plan.ts (never at module level, which runs before the locale is set) per FR-006 (partial)
- [X] T028 Write the window's remaining numbers through `formatNumber`: "Checked, nothing found (N)" and "not opened for N+ days" in apps/desktop/src/renderer/src/pages/Overview.tsx, the three "N days" values in apps/desktop/src/renderer/src/pages/SettingsPage.tsx per FR-001, FR-005 (partial)
- [X] T029 Write Docker's numbers in the display locale: "The tool reports <formatBytes(reclaimed)> freed" in packages/core/src/removal/commands.ts, and the counts (`formatNumber`) and sizes (`formatBytes(parseDockerSize(...))`) in the facts of packages/core/src/rules/shared/docker-report.ts and packages/core/src/rules/safe/docker-build-cache.ts, keeping the tool's raw text when it does not parse per FR-004, SC-002 (partial)
