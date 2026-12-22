---
name: add-cleanup-rules
description: Finds what still takes space on this Mac after a cleanup, explains for each folder whether it can go and why (or why not), and with the user's yes writes custom rules for this Mac (Needs review, marked Custom) so Mac Cleaner offers that data from now on. Read-only inventory, owners' documentation as proof, fixture tests; never deletes anything. Use when the user asks what else takes space, what else they can delete, why their disk is still full, to analyse their installed apps, to find data no rule covers, or to add a cleanup rule for an app or tool on their Mac, for example "Find out what else takes space on my Mac and what of it I can delete".
---

# Find what takes space, and add custom rules

For people who cloned Mac Cleaner and ran it: the app's lists cover what the project's own rules
know. This skill looks at the rest of the Mac, tells the user what takes space and whether it can
go, and, where they want it, writes a **custom rule** for this Mac: code in
`packages/core/src/rules/custom/`, always in Needs review, shown as **Custom** in the app. The user
then removes those items in the app, through its review dialog, to quarantine.

It works with any AI agent that can run shell commands and ask the user questions. Where this file
says "ask the user", use your agent's question tool if it has one, otherwise ask in chat and wait.

Maintainers add the project's own (global) rules without this skill: `docs/adding-rules.md`.

Read before writing any rule, every time (they change):

- `.specify/memory/constitution.md`, principles II and III: what any rule may offer.
- `docs/custom-rules-evidence.md` and `specs/20261219-185945-custom-rules/contracts/custom-rule.md`:
  what a custom rule must have and what the loader refuses.
- `references/patterns.md` next to this file: the detection patterns, the traps found so far, and
  common locations by family.
- `docs/rules.md`: what the project's rules already offer.

Track the steps below as a task list if your agent has one.

## Hard rules

