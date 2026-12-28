import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { scan } from '../scanner.ts';
import { writeTree } from '../testing/fixture.ts';
import { customRuleProblems, loadCustomRules } from './custom-rules.ts';
import { pnpmStore } from './safe/pnpm-store.ts';
import { uvCache } from './safe/uv-cache.ts';
import { testContext } from './test-context.ts';
import type { CustomRule, Rule, ScanContext } from './types.ts';

/** A valid custom rule that offers `~/.example-cache` (fixture homes only). */
function customRule(overrides: Partial<Record<keyof Rule, unknown>> = {}): CustomRule {
  const rule: CustomRule = {
    id: 'custom/example-cache',
    version: 1,
    list: 'review',
    title: 'Example cache',
    why: 'The example tool rebuilds it.',
    after: 'The example tool downloads it again.',
    risk: 'The next run of the example tool is slower.',
    action: { kind: 'quarantine' },
    sources: [{ kind: 'official', title: 'Example docs', url: 'https://example.com/cache' }],
    evidence: 'docs/custom-rules-evidence.md#example-cache',
    roots: (ctx) => [ctx.home],
    find: (ctx) => Promise.resolve({
      status: 'found',
      candidates: [{ key: '.example-cache', path: path.join(ctx.home, '.example-cache'), facts: [], blockedBy: [] }],
    }),
  };
  return { ...rule, ...overrides } as CustomRule;
}

describe('custom rules loader', () => {
  it('marks a valid custom rule custom', () => {
    const { rules, refused } = loadCustomRules([customRule()], ['npm/cache']);
    expect(refused).toEqual([]);
    expect(rules).toHaveLength(1);
    expect(rules[0]).toMatchObject({ id: 'custom/example-cache', origin: 'custom', list: 'review' });
  });

  it('marks it custom even when the file claims another origin', () => {
    const { rules } = loadCustomRules([customRule({ origin: 'global' })], []);
    expect(rules[0]?.origin).toBe('custom');
  });

  it.each([
    ['a Safe rule', { list: 'safe' }, 'custom rules can only be Needs review'],
    ['a System rule', { list: 'system' }, 'custom rules can only be Needs review'],
    ['cleanup commands', { cleanup: [] }, 'custom rules cannot list cleanup commands; use a report action with one command'],
    ['a tool command that deletes for good', { action: { kind: 'command', tool: ['rm'], args: [], permanent: true } }, 'custom rules cannot delete for good with a tool command'],
    ['an ID outside custom/', { id: 'app-caches/example' }, 'its ID must start with custom/'],
    ['an ID with capitals', { id: 'custom/Example' }, 'its ID must start with custom/'],
    ['no risk text', { risk: '  ' }, 'it needs a risk text'],
    ['neither sources nor reasoning', { sources: [] }, 'it needs a source or a reasoning text'],
    ['evidence in the global file', { evidence: 'docs/rules-evidence.md#10' }, 'its evidence must be a section of docs/custom-rules-evidence.md'],
    ['an ID with an empty part', { id: 'custom/a//b' }, 'its ID must start with custom/'],
    ['an ID ending in a slash', { id: 'custom/a/' }, 'its ID must start with custom/'],
    ['an ID kept for refused rules', { id: 'custom/refused-cache' }, 'are kept for refused rules'],
    ['no version', { version: undefined }, 'its version must be a whole number'],
    ['a version that is not a whole number', { version: 1.5 }, 'its version must be a whole number'],
    ['a version as text', { version: '2' }, 'its version must be a whole number'],
    ['no title', { title: undefined }, 'it needs a title'],
    ['an empty why text', { why: ' ' }, 'it needs a why text'],
    ['no after text', { after: '' }, 'it needs an after text'],
  ])('refuses %s', (_name, overrides, reason) => {
    const { rules, refused } = loadCustomRules([customRule(overrides)], []);
    expect(refused).toHaveLength(1);
    expect(refused[0]?.reasons.join('; ')).toContain(reason);
    expect(rules.map((r) => r.id)).toEqual(['custom/refused-1']);
  });

  it('accepts a reasoning text instead of sources', () => {
    expect(customRuleProblems(customRule({ sources: [], reasoning: 'Seen to be rebuilt.' }), new Set())).toEqual([]);
  });

  it('refuses an ID a global rule or an earlier custom rule uses', () => {
    const { refused } = loadCustomRules(
      [customRule(), customRule(), customRule({ id: 'custom/global-twin' })],
      ['custom/global-twin'],
    );
    expect(refused.map((r) => [r.position, r.reasons])).toEqual([
      [2, ['its ID is already used by another rule']],
      [3, ['its ID is already used by another rule']],
    ]);
  });

  it('turns a refused rule into a stand-in that offers nothing and says why', async () => {
    const ctx = await testContext();
    await writeTree(ctx.home, { '.example-cache/data.bin': 1000 });
    const { rules } = loadCustomRules([customRule({ list: 'safe' })], []);
    const report = await scan(rules, ctx);
    expect(report.findings).toEqual([]);
    expect(report.notChecked).toEqual([{
      ruleId: 'custom/refused-1',
      message: expect.stringContaining('Refused custom rule custom/example-cache: custom rules can only be Needs review') as unknown,
    }]);
    expect(rules[0]).toMatchObject({ origin: 'custom', list: 'review', action: { kind: 'report' } });
  });

  it('gives stand-ins IDs no valid rule has', () => {
    const { rules } = loadCustomRules([customRule({ id: 'custom/a/b-2' }), customRule({ list: 'safe', id: 'x' })], []);
    expect(rules.map((r) => r.id)).toEqual(['custom/a/b-2', 'custom/refused-2']);
  });

  it('checks and keeps the same copy of a rule, so a getter cannot change it after the check', () => {
    let reads = 0;
    const tricky = { ...customRule() } as Record<string, unknown>;
    Object.defineProperty(tricky, 'list', { enumerable: true, get: () => (reads++ === 0 ? 'review' : 'safe') });
    const { rules, refused } = loadCustomRules([tricky as unknown as CustomRule], []);
    expect(refused).toEqual([]);
    expect(rules[0]?.list).toBe('review');
  });
});

