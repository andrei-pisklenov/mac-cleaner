import { mkdir, readdir, readFile, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { CLI_PLAN_FOLDER, scan } from '@mac-cleaner/core';
import { makeTempDir, writeTree } from '@mac-cleaner/core/testing';
import { describe, expect, it } from 'vitest';

import {
  buildPlan,
  checkPlanAgainstScan,
  normalizeCode,
  PLAN_LIFETIME_MS,
  planCode,
  planRefusal,
  PlanStore,
} from './plan.ts';
import type { PlanV1 } from './plan.ts';
import { testCli } from './testing/cli-env.ts';
import { DEFAULT_THRESHOLDS } from './thresholds.ts';

const SCANNED = '2026-11-27T12:00:00.000Z';

describe('planCode', () => {
  const input = {
    scannedAt: SCANNED,
    createdAt: '2026-11-27T12:01:00.000Z',
    rulesVersion: 3,
    mode: 'quarantine' as const,
    ...DEFAULT_THRESHOLDS,
    items: [{ id: 'a:x', bytes: 100 }, { id: 'b:y', bytes: 200 }],
  };

  it('is short, readable and the same for the same input', () => {
    const code = planCode(input);
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(planCode({ ...input })).toBe(code);
    expect(planCode({ ...input, items: [...input.items].reverse() })).toBe(code);
  });

  it('changes when an ID, a size, the scan time, the plan time, the rules, the mode or a threshold change', () => {
    const code = planCode(input);
    expect(planCode({ ...input, items: [{ id: 'a:x', bytes: 101 }, { id: 'b:y', bytes: 200 }] })).not.toBe(code);
    expect(planCode({ ...input, items: [{ id: 'a:z', bytes: 100 }, { id: 'b:y', bytes: 200 }] })).not.toBe(code);
    expect(planCode({ ...input, items: input.items.slice(0, 1) })).not.toBe(code);
    expect(planCode({ ...input, scannedAt: '2026-11-27T12:00:00.001Z' })).not.toBe(code);
    expect(planCode({ ...input, createdAt: '2026-11-27T12:30:00.000Z' })).not.toBe(code);
    expect(planCode({ ...input, rulesVersion: 4 })).not.toBe(code);
    expect(planCode({ ...input, mode: 'permanent' })).not.toBe(code);
    expect(planCode({ ...input, staleProjectDays: 90 })).not.toBe(code);
    expect(planCode({ ...input, staleWorktreeDays: 30 })).not.toBe(code);
  });
});

describe('normalizeCode', () => {
  it('accepts the code as people type it', () => {
    expect(normalizeCode('9b0m-g8ef')).toBe('9B0M-G8EF');
    expect(normalizeCode('9B0MG8EF')).toBe('9B0M-G8EF');
    expect(normalizeCode(' 9B0M G8EF ')).toBe('9B0M-G8EF');
    expect(normalizeCode('9B0M-G8Eo')).toBe('9B0M-G8E0');
  });

  it('rejects anything that is not a code, so it can never name another file', () => {
    expect(normalizeCode('../../x')).toBeNull();
    expect(normalizeCode('ABCD-EFG')).toBeNull();
    expect(normalizeCode('ABCD-EFGU')).toBeNull();
    expect(normalizeCode('')).toBeNull();
  });
});

async function planAndReport(): Promise<{ plan: PlanV1; t: Awaited<ReturnType<typeof testCli>> }> {
  const t = await testCli();
  const report = await scan(t.env.rules, t.env.scanContext(DEFAULT_THRESHOLDS));
  const result = buildPlan(report, { home: t.home, now: t.env.now(), rulesVersion: 3, exclude: [], mode: 'quarantine', thresholds: DEFAULT_THRESHOLDS });
  if (!result.ok) {
    throw new Error(result.error);
  }
  return { plan: result.plan, t };
}

describe('buildPlan', () => {
  it('takes only the ready Safe items that move to quarantine, largest first', async () => {
    const { plan, t } = await planAndReport();
    expect(plan.items.map((item) => item.id)).toEqual(['test/cache:cache/a', 'test/cache:cache/b']);
    expect(plan.items[0]!.path).toBe('~/cache/a');
    expect(plan.totalBytes).toBe(plan.items[0]!.bytes + plan.items[1]!.bytes);
    expect(plan.notIncluded.map((item) => [item.id, item.reason])).toEqual([
      ['test/tool:build-cache', expect.stringMatching(/its own tool deletes it/)],
      ['test/cache:cache/c', 'waits because App c is running; quit it first'],
    ]);
    expect(plan.code).toBe(planCode(plan));
    expect(Date.parse(plan.expiresAt) - Date.parse(plan.createdAt)).toBe(PLAN_LIFETIME_MS);
    expect(JSON.stringify(plan)).not.toContain(t.home);
  });

  it('leaves out excluded items and refuses an unknown ID', async () => {
    const t = await testCli();
    const report = await scan(t.env.rules, t.env.scanContext(DEFAULT_THRESHOLDS));
    const options = { home: t.home, now: t.env.now(), rulesVersion: 3, mode: 'quarantine' as const, thresholds: DEFAULT_THRESHOLDS };
    const result = buildPlan(report, { ...options, exclude: ['test/cache:cache/a'] });
    expect(result.ok && result.plan.items.map((item) => item.id)).toEqual(['test/cache:cache/b']);
    expect(buildPlan(report, { ...options, exclude: ['nope'] })).toEqual({
      ok: false,
      error: 'Not a Safe item in this scan: nope',
    });
    // Needs review items are not Safe items, so they cannot be named either.
    expect(buildPlan(report, { ...options, exclude: ['test/review:old/thing'] }).ok).toBe(false);
  });

  it('never takes an item of a custom rule, even one marked Safe', async () => {
    const t = await testCli();
    const report = await scan(t.env.rules, t.env.scanContext(DEFAULT_THRESHOLDS));
    const options = { home: t.home, now: t.env.now(), rulesVersion: 3, mode: 'quarantine' as const, thresholds: DEFAULT_THRESHOLDS };
    const forged = { ...report, findings: report.findings.map((f) => (f.id === 'test/cache:cache/a' ? { ...f, origin: 'custom' as const } : f)) };
    const result = buildPlan(forged, { ...options, exclude: [] });
    expect(result.ok && result.plan.items.map((item) => item.id)).toEqual(['test/cache:cache/b']);
  });
});

describe('planRefusal', () => {
  it('accepts a fresh plan and refuses it after 15 minutes', async () => {
    const { plan } = await planAndReport();
    const created = Date.parse(plan.createdAt);
    expect(planRefusal(plan, { now: new Date(created + PLAN_LIFETIME_MS), rulesVersion: 3 })).toBeNull();
    expect(planRefusal(plan, { now: new Date(created + PLAN_LIFETIME_MS + 1), rulesVersion: 3 }))
      .toMatch(/expired/);
  });

  it('refuses a plan from the future, a used plan, a changed plan and changed rules', async () => {
    const { plan } = await planAndReport();
    const now = new Date(plan.createdAt);
    expect(planRefusal(plan, { now: new Date(now.getTime() - 1), rulesVersion: 3 })).toMatch(/creation time/);
    expect(planRefusal({ ...plan, usedAt: plan.createdAt }, { now, rulesVersion: 3 })).toMatch(/already used/);
    const grown = { ...plan, items: plan.items.map((item) => ({ ...item, bytes: item.bytes * 10 })) };
    expect(planRefusal(grown, { now, rulesVersion: 3 })).toMatch(/changed after it was made/);
    const added = { ...plan, items: [...plan.items, { ...plan.items[0]!, id: 'test/cache:cache/x' }] };
    expect(planRefusal(added, { now, rulesVersion: 3 })).toMatch(/changed after it was made/);
    expect(planRefusal(plan, { now, rulesVersion: 4 })).toMatch(/rules changed/);
    // Moving the creation time to dodge the 15 minutes, or the rules version, breaks the code.
    const later = new Date(now.getTime() + PLAN_LIFETIME_MS * 2);
    expect(planRefusal({ ...plan, createdAt: later.toISOString() }, { now: later, rulesVersion: 3 }))
      .toMatch(/changed after it was made/);
    expect(planRefusal({ ...plan, rulesVersion: 4 }, { now, rulesVersion: 4 })).toMatch(/changed after it was made/);
    expect(planRefusal({ ...plan, mode: 'permanent' }, { now, rulesVersion: 3 })).toMatch(/changed after it was made/);
  });
});

describe('checkPlanAgainstScan', () => {
  it('passes the planned IDs when nothing changed', async () => {
    const { plan, t } = await planAndReport();
    const fresh = await scan(t.env.rules, t.env.scanContext(DEFAULT_THRESHOLDS));
    expect(checkPlanAgainstScan(plan, fresh, t.home)).toEqual({
      ok: true,
      ids: ['test/cache:cache/a', 'test/cache:cache/b'],
      skipped: [],
    });
  });

  it('accepts a small size change and skips an item that grew beyond the tolerance', async () => {
    const { plan, t } = await planAndReport();
    await writeTree(t.home, { 'cache/a/more.bin': 100_000, 'cache/b/more.bin': 11_000_000 });
    const fresh = await scan(t.env.rules, t.env.scanContext(DEFAULT_THRESHOLDS));
    const check = checkPlanAgainstScan(plan, fresh, t.home);
    expect(check.ok && check.ids).toEqual(['test/cache:cache/a']);
    const skipped = check.ok ? check.skipped : [];
    expect(skipped.map((item) => [item.id, item.displayPath])).toEqual([['test/cache:cache/b', '~/cache/b']]);
    expect(skipped[0]?.reason).toMatch(/size changed from .* to .* since the plan/);
  });

  it('skips an item that waits now', async () => {
    const { plan, t } = await planAndReport();
    t.disk.busy.add('a');
    const fresh = await scan(t.env.rules, t.env.scanContext(DEFAULT_THRESHOLDS));
    const check = checkPlanAgainstScan(plan, fresh, t.home);
    expect(check.ok && check.ids).toEqual(['test/cache:cache/b']);
    expect(check.ok && check.skipped[0]?.reason).toBe('waits because App a is running; quit it first');
  });

  it('refuses the whole plan when an item is gone or its rule changed', async () => {
    const { plan, t } = await planAndReport();
    t.disk.caches = ['a', 'c'];
    const gone = checkPlanAgainstScan(plan, await scan(t.env.rules, t.env.scanContext(DEFAULT_THRESHOLDS)), t.home);
    expect(gone.ok).toBe(false);
    expect(!gone.ok && gone.error).toMatch(/Cache b \(~\/cache\/b\) is no longer found/);

    t.disk.caches = ['a', 'b', 'c'];
    t.disk.cacheRuleVersion = 2;
    const changed = checkPlanAgainstScan(plan, await scan(t.env.rules, t.env.scanContext(DEFAULT_THRESHOLDS)), t.home);
    expect(changed.ok).toBe(false);
    expect(!changed.ok && changed.error).toMatch(/no longer the same item/);
  });

  it('refuses the whole plan when it names a Needs review item, a report item or a tool command, even in a full scan', async () => {
    const { plan, t } = await planAndReport();
    const fresh = await scan(t.env.rules, t.env.scanContext(DEFAULT_THRESHOLDS));
    for (const id of ['test/review:old/thing', 'test/docker:images', 'test/tool:build-cache']) {
      const finding = fresh.findings.find((f) => f.id === id)!;
      const { title, bytes, ruleId, ruleVersion } = finding;
      const item = { id, title, path: null, bytes, ruleId, ruleVersion };
      const check = checkPlanAgainstScan({ ...plan, items: [item] }, fresh, t.home);
      expect(!check.ok && check.error).toMatch(/is no longer the same item/);
    }
  });

  it('refuses the whole plan when a planned item now comes from a custom rule, as buildPlan never plans one', async () => {
    const { plan, t } = await planAndReport();
    const fresh = await scan(t.env.rules, t.env.scanContext(DEFAULT_THRESHOLDS));
    const forged = { ...fresh, findings: fresh.findings.map((f) => (f.id === 'test/cache:cache/a' ? { ...f, origin: 'custom' as const } : f)) };
    const check = checkPlanAgainstScan(plan, forged, t.home);
    expect(!check.ok && check.error).toMatch(/Cache a \(~\/cache\/a\) is no longer the same item/);
  });
});

describe('PlanStore and a planted link (specs/20261221-122204-data-files-no-links/)', () => {
  interface Planted { store: PlanStore; plan: PlanV1; target: string }

  async function storeWithLink(name: (code: string) => string): Promise<Planted> {
    const { plan } = await planAndReport();
    const home = await makeTempDir();
    const folder = path.join(home, CLI_PLAN_FOLDER);
    await mkdir(folder, { recursive: true });
    const target = path.join(home, 'protected.db');
    await writeFile(target, JSON.stringify(plan));
    await symlink(target, path.join(folder, name(plan.code)));
    return { store: new PlanStore(folder), plan, target };
  }

  it('never writes a plan through a link at its file (save and markUsed are refused)', async () => {
    const { store, plan, target } = await storeWithLink((code) => `${code}.json`);
    const before = await readFile(target, 'utf8');
    await expect(store.save(plan)).rejects.toThrow('is a link, or not a plain file of yours');
    await expect(store.markUsed(plan, new Date())).rejects.toThrow('is a link');
    expect(await readFile(target, 'utf8')).toBe(before);
  });

  it('reads a plan file that is a link as damaged, even when it holds a valid plan', async () => {
    const { store, plan } = await storeWithLink((code) => `${code}.json`);
    expect(await store.load(plan.code)).toEqual({ status: 'damaged' });
  });

  it('never claims a plan through a linked plan folder', async () => {
    const { plan } = await planAndReport();
    const home = await makeTempDir();
    const outside = path.join(home, 'outside');
    await mkdir(outside);
    await mkdir(path.dirname(path.join(home, CLI_PLAN_FOLDER)), { recursive: true });
    await symlink(outside, path.join(home, CLI_PLAN_FOLDER));
    await expect(PlanStore.forHome(home).claim(plan.code, new Date())).rejects.toThrow('cli-plans is a link');
    expect(await readdir(outside)).toEqual([]);
  });

  it('counts a link at the "used" mark as claimed, and writes nothing through it', async () => {
    const { store, plan, target } = await storeWithLink((code) => `${code}.used`);
    const before = await readFile(target, 'utf8');
    expect(await store.claim(plan.code, new Date())).toBe(false);
    expect(await readFile(target, 'utf8')).toBe(before);
  });
});
