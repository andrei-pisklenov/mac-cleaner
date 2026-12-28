import { link, mkdir, readdir, readFile, stat, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { APP_SETTINGS_FILE, CLI_PLAN_FOLDER, formatNumber, setDisplayLocale } from '@mac-cleaner/core';
import type { AppEntry, Rule, ScanContext } from '@mac-cleaner/core';
import { writeTree } from '@mac-cleaner/core/testing';
import { describe, expect, it } from 'vitest';

import { runCli } from './cli.ts';
import { EXIT } from './env.ts';
import { internalErrorMessage, internalErrorOutput, printable } from './output.ts';
import { planCode } from './plan.ts';
import type { PlanV1 } from './plan.ts';
import type { QuarantineListing, QuarantineRun } from './removal-port.ts';
import { customReviewRule, testCli } from './testing/cli-env.ts';
import type { TestCli } from './testing/cli-env.ts';

async function makePlan(t: TestCli, extra: string[] = []): Promise<PlanV1> {
  t.stdout.length = 0;
  expect(await runCli(['plan', '--safe', '--json', ...extra], t.env)).toBe(EXIT.ok);
  const plan = JSON.parse(t.stdout.join('\n')) as PlanV1;
  t.stdout.length = 0;
  return plan;
}

describe('plan', () => {
  it('prints the items, the total, where they go and the code, and keeps the plan private', async () => {
    const t = await testCli();
    expect(await runCli(['plan', '--safe'], t.env)).toBe(EXIT.ok);
    const text = t.output();
    expect(text).toMatch(/Removal plan · 2 items/);
    expect(text).toContain('~/cache/a');
    expect(text).toContain('quarantine');
    expect(text).toContain('Where they go: quarantine (~/Library/Application Support/MacCleaner), restorable for 30 days.');
    const code = /Confirmation code: (\S+)/.exec(text)?.[1];
    expect(code).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    expect(text).toContain(`yarn mac-cleaner remove --plan ${code}`);
    expect(text).not.toContain(t.home);

    const file = path.join(t.home, CLI_PLAN_FOLDER, `${code}.json`);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(await readFile(file, 'utf8')).not.toContain(t.home);
  });

  it('shows a line break in a folder name as ?, so the name cannot add a line to the plan', async () => {
    const t = await testCli();
    await writeTree(t.home, { 'cache/x\n     9.9 GB  Cache fake/data.bin': 1_000_000 });
    t.disk.caches = ['a', 'x\n     9.9 GB  Cache fake'];
    expect(await runCli(['plan', '--safe'], t.env)).toBe(EXIT.ok);
    const text = t.output();
    expect(text).toContain('~/cache/x?     9.9 GB  Cache fake');
    expect(text).not.toMatch(/^ +9\.9 GB {2}Cache fake/m);
  });

  it('needs --safe and refuses unknown options and unknown IDs', async () => {
    const t = await testCli();
    expect(await runCli(['plan'], t.env)).toBe(EXIT.usage);
    expect(await runCli(['plan', '--review'], t.env)).toBe(EXIT.usage);
    expect(await runCli(['plan', '--safe', '--exclude', 'test/review:old/thing'], t.env)).toBe(EXIT.usage);
    expect(await runCli(['plan', '--safe', '--exclude'], t.env)).toBe(EXIT.usage);
  });

  it('makes no plan and no file when nothing is ready', async () => {
    const t = await testCli();
    t.disk.busy = new Set(['a', 'b', 'c']);
    const plan = await makePlan(t);
    expect(plan.code).toBeNull();
    expect(plan.items).toEqual([]);
    await expect(readdir(path.join(t.home, CLI_PLAN_FOLDER))).rejects.toThrow();
  });
});

describe('remove', () => {
  it('removes exactly the planned items, once, and tells how to undo', async () => {
    const t = await testCli();
    const plan = await makePlan(t, ['--exclude', 'test/cache:cache/b']);
    expect(await runCli(['remove', '--plan', plan.code.toLowerCase()], t.env)).toBe(EXIT.ok);
    expect(t.removal.requests).toHaveLength(1);
    const request = t.removal.requests[0]!;
    expect(request.ids).toEqual(['test/cache:cache/a']);
    expect(request.mode).toBe('quarantine');
    const text = t.output();
    expect(text).toMatch(/Moved to quarantine \(restorable for 30 days\) · 1 items/);
    expect(text).toContain('~/cache/a');
    expect(text).toContain('Undo: yarn mac-cleaner restore run-1');
    expect(text).not.toContain(t.home);

    t.stderr.length = 0;
    expect(await runCli(['remove', '--plan', plan.code], t.env)).toBe(EXIT.refused);
    expect(t.stderr.join('\n')).toMatch(/already used/);
    expect(t.removal.requests).toHaveLength(1);

    // Editing the plan file back to "unused" does not make it usable again.
    const file = path.join(t.home, CLI_PLAN_FOLDER, `${plan.code}.json`);
    await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, 'utf8')) as PlanV1, usedAt: null }));
    t.stderr.length = 0;
    expect(await runCli(['remove', '--plan', plan.code], t.env)).toBe(EXIT.refused);
    expect(t.stderr.join('\n')).toMatch(/already used/);
    expect(t.removal.requests).toHaveLength(1);
  });

  it('lets only one of two runs of the same code remove', async () => {
    const t = await testCli();
    const plan = await makePlan(t);
    const codes = await Promise.all([
      runCli(['remove', '--plan', plan.code], t.env),
      runCli(['remove', '--plan', plan.code], t.env),
    ]);
    expect(codes.sort()).toEqual([EXIT.ok, EXIT.refused]);
    expect(t.removal.requests).toHaveLength(1);
  });

  it('reports skipped items in JSON', async () => {
    const t = await testCli();
    const plan = await makePlan(t);
    t.disk.busy.add('b');
    expect(await runCli(['remove', '--plan', plan.code, '--json'], t.env)).toBe(EXIT.ok);
    const result = JSON.parse(t.stdout.join('\n')) as Record<string, unknown>;
    expect(result).toMatchObject({
      schema: 'mac-cleaner.removal',
      schemaVersion: 1,
      runId: 'run-1',
      moved: [{ id: 'test/cache:cache/a', displayPath: '~/cache/a' }],
      skipped: [{ id: 'test/cache:cache/b', reason: 'waits because App b is running; quit it first' }],
      undo: 'yarn mac-cleaner restore run-1',
    });
  });

  it('refuses an expired plan', async () => {
    const t = await testCli();
    const plan = await makePlan(t);
    t.advance(15 * 60_000 + 1);
    expect(await runCli(['remove', '--plan', plan.code], t.env)).toBe(EXIT.refused);
    expect(t.stderr.join('\n')).toMatch(/expired/);
    expect(t.removal.requests).toEqual([]);
  });

  it('refuses a plan that expires during the fresh scan, and leaves it unused', async () => {
    const t = await testCli();
    const plan = await makePlan(t);
    t.advance(14 * 60_000);
    // The scan of the plan's rules takes two minutes, so the plan is 16 minutes old at the claim.
    const slowRules = t.env.rules.map((rule) => (rule.id === 'test/cache'
      ? {
          ...rule,
          find: (ctx: ScanContext) => {
            t.advance(2 * 60_000);
            return rule.find(ctx);
          },
        }
      : rule));
    expect(await runCli(['remove', '--plan', plan.code], { ...t.env, rules: slowRules })).toBe(EXIT.refused);
    expect(t.stderr.join('\n')).toMatch(/expired/);
    expect(t.removal.requests).toEqual([]);
    await expect(stat(path.join(t.home, CLI_PLAN_FOLDER, `${plan.code}.used`))).rejects.toThrow();
  });

  it('refuses when the items changed, and leaves the plan unused', async () => {
    const t = await testCli();
    const plan = await makePlan(t);
    t.disk.caches = ['a'];
    expect(await runCli(['remove', '--plan', plan.code], t.env)).toBe(EXIT.refused);
    expect(t.stderr.join('\n')).toMatch(/items changed since the plan/);
    expect(t.removal.requests).toEqual([]);
    t.disk.caches = ['a', 'b', 'c'];
    expect(await runCli(['remove', '--plan', plan.code], t.env)).toBe(EXIT.ok);
    expect(t.removal.requests).toHaveLength(1);
  });

  it('refuses a plan file that was edited', async () => {
    const t = await testCli();
    const plan = await makePlan(t);
    const file = path.join(t.home, CLI_PLAN_FOLDER, `${plan.code}.json`);
    const edited = JSON.parse(await readFile(file, 'utf8')) as PlanV1;
    edited.items.push({ ...edited.items[0]!, id: 'test/review:old/thing', ruleId: 'test/review' });
    await writeFile(file, JSON.stringify(edited));
    expect(await runCli(['remove', '--plan', plan.code], t.env)).toBe(EXIT.refused);
    expect(t.stderr.join('\n')).toMatch(/changed after it was made/);
    expect(t.removal.requests).toEqual([]);
  });

  it('refuses a damaged plan file as damaged, not as missing or used', async () => {
    const t = await testCli();
    const plan = await makePlan(t);
    const file = path.join(t.home, CLI_PLAN_FOLDER, `${plan.code}.json`);
    const withoutUsedAt: Partial<PlanV1> = { ...plan };
    delete withoutUsedAt.usedAt;
    for (const text of ['{ not json', JSON.stringify(withoutUsedAt), JSON.stringify({ ...plan, rulesVersion: '3' })]) {
      await writeFile(file, text);
      t.stderr.length = 0;
      expect(await runCli(['remove', '--plan', plan.code], t.env)).toBe(EXIT.refused);
      expect(t.stderr.join('\n')).toContain(`The plan file for ${plan.code} cannot be read. Make a new plan`);
    }
    t.stderr.length = 0;
    expect(await runCli(['remove', '--plan', 'ABCD-EFGH'], t.env)).toBe(EXIT.refused);
    expect(t.stderr.join('\n')).toContain('There is no plan with the code ABCD-EFGH');
    expect(t.removal.requests).toEqual([]);
  });

  it('refuses a hand-written plan with a valid code for a Needs review, custom or tool-command item', async () => {
    const t = await testCli();
    await writeTree(t.home, { 'mine/thing/data.bin': 1_000_000 });
    const env = { ...t.env, rules: [...t.env.rules, customReviewRule()] };
    const base = await makePlan(t);
    const forged = [
      { id: 'test/review:old/thing', title: 'Old thing', path: '~/old/thing', bytes: 3_000_000, ruleId: 'test/review', ruleVersion: 1 },
      { id: 'custom/mine:mine/thing', title: 'Mine', path: '~/mine/thing', bytes: 1_000_000, ruleId: 'custom/mine', ruleVersion: 1 },
      { id: 'test/tool:build-cache', title: 'Tool build cache', path: null, bytes: 5_000_000_000, ruleId: 'test/tool', ruleVersion: 1 },
    ];
    for (const item of forged) {
      // Everything a plan file can say, with the code computed as plan --safe would: still refused.
      const fields = { ...base, mode: 'permanent' as const, retentionDays: null, items: [item], totalBytes: item.bytes };
      const plan: PlanV1 = { ...fields, code: planCode(fields) };
      await writeFile(path.join(t.home, CLI_PLAN_FOLDER, `${plan.code}.json`), JSON.stringify(plan));
      t.stderr.length = 0;
      expect(await runCli(['remove', '--plan', plan.code], env)).toBe(EXIT.refused);
      expect(t.stderr.join('\n')).toMatch(/The items changed since the plan: .* is no longer (found|the same item)/);
    }
    expect(t.removal.requests).toEqual([]);
  });

  it('prints the refusal document with --json', async () => {
    const t = await testCli();
    expect(await runCli(['remove', '--plan', 'ABCD-EFGH', '--json'], t.env)).toBe(EXIT.refused);
    expect(JSON.parse(t.stdout.join('\n'))).toEqual({
      schema: 'mac-cleaner.refusal',
      schemaVersion: 1,
      refused: true,
      reason: 'There is no plan with the code ABCD-EFGH. Make one with: yarn mac-cleaner plan --safe',
    });
    expect(t.stderr).toEqual([]);
  });

  it('removes nothing when the "Never suggest this" choices became unreadable after the plan', async () => {
    const t = await testCli();
    const plan = await makePlan(t);
    await writeTree(t.home, { [APP_SETTINGS_FILE]: '{ broken' });
    expect(await runCli(['remove', '--plan', plan.code], t.env)).toBe(EXIT.refused);
    expect(t.stderr.join('\n')).toMatch(/Nothing was removed: your "Never suggest this" choices could not be read/);
    expect(t.removal.requests).toEqual([]);
    // Refused before the claim: once the file is readable again, the plan still works.
    await writeTree(t.home, { [APP_SETTINGS_FILE]: '{}' });
    expect(await runCli(['remove', '--plan', plan.code], t.env)).toBe(EXIT.ok);
    expect(t.removal.requests).toHaveLength(1);
  });

  it('has no shortcut around the plan', async () => {
    const t = await testCli();
    expect(await runCli(['remove'], t.env)).toBe(EXIT.usage);
    expect(await runCli(['remove', '--yes'], t.env)).toBe(EXIT.usage);
    expect(await runCli(['remove', '--force', '--plan', 'ABCD-EFGH'], t.env)).toBe(EXIT.usage);
    expect(await runCli(['remove', 'test/cache:cache/a'], t.env)).toBe(EXIT.usage);
    expect(await runCli(['remove', '--plan', 'ABCD-EFGH'], t.env)).toBe(EXIT.refused);
    expect(await runCli(['remove', '--plan', '../../etc'], t.env)).toBe(EXIT.refused);
    expect(t.removal.requests).toEqual([]);
  });
});

