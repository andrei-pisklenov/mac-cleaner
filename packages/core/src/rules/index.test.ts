import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { REFUSED_PREFIX } from './custom-rules.ts';
import { githubSlug } from './doc.ts';
import { GLOBAL_RULES, LOADED_CUSTOM_RULES, REFUSED_CUSTOM_RULES, RULES } from './index.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

describe('rule catalog', () => {
  it('has unique IDs', () => {
    const ids = RULES.map((rule) => rule.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('gives every tool command rule claims, so no custom rule moves the tool\'s own folder', () => {
    for (const rule of GLOBAL_RULES.filter((r) => r.action.kind === 'command')) {
      expect(rule.claims, rule.id).toBeDefined();
    }
  });

  it('gives every Safe rule an official or source-code source, not only a forum answer (constitution II)', () => {
    for (const rule of RULES.filter((r) => r.list === 'safe')) {
      expect(rule.sources.some((source) => source.kind !== 'forum'), rule.id).toBe(true);
    }
  });

  it.each([
    ['global', 'docs/rules-evidence.md', () => GLOBAL_RULES],
    // Stand-ins of refused rules have no section; REFUSED_CUSTOM_RULES fails the check on its own.
    ['custom', 'docs/custom-rules-evidence.md', () => LOADED_CUSTOM_RULES.filter((r) => !r.id.startsWith(REFUSED_PREFIX))],
  ])('links every %s rule to an existing section of %s', async (_kind, file, rules) => {
    const doc = await readFile(path.join(repoRoot, file), 'utf8');
    const anchors = new Set(
      doc.split('\n').filter((line) => line.startsWith('### ')).map((line) => githubSlug(line.slice(4))),
    );
    for (const rule of rules()) {
      const [evidenceFile, anchor] = rule.evidence.split('#');
      expect(evidenceFile, rule.id).toBe(file);
      expect(anchors.has(anchor ?? ''), `${rule.id} → #${anchor ?? ''}`).toBe(true);
    }
  });

  it('marks custom rules, and only them, as custom', () => {
    expect(GLOBAL_RULES.filter((r) => r.origin !== undefined).map((r) => r.id)).toEqual([]);
    expect(LOADED_CUSTOM_RULES.every((r) => r.origin === 'custom' && r.list === 'review')).toBe(true);
    expect(RULES).toEqual(expect.arrayContaining([...GLOBAL_RULES, ...LOADED_CUSTOM_RULES]));
    expect(RULES).toHaveLength(GLOBAL_RULES.length + LOADED_CUSTOM_RULES.length);
  });

  it('refuses no custom rule (fix the reasons in packages/core/src/rules/custom/)', () => {
    expect(REFUSED_CUSTOM_RULES).toEqual([]);
  });

  it('keeps custom rule files generic: no home folder path or user name', async () => {
    const folder = path.join(repoRoot, 'packages/core/src/rules/custom');
    const files = (await readdir(folder, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile());
    for (const file of files) {
      const name = path.join(file.parentPath, file.name);
      const code = await readFile(name, 'utf8');
      expect(code, name).not.toMatch(/\/Users\/(?!<)[^/\s'"`]+/);
    }
  });

  it('only uses https links as sources', () => {
    for (const rule of RULES) {
      for (const source of rule.sources) {
        expect(source.url, rule.id).toMatch(/^https:\/\//);
      }
    }
  });
});
