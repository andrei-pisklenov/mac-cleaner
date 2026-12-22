---

description: "Open items of exclusions, found while writing its specs after the fact"
---

# Tasks: Exclusions ("Never suggest this")

**Input**: Design documents from `/specs/20261204-164216-exclusions/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md

**Note**: the feature was built before Spec Kit; the built work is not listed here. This is the
only open item, found in the code on 2026-12-16 while writing [spec.md](./spec.md). It is not
fixed yet.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1 to US4 in [spec.md](./spec.md))

## Open items

- [ ] T001 [US1] A group exclusion is always called a project: the button says "Never suggest this
  project", Settings shows the kind "Project" and `exclusions list` "project", also for groups that
  are not projects (the old crash reports row, one System folder's log archives). Name the group by
  what it is (the group's noun or title) in `apps/desktop/src/renderer/src/pages/FindingInspector.tsx`
  (`NeverSuggest`), `apps/desktop/src/renderer/src/pages/SettingsPage.tsx` (`EXCLUSION_KIND`) and
  `apps/cli/src/commands/exclusions.ts` (`exclusionsCommand`), and update `docs/cli.md` and this spec
