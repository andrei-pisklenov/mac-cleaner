## What and why

<!-- One topic per pull request. Link the issue if there is one. -->

## Checklist

- [ ] A new feature or change of behaviour has its spec in `specs/` (Spec Kit); a change to a built feature updates its spec
- [ ] `yarn check` passes (and `yarn smoke` for changes to the app or removal)
- [ ] Tests for what changed, on fake homes only; nothing was tested on a real home folder
- [ ] New or changed rules: a source, a section in `docs/rules-evidence.md`, fixture tests with negative cases, the rule's `version` and `RULES_VERSION` bumped
- [ ] Docs updated where behaviour changed (README, `docs/`, `CLAUDE.md`, `.claude/skills/`)
- [ ] No absolute paths, user names or `scan --json` output committed