describe('quarantine list and restore', () => {
  it('lists runs and restores through the removal module, with ~ paths', async () => {
    const t = await testCli();
    expect(await runCli(['quarantine', 'list'], t.env)).toBe(EXIT.ok);
    expect(t.output()).toMatch(/Run run-1 .* 1 items/);
    expect(t.output()).toContain('~/cache/a');
    expect(await runCli(['restore', 'run-1', 'test/cache:cache/a'], t.env)).toBe(EXIT.ok);
    expect(t.removal.restores).toEqual([{ runId: 'run-1', itemIds: ['test/cache:cache/a'] }]);
    expect(t.output()).toContain('Restored 1 items');
    expect(t.output()).toContain('~/cache/a');
    expect(t.output()).not.toContain(t.home);
  });

  it('lists partly deleted items, which still sit in the quarantine, without offering to restore them', async () => {
    const t = await testCli();
    const run: QuarantineRun = {
      runId: 'run-2',
      createdAt: '2026-11-01T10:00:00.000Z',
      purgeAfter: '2026-12-01T10:00:00.000Z',
      mode: 'quarantine',
      items: [
        { id: 'test/cache:cache/a', n: 1, title: 'Cache a', displayPath: '~/cache/a', bytes: 1000, state: 'purge-incomplete' },
        { id: 'test/cache:cache/b', n: 2, title: 'Cache b', displayPath: '~/cache/b', bytes: 2000, state: 'purged' },
      ],
    };
    const listQuarantine = (): Promise<QuarantineListing> => Promise.resolve({ runs: [run], unrecorded: [] });
    const env = { ...t.env, removal: { ...t.removal, listQuarantine } };
    expect(await runCli(['quarantine', 'list'], env)).toBe(EXIT.ok);
    const text = t.output();
    expect(text).not.toContain('Nothing is in quarantine');
    // A partly deleted item holds an unknown part of its size, so the run's size counts it for nothing.
    expect(text).toMatch(/Run run-2 .* 1 items · 0 bytes/);
    expect(text).toContain('~/cache/a  (partly deleted; cannot be restored)');
    expect(text).toContain('delete what is left of them in the app\'s Quarantine page');
    expect(text).not.toContain('Restore a run');
  });

  it('counts only the folders of a group that are still in quarantine', async () => {
    const t = await testCli();
    const group = { id: 'node-modules:proj', title: 'proj node_modules', displayPath: '~/proj' };
    const run: QuarantineRun = {
      runId: 'run-3',
      createdAt: '2026-11-01T10:00:00.000Z',
      purgeAfter: '2026-12-01T10:00:00.000Z',
      mode: 'quarantine',
      items: [
        { id: 'x:proj/a/node_modules', n: 1, title: 'a', displayPath: '~/proj/a/node_modules', bytes: 1000, state: 'moved', group },
        { id: 'x:proj/b/node_modules', n: 2, title: 'b', displayPath: '~/proj/b/node_modules', bytes: 2000, state: 'restored', group },
      ],
    };
    const listQuarantine = (): Promise<QuarantineListing> => Promise.resolve({ runs: [run], unrecorded: [] });
    const env = { ...t.env, removal: { ...t.removal, listQuarantine } };
    expect(await runCli(['quarantine', 'list'], env)).toBe(EXIT.ok);
    const text = t.output();
    expect(text).toMatch(/Run run-3 .* 1 items · 1.0 KB/);
    expect(text).toMatch(/1.0 KB {2}proj node_modules · 1 folders {2}~\/proj/);
    expect(text).toContain('b/node_modules  (restored)');
    expect(text).toContain('restore all of them: yarn mac-cleaner restore run-3 node-modules:proj');
    expect(text).toContain('Restore a run');
    expect(text).not.toContain('Partly deleted');
  });

  it('shows control characters from file names as ? in text, and keeps them exactly in JSON', async () => {
    const t = await testCli();
    const name = '~/cache/x\u001b]0;owned\u0007\u001b[1A\u009by\n  2  9.9 GB  ~/fake';
    const run: QuarantineRun = {
      runId: 'run-4',
      createdAt: '2026-11-01T10:00:00.000Z',
      purgeAfter: '2026-12-01T10:00:00.000Z',
      mode: 'quarantine',
      items: [{ id: 'test/cache:cache/x', n: 1, title: 'x', displayPath: name, bytes: 1000, state: 'moved' }],
    };
    const listQuarantine = (): Promise<QuarantineListing> => Promise.resolve({ runs: [run], unrecorded: [] });
    const env = { ...t.env, removal: { ...t.removal, listQuarantine } };
    expect(await runCli(['quarantine', 'list'], env)).toBe(EXIT.ok);
    expect(t.output()).toContain('~/cache/x?]0;owned??[1A?y?  2  9.9 GB  ~/fake');
    expect(t.output()).not.toMatch(/^ {2}2 {2}9\.9 GB/m);
    expect(printable(t.output())).toBe(t.output());
    t.stdout.length = 0;
    expect(await runCli(['quarantine', 'list', '--json'], env)).toBe(EXIT.ok);
    const text = t.stdout.join('\n');
    expect(printable(text)).toBe(text);
    expect((JSON.parse(text) as QuarantineListing).runs[0]?.items[0]?.displayPath).toBe(name);
  });

  it('needs a run ID, a quarantine subcommand, and --expired to purge', async () => {
    const t = await testCli();
    expect(await runCli(['restore'], t.env)).toBe(EXIT.usage);
    expect(await runCli(['quarantine'], t.env)).toBe(EXIT.usage);
    expect(await runCli(['quarantine', 'purge'], t.env)).toBe(EXIT.usage);
    expect(await runCli(['quarantine', 'list', '--expired'], t.env)).toBe(EXIT.usage);
    expect(await runCli(['quarantine', 'purge', '--expired'], t.env)).toBe(EXIT.ok);
    expect(t.output()).toContain('Nothing in quarantine has reached the end of its retention');
  });
});

