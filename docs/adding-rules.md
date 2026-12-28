# Adding cleanup rules

How to add a rule to the project's own (global) rule set, with the proof that it is safe: the
maintainers' and contributors' workflow. The project policy behind this is principle II of the
[constitution](../.specify/memory/constitution.md) and the
[scanner research](../specs/20261127-111504-read-only-scanner/research.md) ("What a rule may rely
on", "Rules for rules"); this page is the practical workflow.

To find what takes space on your own Mac and add rules just for it, use the project skill
[`.claude/skills/add-cleanup-rules`](../.claude/skills/add-cleanup-rules/SKILL.md) instead: it
writes **custom rules** (Needs review only, shown as Custom, in files the project never edits).
"From custom to global" below turns one into a project rule.

The scanner is read only, and so is everything on this page. Nothing here deletes, moves or
changes a file on your Mac.

## 1. Find candidates on your Mac (read only)

What you see on your own Mac only finds candidates and false positives. It is never proof that
something is safe to remove.

```bash
# A private folder outside the repository: the output describes your Mac and holds absolute paths
out=$(mktemp -d)
# Installed apps with bundle ID, last use and the size of their data in ~/Library
.claude/skills/add-cleanup-rules/inventory.sh apps > "$out/apps.tsv"
# The largest top-level folders in ~/Library and the dot-folders in your home folder
.claude/skills/add-cleanup-rules/inventory.sh folders > "$out/folders.tsv"
# What the existing rules offer today (dry run)
yarn scan --json > "$out/scan.json"
# Which apps and folders the existing rules cover, largest first
node .claude/skills/add-cleanup-rules/coverage.mjs "$out/apps.tsv" "$out/scan.json"
node .claude/skills/add-cleanup-rules/coverage.mjs "$out/folders.tsv" "$out/scan.json"
```

Notes on reading the output:

- `last_used` is `unknown` when Spotlight has no date. That means "unknown", never "unused".
- `partial` (`≥` in the coverage table) means `du` could not read everything, usually because the
  terminal has no Full Disk Access. Treat those folders as not checked.
- The folders view is sorted by the size no finding covers: a folder with a small finding inside
  it (`partly`) can still hold gigabytes no rule names.
- "Not covered" only means no finding lies in that folder now. A rule may exist and have found
  nothing to offer: check the list of rules without a finding at the end of the coverage output,
  and `packages/core/src/rules/index.ts`.
- `Application Support` and `Containers` mostly hold user data, so most apps stay partly covered
  on purpose. Look for the cache inside them (`du -d1 -k <folder> | sort -n`), not at the whole
  folder.
- Vendor folders (`~/Library/Caches/Google/Chrome`, `~/Library/Caches/JetBrains`) and dot-folders
  (`~/.cache/<tool>`) are not named after a bundle ID: the `folders` mode shows them.
- Keep this output out of the repository. It describes your Mac, not the rule.

## 2. Find the source

For each candidate, look for documentation from the owner that says what the folder holds and
whether it is rebuilt or downloaded again:

1. **official**: the vendor's docs, help pages, README or man page.
2. **source-code**: the owning project's code (for example where it creates the folder and what
   it writes there).
3. **forum**: an answer on the vendor's own forum.

A Safe rule needs a source that says the data is rebuildable: Apple's folder semantics or the
owning tool's own documentation (constitution II); the owner's source code can support it. A rule
backed only by a forum answer, or by reasoning, goes to Needs review, as
`developer/xcode-derived-data` does.

A Safe rule also waits while its owner runs. Constitution II allows two exceptions, each stated
and justified in the rule's evidence section: a tool with no single process to wait for may rely
on the removal guard's open-files check instead (`package-caches/npm`), and a Safe-list rule may
be report-only (`trash`).

Apple's description of `~/Library/Caches` (`APPLE_LIBRARY_CACHES` in `rules/sources.ts`) supports a
rule for an app's `Caches` folder, but it is general: add the app's own source where one exists.

Open every link before you cite it. Quote at most one sentence per rule, under 15 words.

## 3. Decide the list

| The data is ... | List | Action |
|---|---|---|
| Rebuildable or downloaded again, and a source says so | `safe` | `quarantine`, while its owner is not running |
| Probably not needed, but inferred, or backed only by reasoning | `review`, with `risk` and `reasoning` | `quarantine` |
| Rebuildable, a source says so, and only the owner's own clean command may remove it (uv, pnpm, Docker build cache) | `safe` | `command`: deletes for good, never preselected |
| Managed by a tool that cannot quarantine (Docker) | `review` | `report`, with the commands for the user to run (`cleanup`: each with what it deletes, what stays, whether it asks and whether it can be undone) |
| Credentials, keys, tokens, settings, user documents | never offered | narrow the rule to the cache or models subfolder |

