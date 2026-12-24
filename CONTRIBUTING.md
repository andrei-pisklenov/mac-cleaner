# Contributing to Mac Cleaner

Thank you for helping. Mac Cleaner removes files on other people's Macs, so every change is held
to one rule: when in doubt, report only.

## Before you start

- Read the [constitution](.specify/memory/constitution.md): the principles and the safety model
  every change must keep. [docs/architecture.md](docs/architecture.md) has the layout, the stack
  and the list of feature specs.
- For anything that moves or deletes files, read the
  [guarded removal spec and plan](specs/20261127-160314-guarded-removal/).
- For a larger change, open an issue first so we can agree on the approach.
- Security problems go through a private report, not an issue: see [SECURITY.md](SECURITY.md).

## Set up

macOS, Node.js 24 (`.nvmrc`) with Corepack:

```bash
corepack enable
yarn install
```

Every command is in the README's [Development](README.md#development) table. The two you need
most: `yarn check` (lint, which is also the formatter, typecheck, tests and build) before every
commit, and `yarn e2e` (Playwright clicks through the hidden window on fake homes; CI does not run
it) when you change the window.

## Spec Kit

Mac Cleaner is developed with [Spec Kit](https://github.com/github/spec-kit) 1.5.1 and its Claude
Code integration (skills in `.claude/skills/speckit-*`, scripts and templates in `.specify/`).
Every new feature or change of behaviour starts with `/speckit-specify` and a folder in
`specs/<timestamp>-<name>/`; the steps after it, and what needs no new spec, are in the
constitution's "Development Workflow". Other agents can use the same flow: `specify integration`
adds theirs. The CLI is run pinned, without installing it
(Python 3.11+ and [uv](https://docs.astral.sh/uv/)):

```bash
uvx --from git+https://github.com/github/spec-kit.git@v1.5.1 specify check
```

To upgrade, read the new release's notes, pick a tag at least 7 days old (as for npm packages),
refresh the generated skills, scripts and templates with it, and review the diff. The
constitution, the specs and any file changed by hand are kept (checked with 1.5.1):

```bash
uvx --from git+https://github.com/github/spec-kit.git@vX.Y.Z specify integration upgrade claude
```

Then check that `feature_numbering` in `.specify/init-options.json` is still `timestamp`, and
update the version here, in `CLAUDE.md` and in `docs/architecture.md`.

## Safety rules for contributors

The constitution has them all (principles III, IV and VI). Most important: never delete, move or
change files in your real home folder to test something, not even a rule; tests run on fake homes
(`packages/core/src/testing/`). Never disable the ESLint rules that keep file removal in
`packages/core/src/removal/`, and never commit output of `yarn scan --json`.

## Adding or changing a cleanup rule

Follow [docs/adding-rules.md](docs/adding-rules.md); principle II of the constitution says what a
Safe rule needs. A custom rule you wrote for your own Mac with the `add-cleanup-rules` skill can
become a project rule: "From custom to global" in the same page. When a rule's behaviour changes,
bump its `version` and `RULES_VERSION` in `packages/core/src/rules/index.ts`, then run
`yarn rules-doc` to update the generated `docs/rules.md`.

To propose a rule without writing it, open an issue with the rule-proposal template.

## Pull requests

- Keep each pull request to one topic, with tests for what changed. A new feature or change of
  behaviour comes with its spec folder (see "Spec Kit" above); a change to a built feature
  updates that feature's spec.
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/)
  (`feat(rules): …`, `fix(removal): …`, `docs: …`). Release Please builds
  `CHANGELOG.md` and the next version from them: `feat` and `fix` show up in the release notes.
- `yarn check` must pass on a Mac. CI runs on Linux and leaves out the tests that need macOS
  (removal, quarantine and others, listed in `vitest.config.ts`), so a green CI alone does not cover
  them; maintainers run "CI on macOS" by hand for those, the packaged app and its smoke test. For
  changes to the window, run `yarn e2e` too and add or update a test in `apps/desktop/e2e/`.
- Update the docs (the spec, README, docs/, CLAUDE.md, the skills in `.claude/skills/`) when
  behaviour changes.

By contributing you agree that your contribution is licensed under the [MIT license](LICENSE).