describe('plan with failing rules', () => {
  it('says which rules failed or could not check, and exits 1', async () => {
    const t = await testCli();
    const cache = t.env.rules.find((r) => r.id === 'test/cache')!;
    const broken = { ...cache, id: 'test/broken', find: () => Promise.reject(new Error(`cannot read ${t.home}/broken`)) };
    const blind = { ...cache, id: 'test/blind', find: () => Promise.resolve({ status: 'not-checked' as const, reason: 'No access' }) };
    const env = { ...t.env, rules: [...t.env.rules, broken, blind] };
    expect(await runCli(['plan', '--safe'], env)).toBe(EXIT.scanErrors);
    expect(t.output()).toMatch(/Not checked \(their items are not in the plan\):\s+test\/blind/);
    expect(t.output()).toMatch(/Refused or failed[^\n]*\n\s+test\/broken\s+cannot read ~\/broken/);
    expect(t.output()).toContain('Confirmation code');
  });
});

describe('options', () => {
  it('prints the usage for --help after a command, and accepts --plan=CODE', async () => {
    const t = await testCli();
    expect(await runCli(['remove', '--help'], t.env)).toBe(EXIT.ok);
    const help = t.output();
    expect(help).toContain('Usage: mac-cleaner');
    // Every command is listed before the paragraph about the thresholds, and the numbers are the real ones.
    expect(help.indexOf('  stats [--json]')).toBeLessThan(help.indexOf('scan and plan also take'));
    expect(help).toContain('--stale-project-days <30-730> (default 180)');
    expect(help).toContain('(quarantine: 30 days)');
    expect(help).toContain('less\nthan 15 minutes old');
    const plan = await makePlan(t);
    expect(await runCli(['remove', `--plan=${plan.code}`], t.env)).toBe(EXIT.ok);
    expect(t.removal.requests).toHaveLength(1);
    expect(await runCli(['scan', '--json=yes'], t.env)).toBe(EXIT.usage);
    expect(await runCli(['remove', '--plan='], t.env)).toBe(EXIT.usage);
  });
});