More from the scanner research:

- Every new rule starts in Review. It moves to Safe only with a source, a documented location,
  fixture tests with negative cases, and review in the pull request.
- Locations come from the documented default, the tool's environment variable and its config
  file. Read only the one setting you need from a config file: they also hold credentials. A
  configured location goes through `resolveToolLocation`, which ignores it when it is outside
  the home folder, on the deny-list or without the tool's marker entries.
- No regular expressions over the disk: a rule looks at the folders it names, one level deep.
  The documented exceptions are the project walk of section 30 (`rules/shared/projects/walk.ts`)
  and the JetBrains lookup of section 13.
- Rules never run tools through the shell. Where only the tool knows the answer, use
  `ctx.system.runTool` with fixed paths.
- `packages/core` uses `ctx.home` and `ctx.env`, never `os.homedir()` or `process.env`. ESLint
  enforces this, and it forbids `rm`, `unlink`, `rename` and similar calls outside the removal
  module (`packages/core/src/removal/`).
- Rules stay generic: no user names, absolute home paths or values from one Mac.

## 4. Write the rule

One file per rule, in the folder of its list: `packages/core/src/rules/safe/`, `review/` or
`system/`. Rules that share one look at the disk live in one file (the three leftover rules in
`review/app-leftovers.ts`, the two log rules in `review/old-logs.ts`). Code that several rules use
lives in `rules/shared/`. Start from the closest existing rule:

| Kind of data | Start from |
|---|---|
| A command line tool's cache folder, with an env variable or a config setting | `cacheFolderRule` in `shared/cache-folder.ts` (for example `safe/pip-cache.ts`, `safe/jsii-cache.ts`) |
| A GUI app's cache, blocked while the app (by bundle ID) runs | `safe/chrome-cache.ts`, with `blockWhileAppRunning` |
| Many folders found by a name pattern, named after their app | `safe/update-downloads.ts`, with `appNameFor` |
| One subfolder of a folder that also holds credentials | `review/huggingface-cache.ts`, `review/ollama-models.ts` |
| No source, reasoning only | `review/installers-in-downloads.ts` (`sources: []` and `reasoning`) |
| A tool that cannot quarantine | `shared/docker-report.ts` with `shared/docker-cleanup.ts` (`action: { kind: 'report' }` and `cleanup`); one harmless command: `action: { kind: 'report', command }` |
| A Safe cache the owning tool clears with its own command, which deletes for good | `safe/uv-cache.ts` (`action: { kind: 'command', ... }`, with `toolReportedFolder`) |

