import { chmod, mkdir, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { APP_SETTINGS_FILE } from './app-data.ts';
import { applyExclusions, MAX_EXCLUSIONS, readExclusions, sanitizeExclusions } from './exclusions.ts';
import type { Exclusion } from './exclusions.ts';
import type { Finding, ScanReport } from './scanner.ts';
import { makeTempDir, writeTree } from './testing/fixture.ts';

function finding(id: string, ruleId: string, group?: string): Finding {
  return {
    id,
    ruleId,
    ruleVersion: 1,
    list: 'safe',
    title: id,
    bytes: 1000,
    partial: false,
    facts: [],
    blockedBy: [],
    warnings: [],
    action: { kind: 'quarantine' },
    why: '',
    after: '',
    sources: [],
    evidence: '',
    ...(group === undefined ? {} : { group: { id: group, title: group, displayPath: '~/p' } }),
  };
}

function report(findings: Finding[]): ScanReport {
  return { version: 1, startedAt: 'a', finishedAt: 'b', findings, notChecked: [], nothingFound: [], errors: [] };
}

function exclusion(kind: Exclusion['kind'], id: string, ruleId = 'r'): Exclusion {
  return { kind, id, ruleId, title: id, ruleTitle: ruleId, displayPath: null, addedAt: '2026-12-04T00:00:00.000Z' };
}

describe('applyExclusions', () => {
  const findings = [
    finding('npm:a', 'npm'),
    finding('npm:b', 'npm'),
    finding('nm:p1/x', 'nm', 'nm#p1'),
    finding('nm:p1/y', 'nm', 'nm#p1'),
    finding('nm:p2/x', 'nm', 'nm#p2'),
    finding('chrome:c', 'chrome'),
  ];

  it('leaves the report as it is without exclusions', () => {
    const result = applyExclusions(report(findings), []);
    expect(result.report.findings).toHaveLength(6);
    expect(result.hidden).toEqual([]);
  });

  it('hides one item, one group and a whole rule, and nothing else', () => {
    const result = applyExclusions(report(findings), [
      exclusion('finding', 'chrome:c'),
      exclusion('group', 'nm#p1'),
      exclusion('rule', 'npm'),
    ]);
    expect(result.report.findings.map((f) => f.id)).toEqual(['nm:p2/x']);
    expect(result.hidden.map((f) => f.id).sort()).toEqual(['chrome:c', 'nm:p1/x', 'nm:p1/y', 'npm:a', 'npm:b']);
  });

  it('ignores exclusions that match nothing (a rule that no longer exists)', () => {
    const result = applyExclusions(report(findings), [exclusion('rule', 'gone'), exclusion('finding', 'gone:x')]);
    expect(result.report.findings).toHaveLength(6);
  });

  it('never changes the problems of the report', () => {
    const base = { ...report(findings), errors: [{ ruleId: 'npm', message: 'm' }] };
    expect(applyExclusions(base, [exclusion('rule', 'npm')]).report.errors).toEqual(base.errors);
  });
});

describe('sanitizeExclusions', () => {
  it('keeps well-formed entries once and drops the rest', () => {
    const result = sanitizeExclusions([
      exclusion('rule', 'npm'),
      exclusion('rule', 'npm'),
      { kind: 'everything', id: 'x', ruleId: 'r' },
      { kind: 'finding', id: '', ruleId: 'r' },
      { kind: 'finding', id: 'a:b' },
      'text',
      null,
      { kind: 'group', id: 'g#1', ruleId: 'g', addedAt: 'not a date' },
    ]);
    expect(result.map((e) => `${e.kind} ${e.id}`)).toEqual(['rule npm', 'group g#1']);
    expect(result[1]?.title).toBe('g#1');
    expect(result[1]?.addedAt).toBe(new Date(0).toISOString());
  });

  it('accepts no more than the limit and nothing that is not a list', () => {
    const many = Array.from({ length: MAX_EXCLUSIONS + 5 }, (_, i) => exclusion('finding', `r:${String(i)}`));
    expect(sanitizeExclusions(many)).toHaveLength(MAX_EXCLUSIONS);
    expect(sanitizeExclusions({ kind: 'rule' })).toEqual([]);
    expect(sanitizeExclusions(undefined)).toEqual([]);
  });
});

describe('readExclusions', () => {
  it('reads a settings file that is a link as unreadable, never its target (specs/20261221-122204-data-files-no-links/)', async () => {
    const home = await makeTempDir('mac-cleaner-exclusions-');
    const elsewhere = path.join(home, 'other.json');
    await writeFile(elsewhere, JSON.stringify({ exclusions: [] }));
    await mkdir(path.dirname(path.join(home, APP_SETTINGS_FILE)), { recursive: true });
    await symlink(elsewhere, path.join(home, APP_SETTINGS_FILE));
    const result = await readExclusions(home);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toContain('~/Library/Application Support/Mac Cleaner/settings.json is a link');
  });

  it('reads them from the app settings file below the given home', async () => {
    const home = await makeTempDir();
    await writeTree(home, { [APP_SETTINGS_FILE]: JSON.stringify({ retentionDays: 30, exclusions: [exclusion('rule', 'npm')] }) });
    const result = await readExclusions(home);
    expect(result).toMatchObject({ ok: true, exclusions: [{ kind: 'rule', id: 'npm' }] });
  });

  it('means none when there is no settings file', async () => {
    expect(await readExclusions(await makeTempDir())).toEqual({ ok: true, exclusions: [] });
  });

  it('says so when the file is damaged or unreadable', async () => {
    const home = await makeTempDir();
    await writeTree(home, { [APP_SETTINGS_FILE]: '{ not json' });
    expect(await readExclusions(home)).toMatchObject({ ok: false });
    await writeTree(home, { [APP_SETTINGS_FILE]: '{}' });
    await chmod(path.join(home, APP_SETTINGS_FILE), 0o000);
    expect(await readExclusions(home)).toMatchObject({ ok: false });
    await chmod(path.join(home, APP_SETTINGS_FILE), 0o600);
  });
});
