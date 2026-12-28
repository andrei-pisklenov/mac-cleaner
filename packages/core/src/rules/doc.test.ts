import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { githubSlug, removalText, renderCustomRulesDoc, renderRulesDoc } from './doc.ts';
import { GLOBAL_RULES, LOADED_CUSTOM_RULES, RULES_VERSION } from './index.ts';
import { VOLUME_CLEANUP } from './shared/docker-cleanup.ts';
import type { Rule } from './types.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

const base: Rule = {
  id: 'test/rule',
  version: 2,
  list: 'safe',
  title: 'Test | cache',
  why: 'Because.',
  after: 'It comes back.',
  action: { kind: 'quarantine' },
  sources: [{ kind: 'official', title: 'Docs', url: 'https://example.com/docs' }],
  evidence: 'docs/rules-evidence.md#1-test',
  roots: () => [],
  find: () => Promise.resolve({ status: 'none', reason: 'none' }),
};

describe('docs/rules.md', () => {
  it('matches the rules (run `yarn rules-doc` after changing a rule)', async () => {
    const committed = await readFile(path.join(repoRoot, 'docs', 'rules.md'), 'utf8');
    expect(committed, 'docs/rules.md is out of date: run `yarn rules-doc`').toBe(renderRulesDoc(GLOBAL_RULES, RULES_VERSION));
  });

  it('docs/custom-rules.md matches the custom rules (run `yarn rules-doc` after changing one)', async () => {
    const committed = await readFile(path.join(repoRoot, 'docs', 'custom-rules.md'), 'utf8');
    expect(committed, 'docs/custom-rules.md is out of date: run `yarn rules-doc`').toBe(renderCustomRulesDoc(LOADED_CUSTOM_RULES));
  });

  it('lists custom rules in their own doc, marked Custom', () => {
    const custom: Rule = { ...base, id: 'custom/test', list: 'review', origin: 'custom', evidence: 'docs/custom-rules-evidence.md#t' };
    const doc = renderCustomRulesDoc([custom]);
    expect(doc).toContain('1 custom rule.');
    expect(doc).toContain('| [Test \\| cache](#test--cache-customtest) | Needs review | `custom/test` |');
    expect(doc).toContain('Custom · Needs review · rule version 2');
    expect(doc).toContain('**Evidence:** [custom-rules-evidence.md#t](custom-rules-evidence.md#t)');
    expect(renderCustomRulesDoc([])).toContain('No custom rules yet.');
    expect(renderRulesDoc([base], 1)).not.toContain('Custom ·');
  });

  it('lists every rule once, linked from the table to its section', () => {
    const doc = renderRulesDoc(GLOBAL_RULES, RULES_VERSION);
    const anchors = new Set(doc.split('\n').filter((l) => l.startsWith('### ')).map((l) => githubSlug(l.slice(4))));
    expect(anchors.size).toBe(GLOBAL_RULES.length);
    for (const match of doc.matchAll(/\]\(#([^)]+)\)/g)) {
      expect(anchors.has(match[1] ?? ''), match[1]).toBe(true);
    }
  });

  it('renders each field, escapes table cells and links the evidence relative to docs/', () => {
    const doc = renderRulesDoc([{ ...base, risk: 'You lose it.' }], 5);
    expect(doc).toContain('Rule set version 5 · 1 rules: 1 Safe, 0 Needs review, 0 System.');
    expect(doc).toContain('| [Test \\| cache](#test--cache-testrule) | Safe | `test/rule` |');
    expect(doc).toContain('### Test | cache (`test/rule`)');
    expect(doc).toContain('**Before you remove:** You lose it.');
    expect(doc).toContain('- [Docs](https://example.com/docs) (official documentation)');
    expect(doc).toContain('**Evidence:** [rules-evidence.md#1-test](rules-evidence.md#1-test)');
  });

  it('lists every cleanup command with its explanation', () => {
    const doc = renderRulesDoc([{ ...base, list: 'review', action: { kind: 'report' }, cleanup: VOLUME_CLEANUP }], 1);
    for (const option of VOLUME_CLEANUP) {
      expect(doc).toContain(`\`${option.command}\``);
    }
    expect(doc).toMatch(/`docker volume prune -a`\. \*\*Not advised.*Deletes: .*Stays: .*Asks first: yes\./);
  });

  it('gives a rule either one command or cleanup commands', () => {
    for (const rule of GLOBAL_RULES.filter((r) => r.cleanup !== undefined)) {
      expect(rule.list, rule.id).toBe('review');
      expect(rule.action.kind === 'report' ? rule.action.command : undefined, rule.id).toBeUndefined();
    }
  });

  it('says how each kind of rule is removed', () => {
    expect(removalText(base)).toMatch(/quarantine/);
    expect(removalText({ ...base, list: 'review' })).toMatch(/typed word `delete`/);
    expect(removalText({ ...base, action: { kind: 'command', tool: ['uv'], args: ['cache', 'clean'], permanent: true } }))
      .toMatch(/`uv cache clean`, which deletes it for good/);
    expect(removalText({ ...base, action: { kind: 'report', command: 'docker image prune -a' } })).toMatch(/run yourself/);
    expect(removalText({ ...base, list: 'system', action: { kind: 'report' } })).toMatch(/^Shown only/);
  });
});
