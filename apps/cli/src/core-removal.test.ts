// The CLI with the real core removal module, on fake homes in the temp folder only.
// eslint-disable-next-line no-restricted-imports -- renames in the temporary fake home only (a change before the move)
import { readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { quarantineRoot, removeFindings, scan } from '@mac-cleaner/core';
import type { CleanupStats, Rule } from '@mac-cleaner/core';
import { writeTree } from '@mac-cleaner/core/testing';
import { describe, expect, it } from 'vitest';

import { runCli } from './cli.ts';
import { coreRemoval } from './core-removal.ts';
import { EXIT } from './env.ts';
import type { PlanV1 } from './plan.ts';
import type { QuarantineListing } from './removal-port.ts';
import { testCli } from './testing/cli-env.ts';
import type { TestCli } from './testing/cli-env.ts';
import { DEFAULT_THRESHOLDS } from './thresholds.ts';

interface Removal {
  runId: string | null;
  aborted?: string;
  moved: { id: string; displayPath: string }[];
  deleted: { id: string; displayPath: string }[];
  skipped: { id: string; reason: string }[];
  undo: string | null;
}

async function withCoreRemoval(): Promise<TestCli> {
  const t = await testCli();
  t.env = { ...t.env, removal: coreRemoval };
  return t;
}

async function json(t: TestCli, argv: string[]): Promise<{ code: number; value: unknown }> {
  t.stdout.length = 0;
  const code = await runCli([...argv, '--json'], t.env);
  const value: unknown = JSON.parse(t.stdout.join('\n'));
  t.stdout.length = 0;
  return { code, value };
}

async function planJson(t: TestCli, argv: string[]): Promise<PlanV1> {
  return (await json(t, argv)).value as PlanV1;
}

async function removalJson(t: TestCli, argv: string[]): Promise<{ code: number; value: Removal }> {
  const { code, value } = await json(t, argv);
  return { code, value: value as Removal };
}

async function listingJson(t: TestCli): Promise<QuarantineListing> {
  return (await json(t, ['quarantine', 'list'])).value as QuarantineListing;
}

async function exists(file: string): Promise<boolean> {
  return stat(file).then(() => true, () => false);
}

describe('remove with the core removal module', () => {
  it('moves the planned folders to quarantine, lists them and restores them', async () => {
    const t = await withCoreRemoval();
    const plan = await planJson(t, ['plan', '--safe']);
    expect(plan.items.map((item) => item.id)).toEqual(['test/cache:cache/a', 'test/cache:cache/b']);

    const { code, value: removal } = await removalJson(t, ['remove', '--plan', plan.code]);
    expect(code).toBe(EXIT.ok);
    expect(removal.moved.map((item) => item.displayPath)).toEqual(['~/cache/a', '~/cache/b']);
    expect(removal.skipped).toEqual([]);
    expect(removal.runId).not.toBeNull();
    expect(removal.undo).toBe(`yarn mac-cleaner restore ${removal.runId!}`);
    expect(await exists(path.join(t.home, 'cache/a'))).toBe(false);
    expect(await exists(path.join(t.home, 'cache/b'))).toBe(false);
    // Waiting and Review items stay where they are.
    expect(await exists(path.join(t.home, 'cache/c/data.bin'))).toBe(true);
    expect(await exists(path.join(t.home, 'old/thing/data.bin'))).toBe(true);
    expect(await readdir(quarantineRoot(t.home))).toEqual([removal.runId]);

    const listing = await listingJson(t);
    expect(listing.runs).toHaveLength(1);
    expect(listing.runs[0]!.items.map((item) => [item.n, item.displayPath, item.state])).toEqual([
      [1, '~/cache/a', 'moved'],
      [2, '~/cache/b', 'moved'],
    ]);

    // One item by number, then the rest of the run.
    expect(await runCli(['restore', removal.runId!, '2'], t.env)).toBe(EXIT.ok);
    expect(await exists(path.join(t.home, 'cache/b/data.bin'))).toBe(true);
    expect(await exists(path.join(t.home, 'cache/a'))).toBe(false);
    expect(await runCli(['restore', removal.runId!], t.env)).toBe(EXIT.ok);
    expect((await readFile(path.join(t.home, 'cache/a/data.bin'))).length).toBe(2_000_000);
    expect(t.output()).toContain('Restored 1 items');
    expect(t.output()).not.toContain(t.home);
  });

  it('never restores into a folder macOS protects: it skips the item with a reason that sends the user to the app (review NIT-5)', async () => {
    const t = await withCoreRemoval();
    // A run with one folder from ~/Documents/proj (protected); the command line cannot ask.
    await writeTree(t.home, { 'Documents/proj/.keep': '' });
    const runId = '20261221-170000Z-docs01';
    const run = path.join(quarantineRoot(t.home), runId);
    await writeTree(run, { 'items/1/data.bin': 'stored' });
    const stats = await stat(path.join(run, 'items/1'));
    await writeFile(path.join(run, 'manifest.json'), JSON.stringify({
      version: 1,
      runId,
      createdAt: '2026-12-21T17:00:00.000Z',
      purgeAfter: '2099-01-01T00:00:00.000Z',
      mode: 'quarantine',
      items: [{
        n: 1,
        findingId: 'project-artifacts/node-modules:proj',
        ruleId: 'project-artifacts/node-modules',
        ruleVersion: 1,
        list: 'review',
        title: 'node_modules',
        originalPath: path.join(t.home, 'Documents/proj/node_modules'),
        kind: 'folder',
        bytes: 4096,
        device: stats.dev,
        inode: stats.ino,
        state: 'moved',
        origin: 'removal',
      }],
    }));
    t.stdout.length = 0;
    expect(await runCli(['restore', runId], t.env)).toBe(EXIT.refused);
    expect(t.output()).toContain('It goes back into a folder macOS protects (~/Documents/proj/node_modules); restore it in the app, which asks you first');
    expect(await exists(path.join(t.home, 'Documents/proj/node_modules'))).toBe(false);
    expect(await exists(path.join(run, 'items/1/data.bin'))).toBe(true);
  });

  it('skips an item whose original place is taken and moves nothing', async () => {
    const t = await withCoreRemoval();
    const plan = await planJson(t, ['plan', '--safe', '--exclude', 'test/cache:cache/b']);
    const { value: removal } = await removalJson(t, ['remove', '--plan', plan.code]);
    // The tool recreated its cache in the meantime.
    await writeTree(t.home, { 'cache/a/recreated.bin': 'new cache' });
    t.stdout.length = 0;
    expect(await runCli(['restore', removal.runId!], t.env)).toBe(EXIT.refused);
    const text = t.output();
    expect(text).toContain('Nothing was restored.');
    expect(text).toContain('~/cache/a: Something now stands at its original place (~/cache/a); move it away, then restore again.');
    expect(text).not.toContain('recreated in the meantime');
    expect(text).not.toContain(t.home);
    expect(await readdir(path.join(t.home, 'cache/a'))).toEqual(['recreated.bin']);
    expect(await readdir(path.join(quarantineRoot(t.home), removal.runId!, 'items'))).toEqual(['1']);
    const restore = (await json(t, ['restore', removal.runId!])).value as { replaced: unknown[] };
    expect(restore.replaced).toEqual([]);
  });

  it('changes nothing when the undo command runs a second time', async () => {
    const t = await withCoreRemoval();
    const plan = await planJson(t, ['plan', '--safe']);
    const { value: removal } = await removalJson(t, ['remove', '--plan', plan.code]);
    expect(await runCli(['restore', removal.runId!], t.env)).toBe(EXIT.ok);
    const first = await stat(path.join(t.home, 'cache/a'));
    t.stdout.length = 0;
    expect(await runCli(['restore', removal.runId!], t.env)).toBe(EXIT.ok);
    expect(t.output()).toContain('Nothing was restored.');
    expect(t.output()).not.toContain('Not restored');
    expect((await stat(path.join(t.home, 'cache/a'))).ino).toBe(first.ino);
    expect(await exists(path.join(t.home, 'cache/b/data.bin'))).toBe(true);
  });

  it('purges only quarantined Safe items whose retention is over', async () => {
    const t = await withCoreRemoval();
    const plan = await planJson(t, ['plan', '--safe', '--exclude', 'test/cache:cache/b']);
    const { value: removal } = await removalJson(t, ['remove', '--plan', plan.code]);
    const stored = path.join(quarantineRoot(t.home), removal.runId!, 'items', '1');

    const early = await json(t, ['quarantine', 'purge', '--expired']);
    expect(early.code).toBe(EXIT.ok);
    expect((early.value as { purged: unknown[] }).purged).toEqual([]);
    expect(await exists(stored)).toBe(true);

    const later = { ...t.env, now: () => new Date(t.env.now().getTime() + 31 * 86_400_000) };
    expect(await runCli(['quarantine', 'purge', '--expired'], later)).toBe(EXIT.ok);
    expect(t.output()).toMatch(/Deleted for good 1 items, \S+ \S+:/);
    expect(t.output()).toContain('~/cache/a');
    expect(t.output()).not.toContain(t.home);
    expect(await exists(stored)).toBe(false);
    expect((await listingJson(t)).runs[0]!.items[0]!.state).toBe('purged');
  });

  it('reports each purged copy with its own size when a cache was removed in two runs', async () => {
    const t = await withCoreRemoval();
    const first = await planJson(t, ['plan', '--safe', '--exclude', 'test/cache:cache/b']);
    expect((await removalJson(t, ['remove', '--plan', first.code])).code).toBe(EXIT.ok);
    // The tool rebuilds a much smaller cache, which is removed again ten days later.
    await writeTree(t.home, { 'cache/a/data.bin': 100_000 });
    t.advance(10 * 86_400_000);
    const second = await planJson(t, ['plan', '--safe', '--exclude', 'test/cache:cache/b']);
    expect((await removalJson(t, ['remove', '--plan', second.code])).code).toBe(EXIT.ok);

    // Only the first run has expired: its 2 MB copy is what goes, not the second run's 100 kB.
    t.advance(21 * 86_400_000);
    const purge = (await json(t, ['quarantine', 'purge', '--expired'])).value as { purged: { bytes: number }[]; purgedBytes: number };
    expect(purge.purged).toHaveLength(1);
    expect(purge.purgedBytes).toBeGreaterThanOrEqual(2_000_000);
  });

  it('prints what moved and how to undo it', async () => {
    const t = await withCoreRemoval();
    const plan = await planJson(t, ['plan', '--safe', '--exclude', 'test/cache:cache/b']);
    expect(await runCli(['remove', '--plan', plan.code], t.env)).toBe(EXIT.ok);
    const text = t.output();
    expect(text).toMatch(/Moved to quarantine \(restorable for 30 days\) · 1 items/);
    expect(text).toMatch(/Undo: yarn mac-cleaner restore \S+/);
    expect(text).not.toContain(t.home);
  });

  it('warns before deleting for good', async () => {
    const t = await withCoreRemoval();
    expect(await runCli(['plan', '--safe', '--permanent'], t.env)).toBe(EXIT.ok);
    const text = t.output();
    expect(text).toMatch(/Removal plan, DELETE FOR GOOD · 2 items/);
    expect(text).toContain('this cannot be undone');
    expect(text).not.toContain('restorable');
  });

  it('deletes for good only with a permanent plan', async () => {
    const t = await withCoreRemoval();
    const plan = await planJson(t, ['plan', '--safe', '--permanent']);
    expect(plan.mode).toBe('permanent');
    expect(plan.retentionDays).toBeNull();
    const { value: removal } = await removalJson(t, ['remove', '--plan', plan.code]);
    expect(removal.deleted.map((item) => item.displayPath)).toEqual(['~/cache/a', '~/cache/b']);
    expect(removal.moved).toEqual([]);
    expect(removal.undo).toBeNull();
    expect(await exists(path.join(t.home, 'cache/a'))).toBe(false);
    const listing = await listingJson(t);
    expect(listing.runs[0]!.items.map((item) => item.state)).toEqual(['purged', 'purged']);
  });

  it('skips a folder with open files and says why', async () => {
    const t = await withCoreRemoval();
    const plan = await planJson(t, ['plan', '--safe']);
    t.disk.openFiles = ['cache/a/data.bin'];
    const { value: removal } = await removalJson(t, ['remove', '--plan', plan.code]);
    expect(removal.moved.map((item) => item.id)).toEqual(['test/cache:cache/b']);
    expect(removal.skipped).toEqual([{
      id: 'test/cache:cache/a',
      displayPath: '~/cache/a',
      reason: 'A program has files open inside it; quit it first',
    }]);
    expect(await exists(path.join(t.home, 'cache/a/data.bin'))).toBe(true);
  });

  it('prints an item skipped right before its move without the "failed:" prefix', async () => {
    const t = await withCoreRemoval();
    const plan = await planJson(t, ['plan', '--safe', '--exclude', 'test/cache:cache/b']);
    // The open-files snapshot is the last step before the move: the folder is replaced in that instant.
    const scanContext = t.env.scanContext;
    t.env = {
      ...t.env,
      scanContext: (thresholds) => {
        const ctx = scanContext(thresholds);
        const openFiles = async (): Promise<string[]> => {
          await rename(path.join(t.home, 'cache/a'), path.join(t.home, 'cache/a-old'));
          await writeTree(t.home, { 'cache/a/new.bin': 'made in the meantime' });
          return [];
        };
        return { ...ctx, system: { ...ctx.system, openFiles } };
      },
    };
    expect(await runCli(['remove', '--plan', plan.code], t.env)).toBe(EXIT.ok);
    const text = t.output();
    expect(text).toContain('~/cache/a: It changed since the scan; scan again');
    expect(text).not.toContain('failed:');
    expect(await exists(path.join(t.home, 'cache/a/new.bin'))).toBe(true);
  });

  it('removes nothing when open files cannot be listed', async () => {
    const t = await withCoreRemoval();
    const plan = await planJson(t, ['plan', '--safe']);
    t.disk.openFiles = null;
    expect(await runCli(['remove', '--plan', plan.code], t.env)).toBe(EXIT.refused);
    expect(t.output()).toMatch(/Nothing was removed: Could not list the files programs have open/);
    expect(await exists(path.join(t.home, 'cache/a/data.bin'))).toBe(true);
    expect(await exists(path.join(t.home, 'cache/b/data.bin'))).toBe(true);
  });

  it('reports the space freed, held and restored with stats', async () => {
    const t = await withCoreRemoval();
    const empty = (await json(t, ['stats'])).value as CleanupStats & { schema: string };
    expect(empty.schema).toBe('mac-cleaner.stats');
    expect(empty.freed.allTime).toEqual({ bytes: 0, items: 0 });

    const permanent = await planJson(t, ['plan', '--safe', '--permanent', '--exclude', 'test/cache:cache/b']);
    const { value: deleted } = await removalJson(t, ['remove', '--plan', permanent.code]);
    const quarantine = await planJson(t, ['plan', '--safe']);
    const { value: moved } = await removalJson(t, ['remove', '--plan', quarantine.code]);
    expect(deleted.deleted).toHaveLength(1);
    expect(moved.moved).toHaveLength(1);

    const stats = (await json(t, ['stats'])).value as CleanupStats;
    const plannedBytes = (plan: PlanV1, id: string): number => plan.items.find((i) => i.id === id)!.bytes;
    expect(stats.freed.allTime).toEqual({ bytes: plannedBytes(permanent, 'test/cache:cache/a'), items: 1 });
    expect(stats.held).toEqual({ bytes: plannedBytes(quarantine, 'test/cache:cache/b'), items: 1 });
    expect(stats.byCategory.map((c) => c.category)).toEqual(['test']);

    expect(await runCli(['restore', moved.runId!], t.env)).toBe(EXIT.ok);
    t.stdout.length = 0;
    expect(await runCli(['stats'], t.env)).toBe(EXIT.ok);
    const text = t.output();
    expect(text).toMatch(/^Deleted: \S+ \S+ in 1 items/m);
    expect(text).toMatch(/^Held in quarantine: 0 bytes in 0 items/m);
    expect(text).toMatch(/^Restored, not counted: .* in 1 items/m);
    expect(text).not.toContain(t.home);
    expect(await runCli(['stats', 'extra'], t.env)).toBe(EXIT.usage);
  });

  it('lists a project\'s folders removed in the app as one group, and restores them by its ID', async () => {
    const t = await withCoreRemoval();
    await writeTree(t.home, { 'proj/node_modules/x.bin': 1000, 'proj/packages/a/node_modules/y.bin': 1000 });
    // As the app removes them: a Needs review rule whose candidates share a group.
    const rule: Rule = {
      id: 'test/modules',
      version: 1,
      list: 'review',
      title: 'node_modules',
      why: 'w',
      after: 'a',
      sources: [],
      evidence: 'e',
      action: { kind: 'quarantine' },
      roots: (ctx) => [path.join(ctx.home, 'proj')],
      find: (ctx) => Promise.resolve({
        status: 'found',
        candidates: ['node_modules', 'packages/a/node_modules'].map((rel) => ({
          key: `proj/${rel}`,
          path: path.join(ctx.home, 'proj', rel),
          facts: [],
          blockedBy: [],
          group: { key: 'proj', title: 'node_modules of proj', path: path.join(ctx.home, 'proj') },
        })),
      }),
    };
    const report = await scan([rule], t.env.scanContext(DEFAULT_THRESHOLDS));
    const ids = report.findings.map((f) => f.id);
    const removed = await removeFindings(
      { ctx: t.env.scanContext(DEFAULT_THRESHOLDS), rules: [rule], report },
      { findingIds: ids, mode: 'quarantine', confirmation: { typed: 'delete', acknowledged: ids } },
    );
    const runId = removed.runId!;

    const listing = await listingJson(t);
    const group = { id: 'test/modules#proj', title: 'node_modules of proj', displayPath: '~/proj' };
    expect(listing.runs[0]!.items.map((item) => item.group)).toEqual([group, group]);
    expect(await runCli(['quarantine', 'list'], t.env)).toBe(EXIT.ok);
    const text = t.output();
    expect(text).toMatch(new RegExp(`Run ${runId} .* 1 items \\(2 folders and files\\)`));
    expect(text).toMatch(/node_modules of proj · 2 folders {2}~\/proj/);
    expect(text).toMatch(/ {4}packages\/a\/node_modules/);
    expect(text).toContain(`restore all of them: yarn mac-cleaner restore ${runId} test/modules#proj`);
    expect(text).not.toContain(t.home);

    expect(await runCli(['restore', runId, 'test/modules#proj'], t.env)).toBe(EXIT.ok);
    expect(await exists(path.join(t.home, 'proj/node_modules/x.bin'))).toBe(true);
    expect(await exists(path.join(t.home, 'proj/packages/a/node_modules/y.bin'))).toBe(true);
    expect(t.output()).toContain('Restored 2 items');
  });

  it('says so when a run does not exist', async () => {
    const t = await withCoreRemoval();
    expect(await runCli(['restore', '20261127-120000Z-abcdef'], t.env)).toBe(EXIT.refused);
    expect(t.output()).toContain('There is no quarantine run with this ID');
    expect(await runCli(['quarantine', 'list'], t.env)).toBe(EXIT.ok);
    expect(t.output()).toContain('Nothing is in quarantine.');
  });
});
