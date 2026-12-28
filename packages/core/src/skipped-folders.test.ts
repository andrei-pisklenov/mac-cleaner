// What a scan makes of folders macOS never answers for, with reads that never settle instead of real
// blocked ones (those are in scan-process/scan-process.test.ts).
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { endReadLimits, lstat, readSession, startReadLimits } from './reads.ts';
import { testContext } from './rules/test-context.ts';
import type { Rule, RuleOutcome } from './rules/types.ts';
import { reportSkippedFolders, scan } from './scanner.ts';
import { writeTree } from './testing/fixture.ts';

afterEach(endReadLimits);

const LIMITS = { noticeMs: 20, limitMs: 60, budgetMs: 10_000, lateLimitMs: 20 };

function rule(id: string, find: Rule['find']): Rule {
  return {
    id,
    version: 1,
    list: 'safe',
    title: id,
    why: '',
    after: '',
    sources: [],
    evidence: '',
    action: { kind: 'quarantine' },
    roots: (ctx) => [path.join(ctx.home, 'cache')],
    find,
  };
}

/** A look at `folder` that never answers and is taken for "not there", as many rules do. */
async function looksEmpty(folder: string): Promise<boolean> {
  try {
    await readSession()?.run(folder, () => new Promise<never>(() => undefined));
    return false;
  } catch {
    return true;
  }
}

describe('rules that meet a skipped folder', () => {
  it('are not checked, whether they would offer something or say that nothing is there', async () => {
    const ctx = await testContext();
    await writeTree(ctx.home, { 'cache/a/x': 5000, 'cache/b/x': 5000 });
    const stuck = path.join(ctx.home, 'apps');
    const offer = (name: string): RuleOutcome => ({
      status: 'found',
      candidates: [{ key: name, path: path.join(ctx.home, 'cache', name), facts: [], blockedBy: [] }],
    });
    startReadLimits({ threads: 16, limits: LIMITS });
    const report = await scan([
      rule('unused-app', async () => (await looksEmpty(stuck) ? offer('a') : { status: 'none', reason: 'used' })),
      rule('empty', async () => (await looksEmpty(stuck) ? { status: 'none', reason: 'nothing' } : offer('a'))),
      rule('other', async () => {
        await lstat(path.join(ctx.home, 'cache'));
        return offer('b');
      }),
    ], ctx);
    reportSkippedFolders(report, ctx);
    expect(report.findings.map((f) => f.ruleId)).toEqual(['other']);
    expect(report.nothingFound).toEqual([]);
    expect(report.notChecked.map((p) => p.ruleId)).toEqual(['unused-app', 'empty', 'skipped-folder']);
    expect(report.notChecked.at(-1)?.message).toMatch(/^~\/apps: macOS did not answer/);
  });

  it('drops an item that lies in, or holds, a folder skipped after the item was measured', async () => {
    const ctx = await testContext();
    await writeTree(ctx.home, { 'cache/a/x': 5000 });
    startReadLimits({ threads: 16, limits: LIMITS });
    const report = await scan([rule('early', () => Promise.resolve({
      status: 'found',
      candidates: [{ key: 'a', path: path.join(ctx.home, 'cache', 'a'), facts: [], blockedBy: [] }],
    }))], ctx);
    expect(report.findings).toHaveLength(1);
    readSession()?.skip(path.join(ctx.home, 'cache', 'a', 'deep'), 20_000);
    reportSkippedFolders(report, ctx);
    expect(report.findings).toEqual([]);
    expect(report.notChecked.map((p) => p.message)).toEqual([
      expect.stringMatching(/^~\/cache\/a is not offered/),
      '~/cache/a/deep: macOS did not answer within 20 seconds',
    ]);
  });
});
