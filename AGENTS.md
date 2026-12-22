# Agents in this repository

Mac Cleaner finds files a Mac no longer needs and removes only what the user chooses. The project
guide for every agent is [CLAUDE.md](CLAUDE.md): layout, commands, safety and the development
workflow. Read it first.

- A user asks to clean their Mac, free up space or what can be deleted safely: follow
  [`.claude/skills/clean-my-mac/SKILL.md`](.claude/skills/clean-my-mac/SKILL.md) with the CLI in
  [docs/cli.md](docs/cli.md).
- A user asks what else takes space, or for a rule for their Mac: follow
  [`.claude/skills/add-cleanup-rules/SKILL.md`](.claude/skills/add-cleanup-rules/SKILL.md).

Never break these:

- Never run `remove` or `quarantine purge` without the user's yes, in this conversation, to that
  exact plan or purge. Never remove Needs review items from the CLI or work around it.
- While developing, never delete, move or change anything in a real home folder; tests use fake
  homes only.
- Never run Mac Cleaner as root or with `sudo`.