- **Never delete, move, rename, open or change anything on the Mac** outside the repository. The
  inventory uses only `ls`, `du`, `stat`, `plutil`, `mdls`, the helper scripts here and the
  read-only scan. Do not quit apps, run cleanup commands (`brew cleanup`, `docker system prune`,
  `npm cache clean`, an app's own "clear cache") or "test" a rule by deleting. Removing is the
  user's step, in the app.
- **Never print files that can hold secrets**: `.npmrc`, `.netrc`, `.docker/config.json`, `.aws/`,
  `.ssh/`, `.git-credentials`, `credentials.toml`, token files, keychains, cookies, browser
  profiles, `Local Storage`, `IndexedDB`. To learn one setting, extract only that line.
- **Custom rules are Needs review only.** Never Safe, never a tool command that deletes for good.
  The loader refuses anything else, and `yarn check` fails on it.
- **Only the custom files.** Write only `packages/core/src/rules/custom/*`,
  `docs/custom-rules-evidence.md` and the generated `docs/custom-rules.md`. Never edit
  `rules/index.ts`, `RULES_VERSION`, `docs/rules-evidence.md` or `docs/rules.md`: those belong to
  the project, and editing them makes every `git pull` conflict.
- **Rules stay generic.** No user names, absolute home paths, machine names or values from this
  Mac in code or evidence; use `ctx.home`, `ctx.env` and `~`. A test fails on `/Users/<name>` in a
  custom rule file. What you measured on this Mac goes in your report to the user only.
- **Scan output stays private.** `yarn scan --json` holds absolute paths: keep it in a scratch
  folder outside the repository, never commit or paste it.
- **Seen on this Mac is never proof.** Observation finds candidates; the owner's documentation or
  source code says what the data is. Without a source, a rule may still exist, with a `reasoning`
  text that says so.
- Ask before writing rules, and ask again before committing. Commit only on a local branch; never
  push.

## 0. Setup (once)

```bash
corepack enable && yarn install
yarn check          # must pass before you start; if it fails, stop and tell the user
```

If the user has not cleaned up yet, offer the `clean-my-mac` skill first: it removes the Safe items
the project's rules already know, and this skill then looks at what is left.

## 1. Inventory (read only)

```bash
SKILL=.claude/skills/add-cleanup-rules
SP=$(mktemp -d)   # or your agent's scratch folder; never inside the repository
$SKILL/inventory.sh apps > "$SP/apps.tsv"        # app, bundle ID, last use, KiB, partial, folders
$SKILL/inventory.sh folders > "$SP/folders.tsv"  # top-level folders in ~/Library and ~/.*
yarn scan --json > "$SP/scan.json"               # dry run of all rules; exit 1 = a rule errored
```

The scan takes one to three minutes, longer with many projects. Then look one level down in the
largest folders to see where the size is (names only, never file contents):

```bash
du -d1 -k "<folder>" 2>/dev/null | sort -n | tail -12
```

Read the output carefully:

- `last_used` `unknown` means Spotlight has no date. Never call such an app unused.
- `partial` `yes` means `du` could not read everything (no Full Disk Access for the terminal).
  Report those sizes as "at least" and the folders as not fully checked.
- Sizes are allocated blocks: a sparse disk image (Docker) shows what it really uses; APFS clones
  count in full although they share space.

## 2. What takes space, and can it go

```bash
node $SKILL/coverage.mjs "$SP/apps.tsv" "$SP/scan.json"
node $SKILL/coverage.mjs "$SP/folders.tsv" "$SP/scan.json"
```

`coverage.mjs` marks each app or folder `covered` (a finding is it or holds it), `partly` or
`not covered`, sorted by the size the findings leave uncovered; custom rules show as
`<id> (custom)`. Rules whose tool removes the data itself (uv, pnpm, Docker) have no path in the
scan and may show their folder as not covered: check `rules.md` before calling it uncovered.

Show the user the uncovered space, largest first, about the ten to twenty largest entries:

| Size | Folder | Owner | Covered by | Verdict | Why | Sources |
|---|---|---|---|---|---|---|

Verdicts, one per row:

- **Custom rule candidate**: rebuildable data (a cache, old versions, downloads that come back)
  that no rule offers, with what a rule would offer and the risk.
- **Already offered**: a rule finds it (name it); maybe it waits, for example while the app runs.
- **Keep**: settings, credentials, user documents, project data, chat history, mail, photos.
  Say what it is.
- **The owner's tool, or the Apps list**: data only the owner should remove (Docker images and
  its disk image, Xcode simulators, Homebrew's Cellar), with the command or the app's own setting;
  a whole unused app goes through the app's Apps list.
- **Cleans itself**: the owner already prunes it (name the source), so a rule adds little.
- **Unknown**: no owner found or no source; say what you checked.

Research each row you give a verdict for (step 3) before you show it; "probably a cache" is not a
verdict. It is fine to show the table in parts while you research.

## 3. Research

For each candidate, find what the owner says about the folder, in this order, and label each
source with its kind:

1. **official**: vendor docs, help pages, README, man page (`man <tool>` works offline).
2. **source-code**: the owning project's code that creates or cleans the folder.
3. **forum**: an answer from the vendor on its own forum.

Open every page before citing it and check that it says what you cite; at most one quote per
rule, under 15 words. Find: what the folder holds, whether it comes back and how, the documented
default location, the environment variable or setting that moves it, marker entries that identify
it, the process or bundle ID that uses it, and what sits next to it (tokens, keys, settings, user
files). Check `references/patterns.md` for traps that apply. Never put the user's name, paths or
machine name into a web search.

## 4. Decide, then ask

- A custom rule offers only rebuildable data, and only the part that is: narrow a shared folder to
  its cache subfolder (see `review/huggingface-cache.ts`, `review/ollama-models.ts`).
- Never credentials, keys, tokens, settings or user documents.
- Data only a tool may remove: a report-only rule (`action: { kind: 'report', command }`) at most;
  the user runs the command.
- It waits while the owner runs (three-state: when it cannot be told, it waits).
- Pick the detection pattern and the rule to copy from `references/patterns.md`.
- When the evidence is thin, say so: a rule with `reasoning` and no sources, or no rule.

Ask the user which candidates to turn into custom rules, with each one's folder, size, what the
rule would offer, the risk and the sources. Write only the ones they choose.

## 5. Write each custom rule

Before the first rule, ask whether to create a branch for the custom rules
(`git switch -c custom-rules`) so `git pull` of the project merges cleanly into it later.

One file per rule, `packages/core/src/rules/custom/<name>.ts`, exporting a `CustomRule`:

- `id: 'custom/<name>'` (lower case, digits, hyphens), `version: 1`, `list: 'review'`.
- `action: { kind: 'quarantine' }` (or `report` with a command).
- `why`, `after`, `risk` (what the user accepts), `sources` with their kind, or `reasoning`.
- `evidence: 'docs/custom-rules-evidence.md#<anchor>'`.
- `roots`, `find`, and `claims` when the folder lies in `~/Library/Caches` (so the catch-all
  `app-caches/unnamed` rule leaves it to yours).
- Locations from the documented default, the environment variable and the config setting through
  `resolveToolLocation`; markers with `presentMarkers`; waiting with `blockWhileRunning` (a tool's
  process) or `blockWhileAppRunning` (a GUI app's bundle ID); all in `rules/helpers.ts`. No
  regular expressions over the disk, one glob level, no tools run through a shell.
- A tool cache folder can use the shared `cacheFolderRule` factory (find it with
  `grep -rn "export function cacheFolderRule" packages/core/src/rules`) with `list: 'review'` and a
  `risk`, cast to `CustomRule`; the loader checks it again at run time.

Copy the shape of the closest existing rule (`grep -rln "<pattern>" packages/core/src/rules`).
File paths named here and in `references/patterns.md` may have moved; find a helper or rule by
its exported name with `grep -rn "export .*<name>" packages/core/src/rules`.
List the rule in `CUSTOM_RULES` in `packages/core/src/rules/custom/index.ts`, and add its evidence
section to `docs/custom-rules-evidence.md` (the format is at the top of that file). Do not bump
`RULES_VERSION`.

## 6. Test

Fixture tests next to the rule, `packages/core/src/rules/custom/<name>.test.ts`, with fake homes
from `packages/core/src/testing/fixture.ts` and a fake system from `testing/fake-system.ts` (see
`rules/review/review-rules.test.ts`). Include the negative cases: a symbolic link instead of the
folder, the owner running and "cannot tell" (`null`), a folder without the markers, a configured
location outside the home folder, and, wherever it sits next to secrets, a token file in the
fixture with `expect(JSON.stringify(report)).not.toContain(<token>)`.

```bash
yarn rules-doc                     # writes docs/custom-rules.md; yarn check fails while it is stale
yarn check                         # lint, typecheck, tests, build
yarn scan --json > "$SP/scan2.json"   # read only
```

Fix every failure; a refused custom rule shows its reasons in the test output. Compare the new scan
with the first: the new findings are exactly the folders you meant, all `"origin": "custom"`, in
Needs review, and nothing in `Application Support` or `Containers` that is user data.

## 7. Report and commit

Give the user: the table of step 2 with the new rules filled in, each new rule with its sources
and their kind, what you decided against and why, and anything you could not check. Then ask
whether to commit. On yes, commit only the custom files on the current local branch with a
Conventional Commit message (`feat(custom): <what the rules offer>`), and say that nothing was
pushed.

## 8. Use them

The custom items appear in the app after a rebuild: `yarn dev` (from source), or `yarn package`
and open the new `Mac Cleaner.app`. Tell the user to scan, open **Needs review**, check the items
marked **Custom**, and remove what they want there (quarantine, restorable). The command line
never removes Needs review items.

## Keeping and sharing custom rules

- `git pull` of the project merges without conflicts: custom rules live only in files the project
  never edits. If a pull changes how `docs/custom-rules.md` is written, `yarn check` says so; run
  `yarn rules-doc` and commit.
- When the project adds a rule for the same folder, the scan shows the project's rule and notes
  the custom one as "Left to <rule>"; the custom rule can then go.
- A custom rule that would help others can become a project rule: "From custom to global" in
  `docs/adding-rules.md`.
