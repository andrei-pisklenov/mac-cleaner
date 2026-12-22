# Tasks: Large folders

**Input**: Design documents from `specs/20261204-165329-large-folders/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md

**Note**: the feature was built before Spec Kit (2026-12-04) and that work is not listed here. This
file lists only what is still open or unverified.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to

## Phase 1: Unverified behaviour

**Purpose**: confirm on a real Mac what the tests cannot show.

- [ ] T001 [US1] On a Mac with iCloud Desktop & Documents turned on, check whether measuring Home
  makes macOS fetch the list of names of an evicted folder (no file contents are read; the source
  says "Not verified yet"), and record the result in `specs/20261204-165329-large-folders/research.md`
  section 5 (the walk that reads the folder is in `packages/core/src/measure/tree.ts`)

## Dependencies

- T001 needs a Mac with iCloud Desktop & Documents; it only measures (read only) and changes no file
  in that home folder.