A rule that runs a tool's command needs that tool in `COMMAND_TOOLS`, with its fixed locations, in
`shared/tool-paths.ts`, and an entry in `TOOL_LOCATIONS` in `packages/core/src/removal/commands.ts`
(the build fails without it). A tool not in `COMMAND_TOOLS` is refused at removal ("not on the list
of tools Mac Cleaner may run").

A rule whose folders lie in `~/Library/Caches` sets `claims` to them (as `safe/chrome-cache.ts`
does; `cacheFolderRule` does it for you). Otherwise the catch-all `app-caches/unnamed` rule offers
the same folder as well.

Know the limits of `cacheFolderRule`: it blocks through `isTool`, which matches processes, not
bundle IDs, and it has no `reasoning` option. With `subfolder: ''` its root is the parent folder
of the cache. When it does not fit, write the `Rule` object yourself.

The helpers are in `rules/helpers.ts`, each with a comment that says what it is for: tool
locations and config values, markers, waiting while a program runs, folders a tool reports, ages
and sizes, and `perScan` for a value computed once per scan.

Rule IDs are `<group>/<name>`, using an existing group where one fits: `app-caches/<app>`,
`package-caches/<tool>`, `ml-models/<tool>`, `ide-caches/<name>`, `developer/<name>`.

Then:

1. Register the rule in `packages/core/src/rules/index.ts`, in the Safe, Needs review or System
   part.
2. Bump `RULES_VERSION` in the same file, above the rule lists, by one (once per change, not per rule).
   When you change what an existing rule matches or does, also bump that rule's own `version`.
3. Add the evidence section (step 5).

## 5. Write the evidence section

Add a section to [rules-evidence.md](rules-evidence.md):

- Take the next free number: `grep '^### ' docs/rules-evidence.md` shows the highest. Never
  renumber existing sections; rule files link to them by anchor.
- Put it at the end of the `## Researched later` part, before `## Suggested rule changes`. The
  first parts group sections 1-35 by the verdict of the first research, not by list.
- Use the same fields as the others: **Verdict**, **Rule in the app** (the rule ID, its list and
  what it waits for), **Evidence** (and **Second source** where there is one), **After deletion**,
  **Notes**. Label a source that is not official documentation, for
  example `**Evidence (project source code, no docs):**`.

The rule's `evidence` field is `docs/rules-evidence.md#<anchor>`, where the anchor is GitHub's:
lower case, everything except letters, digits, spaces, `_` and `-` removed, then each space
becomes `-`. `rules/index.test.ts` fails when the anchor does not exist. For example the heading
``### <n>. Acme cache `~/Library/Caches/acme` `` has the anchor `<n>-acme-cache-librarycachesacme`.

## 6. Test

Write fixture tests in the folder of the rule: in the test file of the rules you started from
(for example `safe/package-caches.test.ts` for tool caches, `review/home-rules.test.ts` for
folders in `~/Library`), or in a new `<rule>.test.ts`. They run against a fresh fake home folder
in the temp folder (`testContext` from `rules/test-context.ts`, `writeTree` from
`testing/fixture.ts`) and a fake system (`FakeSystemOptions`, `proc` from
`testing/fake-system.ts`), never the real home folder. Cover:

- the positive case: the folder with its markers is found, with the expected facts;
- the owner running, and running apps or processes that cannot be listed (`null`): both block;
- a folder without the tool's markers: left alone;
- a symbolic link in place of the folder: never offered. For a Safe rule that moves folders to
  quarantine, Safe or Needs review, add a row to `rules/links.test.ts`, which fails until every
  such rule has one;
- a configured location outside the home folder: ignored, with the reason in the facts;
- for folders next to credentials: a token file in the fixture, and
  `expect(JSON.stringify(report)).not.toContain('<the token>')`.

Then run everything:

```bash
yarn rules-doc     # updates the generated docs/rules.md; yarn test fails while it is stale
yarn lint
yarn typecheck
yarn test
yarn scan          # read only: check what the new rule finds on your Mac
```

`yarn scan` exits with code 1 when a rule errors, for example when the scanner refuses a path a
rule proposed. Fix that before you open the pull request.

## Example: a Safe cache-folder rule

A made-up command line tool, `acme`, keeps downloaded packages in `~/Library/Caches/acme`, or in the
folder `ACME_CACHE_DIR` names. Its (made-up) documentation says the cache is safe to delete. The
URL below is a placeholder: a real rule cites a page you opened.

`packages/core/src/rules/safe/acme-cache.ts`:

```ts
import { resolveToolLocation } from '../helpers.ts';
import { cacheFolderRule } from '../shared/cache-folder.ts';
import { EVIDENCE } from '../sources.ts';

const MARKERS = ['downloads', 'index-v2'];

export const acmeCache = cacheFolderRule({
  id: 'package-caches/acme',
  version: 1,
  title: 'Acme cache',
  why: 'Packages the acme command line tool downloaded. Acme’s docs call the cache safe to delete.',
  after: 'The next acme install downloads the packages again. Offline installs fail until then.',
  sources: [{ kind: 'official', title: 'Cache | Acme docs', url: 'https://docs.acme.example/cache' }],
  evidence: `${EVIDENCE}#<n>-acme-cache-librarycachesacme`,
  location: (ctx) => resolveToolLocation(ctx, {
    configured: [{ value: ctx.env['ACME_CACHE_DIR'] ?? null, origin: 'ACME_CACHE_DIR' }],
    fallback: '~/Library/Caches/acme',
    markers: MARKERS,
  }),
  subfolder: '',
  markers: MARKERS,
  markerLabel: 'acme’s cache folders',
  toolLabel: 'acme',
  isTool: (proc) => /(^|\/)acme(\s|$)/.test(proc.commandLine),
});
```

`packages/core/src/rules/safe/acme-cache.test.ts`:

```ts
import { symlink } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { scan } from '../../scanner.ts';
import { proc } from '../../testing/fake-system.ts';
import type { FakeSystemOptions } from '../../testing/fake-system.ts';
import { makeTempDir, writeTree } from '../../testing/fixture.ts';
import { testContext } from '../test-context.ts';
import type { ScanContext } from '../types.ts';
import { acmeCache } from './acme-cache.ts';

async function context(system: FakeSystemOptions = {}, env: Record<string, string> = {}): Promise<ScanContext> {
  return testContext(system, { env });
}

