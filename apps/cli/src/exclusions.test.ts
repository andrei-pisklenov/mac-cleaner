import { chmod } from 'node:fs/promises';
import path from 'node:path';

import { APP_SETTINGS_FILE } from '@mac-cleaner/core';
import { writeTree } from '@mac-cleaner/core/testing';
import { describe, expect, it } from 'vitest';

import { runCli } from './cli.ts';
import { EXIT } from './env.ts';
import type { PlanV1 } from './plan.ts';
import type { SummaryV1 } from './summary.ts';
import { testCli } from './testing/cli-env.ts';
import type { TestCli } from './testing/cli-env.ts';

function exclusion(kind: string, id: string, ruleId: string): Record<string, unknown> {
  return { kind, id, ruleId, title: id, ruleTitle: ruleId, displayPath: null, addedAt: '2026-12-01T10:00:00.000Z' };
}

/** Writes the app's settings file in the fake home, as the app's Settings would. */
async function exclude(t: TestCli, ...entries: Record<string, unknown>[]): Promise<void> {
  await writeTree(t.home, { [APP_SETTINGS_FILE]: JSON.stringify({ retentionDays: 30, exclusions: entries }) });
}

async function jsonOf<T>(t: TestCli, argv: string[], exit: number = EXIT.ok): Promise<T> {
  t.stdout.length = 0;
  expect(await runCli(argv, t.env)).toBe(exit);
  const value = JSON.parse(t.stdout.join('\n')) as T;
  t.stdout.length = 0;
  return value;
}

describe('exclusions in the command line', () => {
  it('hides excluded items from the summary and counts them', async () => {
    const t = await testCli();
    await exclude(t, exclusion('finding', 'test/cache:cache/a', 'test/cache'));
    const summary = await jsonOf<SummaryV1>(t, ['scan', '--summary', '--json']);
    expect(summary.safe.map((i) => i.id)).not.toContain('test/cache:cache/a');
    expect(summary.totals.hidden).toMatchObject({ items: 1, error: null });
    expect(summary.totals.hidden.bytes).toBeGreaterThanOrEqual(2_000_000);
    t.stdout.length = 0;
    await runCli(['scan', '--summary'], t.env);
    expect(t.output()).toMatch(/Hidden by you\s+1 items/);
  });

  it('hides a whole rule from the full scan and lists its IDs', async () => {
    const t = await testCli();
    await exclude(t, exclusion('rule', 'test/review', 'test/review'));
    const report = await jsonOf<{ findings: { ruleId: string }[]; hidden: { items: number; ids: string[] } }>(t, ['scan', '--json']);
    expect(report.findings.some((f) => f.ruleId === 'test/review')).toBe(false);
    expect(report.hidden.ids).toEqual(['test/review:old/thing']);
  });

  it('never plans an excluded item, and accepts --exclude for it', async () => {
    const t = await testCli();
    await exclude(t, exclusion('finding', 'test/cache:cache/a', 'test/cache'));
    const plan = await jsonOf<PlanV1>(t, ['plan', '--safe', '--json', '--exclude', 'test/cache:cache/a']);
    expect(plan.items.map((i) => i.id)).toEqual(['test/cache:cache/b']);
  });

  it('skips a planned item that was excluded after the plan, and removes the rest', async () => {
    const t = await testCli();
    const plan = await jsonOf<PlanV1>(t, ['plan', '--safe', '--json']);
    expect(plan.items).toHaveLength(2);
    await exclude(t, exclusion('finding', 'test/cache:cache/a', 'test/cache'));
    const result = await jsonOf<{ skipped: { id: string; reason: string }[] }>(t, ['remove', '--plan', plan.code, '--json']);
    expect(result.skipped).toEqual([expect.objectContaining({ id: 'test/cache:cache/a', reason: expect.stringContaining('never') as unknown })]);
    expect(t.removal.requests.flatMap((r) => r.ids)).toEqual(['test/cache:cache/b']);
  });

  it('plans nothing when the exclusions cannot be read', async () => {
    const t = await testCli();
    await writeTree(t.home, { [APP_SETTINGS_FILE]: '{ broken' });
    expect(await runCli(['plan', '--safe'], t.env)).toBe(EXIT.refused);
    expect(t.output()).toContain('could not be read');
    t.stderr.length = 0;
    const summary = await jsonOf<SummaryV1>(t, ['scan', '--summary', '--json']);
    expect(summary.totals.hidden.error).toContain('not valid JSON');
  });

  it('lists them, and says where to change them', async () => {
    const t = await testCli();
    expect(await runCli(['exclusions', 'list'], t.env)).toBe(EXIT.ok);
    expect(t.output()).toContain('have not excluded anything');
    await exclude(t, exclusion('rule', 'test/review', 'test/review'), { ...exclusion('group', 'g#p', 'test/cache'), displayPath: '~/p' });
    const listed = await jsonOf<{ exclusions: { id: string }[]; error: null }>(t, ['exclusions', 'list', '--json']);
    expect(listed.exclusions.map((e) => e.id)).toEqual(['test/review', 'g#p']);
    expect(await runCli(['exclusions', 'add', 'x'], t.env)).toBe(EXIT.usage);
    await chmod(path.join(t.home, APP_SETTINGS_FILE), 0o000);
    try {
      expect(await runCli(['exclusions', 'list'], t.env)).toBe(EXIT.refused);
    } finally {
      await chmod(path.join(t.home, APP_SETTINGS_FILE), 0o600);
    }
  });
});