describe('inactivity thresholds', () => {
  const defaults = { staleProjectDays: 180, staleWorktreeDays: 14 };

  it('scan and plan take them within the Settings\' limits; the summary shows them', async () => {
    const t = await testCli();
    expect(await runCli(['scan', '--summary', '--json', '--stale-project-days', '90', '--stale-worktree-days=30'], t.env))
      .toBe(EXIT.ok);
    expect(t.contexts.at(-1)).toEqual({ staleProjectDays: 90, staleWorktreeDays: 30 });
    expect((JSON.parse(t.stdout.join('\n')) as { thresholds: unknown }).thresholds)
      .toEqual({ staleProjectDays: 90, staleWorktreeDays: 30 });
    t.stdout.length = 0;
    expect(await runCli(['scan', '--summary'], t.env)).toBe(EXIT.ok);
    expect(t.contexts.at(-1)).toEqual(defaults);
    expect(t.output()).toContain('Inactive projects: unchanged for 180 days, 14 in a git worktree');
    for (const bad of [['--stale-project-days', '29'], ['--stale-project-days', '731'], ['--stale-worktree-days', '6'], ['--stale-worktree-days', '366'], ['--stale-project-days', '90.5'], ['--stale-project-days', 'x'], ['--stale-project-days'], ['--stale-project-days', '90', '--stale-project-days', '91']]) {
      t.stderr.length = 0;
      expect(await runCli(['scan', ...bad], t.env)).toBe(EXIT.usage);
      expect(t.stderr.join('\n')).toMatch(/--stale-(project|worktree)-days/);
    }
    expect(await runCli(['scan', '--stale-project-days', '30', '--stale-worktree-days', '365'], t.env)).toBe(EXIT.ok);
    expect(await runCli(['scan', '--stale-project-days', '730', '--stale-worktree-days', '7'], t.env)).toBe(EXIT.ok);
  });

  it('commands that do not scan ask for a context without thresholds', async () => {
    const t = await testCli();
    for (const argv of [['quarantine', 'list'], ['quarantine', 'purge', '--expired'], ['restore', 'run-1'], ['stats']]) {
      t.contexts.length = 0;
      expect(await runCli(argv, t.env)).toBe(EXIT.ok);
      expect(t.contexts.every((thresholds) => thresholds === null)).toBe(true);
    }
  });

  it('a plan keeps them, and remove scans and removes with the plan\'s values', async () => {
    const t = await testCli();
    const plan = await makePlan(t, ['--stale-project-days', '60', '--stale-worktree-days', '21']);
    expect(plan).toMatchObject({ staleProjectDays: 60, staleWorktreeDays: 21 });
    expect(t.contexts.at(-1)).toEqual({ staleProjectDays: 60, staleWorktreeDays: 21 });
    t.contexts.length = 0;
    expect(await runCli(['remove', '--plan', plan.code], t.env)).toBe(EXIT.ok);
    const planned = { staleProjectDays: 60, staleWorktreeDays: 21 };
    expect(t.contexts).toEqual([planned, planned]);
    expect(t.removal.requests).toHaveLength(1);
    expect(await runCli(['remove', '--plan', plan.code, '--stale-project-days', '90'], t.env)).toBe(EXIT.usage);
    const defaultPlan = await makePlan(t);
    expect(defaultPlan).toMatchObject(defaults);
  });

  it('refuses a plan whose thresholds were edited', async () => {
    const t = await testCli();
    const plan = await makePlan(t);
    const file = path.join(t.home, CLI_PLAN_FOLDER, `${plan.code}.json`);
    await writeFile(file, JSON.stringify({ ...plan, staleProjectDays: 30 }));
    expect(await runCli(['remove', '--plan', plan.code], t.env)).toBe(EXIT.refused);
    expect(t.stderr.join('\n')).toMatch(/changed after it was made/);
    await writeFile(file, JSON.stringify({ ...plan, staleProjectDays: 5 }));
    t.stderr.length = 0;
    expect(await runCli(['remove', '--plan', plan.code], t.env)).toBe(EXIT.refused);
    expect(t.stderr.join('\n')).toMatch(/plan file for \S+ cannot be read/);
    expect(t.removal.requests).toEqual([]);
  });
});