describe('Acme cache', () => {
  it('finds the cache folder with acme’s markers', async () => {
    const ctx = await context();
    await writeTree(ctx.home, { 'Library/Caches/acme/downloads/pkg.tgz': 1000, 'Library/Caches/acme/index-v2/a': 'x' });
    const report = await scan([acmeCache], ctx);
    expect(report.findings.map((f) => f.displayPath)).toEqual(['~/Library/Caches/acme']);
    expect(report.findings[0]!.blockedBy).toEqual([]);
  });

  it('waits while acme runs, and when processes cannot be listed', async () => {
    for (const processes of [[proc('/opt/homebrew/bin/acme install')], null]) {
      const ctx = await context({ processes });
      await writeTree(ctx.home, { 'Library/Caches/acme/downloads/a': 'x' });
      const report = await scan([acmeCache], ctx);
      expect(report.findings[0]!.blockedBy).toHaveLength(1);
    }
  });

  it('leaves a folder without acme’s markers alone', async () => {
    const ctx = await context();
    await writeTree(ctx.home, { 'Library/Caches/acme/my-notes.txt': 'x' });
    const report = await scan([acmeCache], ctx);
    expect(report.findings).toEqual([]);
  });

  it('never follows a symbolic link', async () => {
    const ctx = await context();
    const elsewhere = await makeTempDir('mac-cleaner-elsewhere-');
    await writeTree(elsewhere, { 'downloads/a': 'x' });
    await writeTree(ctx.home, { 'Library/Caches': null });
    await symlink(elsewhere, path.join(ctx.home, 'Library/Caches/acme'));
    const report = await scan([acmeCache], ctx);
    expect(report.findings).toEqual([]);
  });

  it('ignores a configured location outside the home folder', async () => {
    const ctx = await context({}, { ACME_CACHE_DIR: '/tmp/acme' });
    await writeTree(ctx.home, { 'Library/Caches/acme/downloads/a': 'x' });
    const report = await scan([acmeCache], ctx);
    expect(report.findings.map((f) => f.displayPath)).toEqual(['~/Library/Caches/acme']);
    expect(report.findings[0]!.facts.join(' ')).toMatch(/Ignored the location set in ACME_CACHE_DIR/);
  });
});
```

The section in `docs/rules-evidence.md`, at the end of the `## Researched later` part (`<n>` stands
for the next free number):

```markdown
### <n>. Acme cache `~/Library/Caches/acme`
- **Verdict:** Safe (condition: no `acme` process running)
- **Rule in the app:** `package-caches/acme`, Safe. Waits while `acme` runs.
- **Evidence:** [Cache | Acme docs](https://docs.acme.example/cache). The cache holds downloaded packages, defaults to `~/Library/Caches/acme` and moves with `ACME_CACHE_DIR`. The page calls it "safe to delete at any time".
- **After deletion:** The next `acme install` downloads the packages again. Offline installs fail for packages that are not cached.
- **Notes:** The rule checks for `downloads` or `index-v2` before it offers the folder, so a folder of the same name that belongs to something else is left alone.
```

Register it in `rules/index.ts` (`import { acmeCache } from './safe/acme-cache.ts';` and `acmeCache,`
at the end of the Safe part), add its row to `rules/links.test.ts`, bump `RULES_VERSION`, and run
the checks from step 6.

## 7. Open the pull request

Describe each rule: what it offers, its list, its sources and their kind, and what you checked
on a real Mac (sizes, false positives you excluded). Leave out paths and values from your own
Mac that are not needed to understand the rule.

## From custom to global

A custom rule (`packages/core/src/rules/custom/`, written with the skill) already has the code,
the tests and an evidence section. To offer it to the project:

1. Move the rule and its test to `packages/core/src/rules/review/` and give it a project ID in
   its group (`custom/acme-cache` becomes `app-caches/acme`, for example). Type it as `Rule`.
2. Move its evidence section from `docs/custom-rules-evidence.md` to the end of the
   `## Researched later` part of `docs/rules-evidence.md`, with the next free number, and point `evidence` there.
3. Remove it from `CUSTOM_RULES` in `rules/custom/index.ts` and register it in `rules/index.ts`;
   bump `RULES_VERSION`; run `yarn rules-doc` and `yarn check`.
4. Open the pull request as in step 7. It starts in Needs review like every new rule; it moves to
   Safe only with a source that says the data is rebuildable, in review.

Make the pull request from a branch of the project's `main`, not from the branch that holds your
other custom rules: the files of step 3 are the project's, and your custom rules stay yours.
