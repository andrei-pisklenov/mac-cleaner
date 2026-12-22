# Specification Quality Checklist: Exclusions ("Never suggest this")

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-12-16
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

- Written after the feature was built (2026-12-16); the code decided every requirement, so no
  clarification was needed.
- Command names (`scan`, `plan --safe`, `remove --plan`, `exclusions list`) and button labels are
  named because they are what the user types and clicks; no file, function or library of the app
  is named. "The app's own data folder" is the user-visible place, not a file format.
- The limits in FR-011 (2,000 entries, 1,000 characters) are product limits a tester can check;
  they are kept although they read close to implementation.
- The edge case for an unreadable settings file records an asymmetry the code has (the command line
  refuses, the app silently starts without exclusions); it is stated as built, not as intended.
- SC-003 is checked by hand or by the end-to-end test; the others by unit, CLI and smoke tests
  (see [quickstart.md](../quickstart.md)).