describe('runCli', () => {
  it('refuses to run as root', async () => {
    const t = await testCli();
    for (const command of [['scan'], ['plan', '--safe'], ['remove', '--plan', 'ABCD-EFGH'], ['quarantine', 'list']]) {
      expect(await runCli(command, { ...t.env, uid: 0 })).toBe(EXIT.root);
    }
    expect(t.removal.requests).toEqual([]);
  });

  it('rejects unknown commands and options', async () => {
    const t = await testCli();
    expect(await runCli(['clean'], t.env)).toBe(EXIT.usage);
    expect(await runCli(['scan', '--all'], t.env)).toBe(EXIT.usage);
    expect(await runCli(['toString'], t.env)).toBe(EXIT.usage);
    expect(await runCli([], t.env)).toBe(EXIT.ok);
  });
});

describe('internal errors (exit 5)', () => {
  it('write the home folder as ~, also at the end, and leave a sibling home alone', () => {
    const message = internalErrorMessage(new Error('cannot open /Users/alice/x or /Users/al'), '/Users/al');
    expect(message).toBe('cannot open /Users/alice/x or ~');
    expect(internalErrorMessage('plain /Users/al/y', '/Users/al')).toBe('plain ~/y');
  });
});

describe('scan (full report as text)', () => {
  it('shows each list, marks custom items, unknown sizes and commands to run, and the apps', async () => {
    const t = await testCli();
    await writeTree(t.home, { 'mine/thing/data.bin': 1_000_000 });
    // A tool command whose size the tool cannot say beforehand.
    const rules = t.env.rules.map((rule) => (rule.id === 'test/tool'
      ? { ...rule, find: () => Promise.resolve({ status: 'found' as const, candidates: [{ key: 'build-cache', facts: [], blockedBy: [] }] }) }
      : rule));
    const app = (name: string, lastUsed: string | null): AppEntry => ({
      id: `app:${name}`,
      name,
      bundleId: null,
      version: null,
      path: `/Applications/${name}.app`,
      displayPath: `/Applications/${name}.app`,
      origin: 'other',
      homebrewCask: null,
      lastUsed,
      useCount: null,
      running: false,
      hasExtensions: false,
      partOfMacOS: false,
      appBytes: 1_000_000,
      dataBytes: 0,
      possibleBytes: 0,
      totalBytes: 1_000_000,
      dataNewestChange: null,
      parts: [],
    });
    const env = {
      ...t.env,
      rules: [...rules, customReviewRule()],
      listApps: () => Promise.resolve([app('Old App', '2025-01-01T00:00:00.000Z'), app('Quiet App', null)]),
    };
    expect(await runCli(['scan'], env)).toBe(EXIT.ok);
    const text = t.output();
    expect(text).toMatch(/^Mac Cleaner scan \(read only\) · 6 rules \(version 3\)/);
    expect(text).toContain('SAFE TO REMOVE');
    expect(text).toContain('NEEDS REVIEW');
    expect(text).toMatch(/Mine +~\/mine\/thing +1\.0 MB\n {6}✎ custom: a rule written on this Mac/);
    expect(text).toMatch(/Tool build cache +via the tool's own command +unknown/);
    expect(text).toContain('! deleted for good by the tool itself; cannot be quarantined');
    expect(text).toContain('$ run it yourself: docker image prune');
    expect(text).toContain('⏸ waits: App c is running; quit it first');
    expect(text).not.toContain('clean it yourself in Terminal');
    expect(text).toContain('APPS (2) · largest first, with their data');
    expect(text).toMatch(/Not opened for 180\+ days:\n {2}Old App/);
    expect(text).toContain('No Spotlight date (not the same as unused): Quiet App');
  });

  it('prints every cleanup command with its explanation; the summary has none of it', async () => {
    const t = await testCli();
    const base = { group: 'Volumes', template: 'v/one' } as const;
    const list = { ...base, id: 'v/list', template: 'v/list', title: 'See', command: 'tool ls', effect: 'lists', shows: 'names.' } as const;
    const one = {
      ...base,
      id: 'v/one',
      title: 'One',
      command: 'tool rm NAME',
      replace: 'NAME',
      effect: 'deletes',
      deletes: 'it.',
      stays: 'the rest.',
      asksFirst: false,
      getBack: 'No.',
      warning: 'Careful.',
      frees: 2_000_000,
    } as const;
    const rule: Rule = {
      id: 'test/volumes',
      version: 1,
      list: 'review',
      title: 'Volumes',
      why: 'w',
      after: 'a',
      sources: [],
      evidence: 'e',
      action: { kind: 'report' },
      cleanup: [list, one],
      roots: () => [],
      find: () => Promise.resolve({
        status: 'found',
        candidates: [{ key: 'v', bytes: 1, facts: [], blockedBy: [], cleanup: [list, one], cleanupNote: 'Open it first.' }],
      }),
    };
    const env = { ...t.env, rules: [rule] };
    expect(await runCli(['scan'], env)).toBe(EXIT.ok);
    expect(t.output()).toContain([
      '      $ clean it yourself in Terminal (Mac Cleaner never runs these):',
      '        Open it first.',
      '        Volumes',
      '          See: tool ls (only shows)',
      '            Shows: names.',
      '          One (frees 2.0 MB): tool rm NAME',
      '            Replace NAME with the real name.',
      '            ! Careful.',
      '            Deletes: it.',
      '            Stays: the rest.',
      '            Asks first: no',
      '            Can you get it back: No.',
    ].join('\n'));
    const before = t.output().length;
    expect(await runCli(['scan', '--summary', '--json'], env)).toBe(EXIT.ok);
    expect(t.output().slice(before)).not.toMatch(/tool rm|cleanup/);
  });
});

describe('scan sizes a rule could not measure', () => {
  it('shows a lower bound with ≥ and an unknown size as unknown, and passes both on in --json', async () => {
    const t = await testCli();
    const sized = (candidate: { bytes?: number; bytesPartial?: true }) => t.env.rules.map((rule) => (rule.id === 'test/docker'
      ? { ...rule, find: () => Promise.resolve({ status: 'found' as const, candidates: [{ key: 'images', ...candidate, facts: [], blockedBy: [] }] }) }
      : rule));
    expect(await runCli(['scan'], { ...t.env, rules: sized({ bytes: 7_000_000_000, bytesPartial: true }) })).toBe(EXIT.ok);
    expect(t.output()).toMatch(/Docker images +≥ 7\.0 GB/);
    const unknown = await testCli();
    expect(await runCli(['scan'], { ...unknown.env, rules: sized({}) })).toBe(EXIT.ok);
    expect(unknown.output()).toMatch(/Docker images +unknown/);
    const json = await testCli();
    expect(await runCli(['scan', '--json'], { ...json.env, rules: sized({}) })).toBe(EXIT.ok);
    const report = JSON.parse(json.stdout.join('\n')) as { findings: { ruleId: string; bytes: number; partial: boolean; sizeUnknown?: boolean }[] };
    expect(report.findings.find((f) => f.ruleId === 'test/docker')).toMatchObject({ bytes: 0, partial: false, sizeUnknown: true });
  });

  it('marks a Safe item whose size the tool cannot say beforehand in the summary and the plan', async () => {
    const unsized = (t: Awaited<ReturnType<typeof testCli>>) => t.env.rules.map((rule) => (rule.id === 'test/tool'
      ? { ...rule, find: () => Promise.resolve({ status: 'found' as const, candidates: [{ key: 'build-cache', facts: [], blockedBy: [] }] }) }
      : rule));
    const summary = await testCli();
    expect(await runCli(['scan', '--summary', '--json'], { ...summary.env, rules: unsized(summary) })).toBe(EXIT.ok);
    const safe = (JSON.parse(summary.stdout.join('\n')) as { safe: { id: string; bytes: number; sizeUnknown: boolean }[] }).safe;
    expect(safe.find((item) => item.id === 'test/tool:build-cache')).toMatchObject({ bytes: 0, sizeUnknown: true });
    expect(safe.filter((item) => item.id !== 'test/tool:build-cache').every((item) => !item.sizeUnknown)).toBe(true);
    const text = await testCli();
    expect(await runCli(['scan', '--summary'], { ...text.env, rules: unsized(text) })).toBe(EXIT.ok);
    expect(text.output()).toMatch(/unknown +Tool build cache/);
    const plan = await testCli();
    expect(await runCli(['plan', '--safe', '--json'], { ...plan.env, rules: unsized(plan) })).toBe(EXIT.ok);
    const notIncluded = (JSON.parse(plan.stdout.join('\n')) as { notIncluded: { id: string; sizeUnknown: boolean }[] }).notIncluded;
    expect(notIncluded.find((item) => item.id === 'test/tool:build-cache')?.sizeUnknown).toBe(true);
    const planText = await testCli();
    expect(await runCli(['plan', '--safe'], { ...planText.env, rules: unsized(planText) })).toBe(EXIT.ok);
    expect(planText.output()).toMatch(/unknown +Tool build cache/);
  });
});

describe('internal errors (exit 5) output', () => {
  it('prints the error document only with --json, with ~ and no control characters', () => {
    const error = new Error('cannot open /Users/al/x\u001b[2J');
    expect(internalErrorOutput(error, '/Users/al', false)).toEqual({ stdout: null, stderr: 'Mac Cleaner stopped: cannot open ~/x?[2J' });
    const output = internalErrorOutput(error, '/Users/al', true);
    expect(JSON.parse(output.stdout ?? '')).toEqual({ schema: 'mac-cleaner.error', schemaVersion: 1, error: 'cannot open ~/x\u001b[2J' });
    expect(output.stdout).not.toContain('\u001b');
  });
});

describe('number locale', () => {
  it('writes --json in en-US and text in the terminal\'s locale (en-US in tests, vitest.config.ts)', async () => {
    const t = await testCli();
    try {
      setDisplayLocale('de-DE');
      expect(await runCli(['stats', '--json'], t.env)).toBe(EXIT.ok);
      expect(formatNumber(1234.5, { digits: 1 })).toBe('1,234.5');
      setDisplayLocale('de-DE');
      expect(await runCli(['stats'], t.env)).toBe(EXIT.ok);
      // undefined again: the process default, which a real terminal sets from LANG or LC_ALL.
      expect(formatNumber(1234.5, { digits: 1 })).toBe('1,234.5');
    } finally {
      setDisplayLocale(undefined);
    }
  });
});

describe('a link in the plan folder (specs/20261221-122204-data-files-no-links/)', () => {
  it('makes no plan through a linked plan folder, and says where', async () => {
    const t = await testCli();
    t.disk.caches = ['a'];
    const outside = path.join(t.home, 'outside');
    await mkdir(outside);
    await mkdir(path.dirname(path.join(t.home, CLI_PLAN_FOLDER)), { recursive: true });
    await symlink(outside, path.join(t.home, CLI_PLAN_FOLDER));
    expect(await runCli(['plan', '--safe'], t.env)).toBe(EXIT.refused);
    expect(t.stderr.join('\n')).toContain('No plan: ~/Library/Application Support/MacCleaner/cli-plans is a link, or not a plain folder of yours.');
    expect(await readdir(outside)).toEqual([]);
  });

  it('never marks a plan used through a second name another program made meanwhile: nothing is removed', async () => {
    const t = await testCli();
    t.disk.caches = ['a'];
    const plan = await makePlan(t);
    const file = path.join(t.home, CLI_PLAN_FOLDER, `${plan.code}.json`);
    // The scan between the plan's load and its "used" mark takes minutes: another name for the
    // plan file appears meanwhile, as one for a protected file would.
    const scan = t.env.scanContext;
    t.env.scanContext = (thresholds) => {
      void link(file, path.join(t.home, 'second-name.json'));
      return scan(thresholds);
    };
    expect(await runCli(['remove', '--plan', plan.code], t.env)).toBe(EXIT.refused);
    expect(t.stderr.join('\n')).toContain('Nothing was removed: ~/Library/Application Support/MacCleaner/cli-plans/');
    expect(t.stderr.join('\n')).toContain('is a link, or not a plain file of yours');
    expect(t.removal.requests).toEqual([]);
  });

  it('removes nothing when the settings file with the exclusions is a link', async () => {
    const t = await testCli();
    t.disk.caches = ['a'];
    const plan = await makePlan(t);
    const settings = path.join(t.home, APP_SETTINGS_FILE);
    await mkdir(path.dirname(settings), { recursive: true });
    const elsewhere = path.join(t.home, 'other-settings.json');
    await writeFile(elsewhere, JSON.stringify({ exclusions: [] }));
    await symlink(elsewhere, settings);
    expect(await runCli(['remove', '--plan', plan.code], t.env)).toBe(EXIT.refused);
    expect(t.stderr.join('\n')).toContain('your "Never suggest this" choices could not be read');
    expect(t.stderr.join('\n')).toContain('is a link');
    expect(t.removal.requests).toEqual([]);
  });
});