describe('custom findings', () => {
  it('carry the custom origin; global findings carry none', async () => {
    const ctx = await testContext();
    await writeTree(ctx.home, { '.example-cache/data.bin': 1000, 'other/data.bin': 1000 });
    const { rules } = loadCustomRules([customRule()], []);
    const global: Rule = {
      ...customRule({ id: 'test/global', evidence: 'docs/rules-evidence.md#1' }),
      find: (c) => Promise.resolve({
        status: 'found',
        candidates: [{ key: 'other', path: path.join(c.home, 'other'), facts: [], blockedBy: [] }],
      }),
    };
    const report = await scan([global, ...rules], ctx);
    expect(report.findings.map((f) => [f.ruleId, f.origin])).toEqual(
      expect.arrayContaining([['test/global', undefined], ['custom/example-cache', 'custom']]),
    );
    expect(report.findings.find((f) => f.ruleId === 'test/global')).not.toHaveProperty('origin');
  });

  it.each([
    ['the same folder', 'crate', 'crate'],
    ['a folder around it', 'crate/inner', 'crate'],
    ['a folder inside it', 'crate', 'crate/inner'],
  ])('are left to a global rule that finds %s', async (_name, customPath, globalPath) => {
    const ctx = await testContext();
    await writeTree(ctx.home, { 'crate/inner/data.bin': 1000 });
    const offering = (id: string, rel: string, evidence: string): CustomRule => customRule({
      id,
      evidence,
      find: (c: ScanContext) => Promise.resolve({
        status: 'found',
        candidates: [{ key: rel, path: path.join(c.home, rel), facts: [], blockedBy: [] }],
      }),
    });
    const { rules } = loadCustomRules([offering('custom/example-cache', customPath, 'docs/custom-rules-evidence.md#x')], []);
    const global: Rule = offering('test/global', globalPath, 'docs/rules-evidence.md#1');
    const report = await scan([global, ...rules], ctx);
    expect(report.findings.map((f) => f.ruleId)).toEqual(['test/global']);
    expect(report.nothingFound).toContainEqual({ ruleId: 'custom/example-cache', message: `Left to test/global: ~/${customPath}` });
  });

  it.each([
    ['a tool command works on', 'command'],
    ['a global rule speaks for', 'claims'],
  ])('are left out of a folder %s', async (_name, how) => {
    const ctx = await testContext();
    await writeTree(ctx.home, { '.cache/tool/inner/data.bin': 1000 });
    const { rules } = loadCustomRules([customRule({
      find: (c: ScanContext) => Promise.resolve({
        status: 'found',
        candidates: [{ key: 'inner', path: path.join(c.home, '.cache/tool/inner'), facts: [], blockedBy: [] }],
      }),
    })], []);
    const tool = (c: ScanContext): string => path.join(c.home, '.cache/tool');
    const global: Rule = how === 'command'
      ? {
          ...customRule({ id: 'test/tool', evidence: 'docs/rules-evidence.md#1' }),
          list: 'safe',
          action: { kind: 'command', tool: ['tool'], args: ['clean'], permanent: true },
          find: (c) => Promise.resolve({
            status: 'found',
            candidates: [{ key: 'tool', bytes: 1000, measuredPath: tool(c), facts: [], blockedBy: [] }],
          }),
        }
      : {
          ...customRule({ id: 'test/tool', evidence: 'docs/rules-evidence.md#1' }),
          claims: (c) => [tool(c)],
          find: () => Promise.resolve({ status: 'none', reason: 'The tool runs' }),
        };
    const report = await scan([global, ...rules], ctx);
    expect(report.findings.filter((f) => f.origin === 'custom')).toEqual([]);
    expect(report.nothingFound).toContainEqual({ ruleId: 'custom/example-cache', message: 'Left to test/tool: ~/.cache/tool/inner' });
  });

  it('are left out of uv\'s cache and pnpm\'s store also when those rules offer nothing', async () => {
    const ctx = await testContext({ tool: () => null }); // neither uv nor pnpm can be asked
    await writeTree(ctx.home, { '.cache/uv/archive-v0/a.whl': 1000, 'Library/pnpm/store/v10/files/a': 1000 });
    const offering = (id: string, rel: string): CustomRule => customRule({
      id,
      evidence: `docs/custom-rules-evidence.md#${id}`,
      find: (c: ScanContext) => Promise.resolve({
        status: 'found',
        candidates: [{ key: rel, path: path.join(c.home, rel), facts: [], blockedBy: [] }],
      }),
    });
    const { rules } = loadCustomRules([offering('custom/uv', '.cache/uv/archive-v0'), offering('custom/pnpm', 'Library/pnpm/store')], []);
    const report = await scan([uvCache, pnpmStore, ...rules], ctx);
    expect(report.findings).toEqual([]);
    expect(report.nothingFound).toEqual(expect.arrayContaining([
      { ruleId: 'custom/uv', message: 'Left to package-caches/uv: ~/.cache/uv/archive-v0' },
      { ruleId: 'custom/pnpm', message: 'Left to package-caches/pnpm: ~/Library/pnpm/store' },
    ]));
  });
});
