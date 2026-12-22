# Quickstart: validating custom rules

All on fake homes; nothing touches the real home folder.

1. `yarn check`: the loader tests refuse a Safe custom rule, a `command` action, an ID outside
   `custom/`, a repeated ID and evidence outside `docs/custom-rules-evidence.md`; the scanner test
   drops a custom finding that overlaps a global one and notes it; the doc test compares
   `docs/rules.md` and `docs/custom-rules.md`; the CLI tests show the custom count in the summary
   and no custom item in a plan.
2. `yarn smoke`: the fixture home has `~/.mac-cleaner-custom-fixture`; the smoke run reports the
   fixture custom finding with `origin: 'custom'` in Needs review.
3. `yarn e2e`: `custom-rules.spec.ts` opens Needs review, sees the fixture item with a Custom chip,
   opens it and reads "Written on this Mac; not reviewed by the Mac Cleaner project".
4. With an empty `CUSTOM_RULES`: `yarn rules-doc` leaves `docs/rules.md` unchanged and writes the
   empty `docs/custom-rules.md`; `yarn scan --summary --json` has no `customRules` field.
5. Pull simulation: on a scratch branch, add a custom rule (code, test, evidence section,
   `yarn rules-doc`), commit; merge a branch that adds a global rule and edits `rules/index.ts`,
   `docs/rules-evidence.md` and `docs/rules.md`: no conflict, `yarn check` passes.
6. Skill: follow `.claude/skills/add-cleanup-rules/SKILL.md` steps 1–3 against a fake home (or
   read-only on a real Mac): the report lists uncovered folders with size, owner, verdict, reason;
   `git status` shows nothing changed outside the scratch folder.
