// The text of `mac-cleaner --help`, also printed after every usage error. The numbers come from
// the constants the commands use, so the help cannot drift from what they do.
import { PLAN_LIFETIME_MS } from './plan.ts';
import { RETENTION_DAYS } from './removal-port.ts';
import { DEFAULT_THRESHOLDS, THRESHOLD_FLAGS } from './thresholds.ts';

const project = THRESHOLD_FLAGS['--stale-project-days'];
const worktree = THRESHOLD_FLAGS['--stale-worktree-days'];

export const USAGE = `Usage: mac-cleaner <command>

  scan [--json]                  Full report, read only (--json includes absolute paths)
  scan --summary [--json]        Short summary: totals and the Safe items, paths with ~
  plan --safe [--permanent] [--exclude <id>]... [--json]
                                 Removal plan for the ready Safe items, with a confirmation code
                                 (--permanent: delete for good instead of quarantine)
  remove --plan <code> [--json]  Removes exactly the planned items (quarantine: ${String(RETENTION_DAYS)} days),
                                 checking them with the plan's thresholds
  quarantine list [--json]       What is in quarantine, per run
  quarantine purge --expired [--json]
                                 Deletes for good the Safe items whose retention is over
  restore <run-id> [<item>...] [--json]
                                 Puts a run, some of its items or a group back where it was
  exclusions list [--json]       What you chose never to be suggested (set in the app's Settings)
  stats [--json]                 How much space Mac Cleaner has freed, held in quarantine and
                                 moved to the Trash, read from this Mac's own records

scan and plan also take --stale-project-days <${String(project.min)}-${String(project.max)}> (default ${String(DEFAULT_THRESHOLDS.staleProjectDays)}) and
--stale-worktree-days <${String(worktree.min)}-${String(worktree.max)}> (default ${String(DEFAULT_THRESHOLDS.staleWorktreeDays)}): when a project, or one in a git worktree, counts
as inactive for the project rules (node_modules, .venv, build output; nvm's .nvmrc check uses
the project threshold only).

Exit codes: 0 done, 1 rules failed (the output is still valid), 2 wrong usage, 3 refused,
4 run as root, 5 Mac Cleaner itself failed. Every command takes --json. Details: docs/cli.md.

Scanning and planning only read. \`remove\` changes files only with a plan code that is less
than ${String(PLAN_LIFETIME_MS / 60_000)} minutes old; \`restore\` and \`quarantine purge\` change files too. Needs review items are
never removed from the command line.`;
