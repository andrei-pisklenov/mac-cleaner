# Specification Quality Checklist: Home, one map of the disk

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-12-28
**Feature**: [spec.md](../spec.md)

## Content Quality

- [x] No implementation details (languages, frameworks, APIs)
- [x] Focused on user value and business needs
- [x] Written for non-technical stakeholders
- [x] All mandatory sections completed

## Requirement Completeness

- [x] No [NEEDS CLARIFICATION] markers remain
- [x] Requirements are testable and unambiguous
- [x] Success criteria are measurable
- [x] Success criteria are technology-agnostic (no implementation details)
- [x] All acceptance scenarios are defined
- [x] Edge cases are identified
- [x] Scope is clearly bounded
- [x] Dependencies and assumptions identified

## Feature Readiness

- [x] All functional requirements have clear acceptance criteria
- [x] User scenarios cover primary flows
- [x] Feature meets measurable outcomes defined in Success Criteria
- [x] No implementation details leak into specification

## Notes

- Checked against constitution 1.1.3: scanning only reads (I), nothing new becomes Safe (II),
  deny-listed folders are not entered; other system folders are sized only (III), Home removes nothing (IV),
  calculated and partial sizes are labelled (V), tests use fake homes (VI), the kept map stays on the
  Mac (VII).
- SC-007 needs a read-only measurement on a real Mac; it is not a unit test.
- Second pass (2026-12-28), after a review against the code: System data is measured where allowed;
  sidebar and cards agree; the worktree pointer file is a stated exception; waits have one limit per
  scan; Docker's disk is not in Unused apps.
