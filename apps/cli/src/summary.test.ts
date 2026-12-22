import { describe, expect, it } from 'vitest';

import type { AppEntry, Finding, ScanReport } from '@mac-cleaner/core';

import { runCli } from './cli.ts';
import { buildSummary, formatSummary, updatedText } from './summary.ts';
import type { SummaryV1 } from './summary.ts';
import { testCli } from './testing/cli-env.ts';
import { DEFAULT_THRESHOLDS } from './thresholds.ts';

function app(name: string, overrides: Partial<AppEntry>): AppEntry {
  return {
    id: name,
    name,
    bundleId: null,
    version: null,
    path: `/Applications/${name}.app`,
    displayPath: `/Applications/${name}.app`,
    origin: 'other',
    homebrewCask: null,
    lastUsed: null,
    useCount: null,
    running: false,
    hasExtensions: false,
    partOfMacOS: false,
    appBytes: 0,
    dataBytes: 0,
    possibleBytes: 0,
    totalBytes: 1_000,
    dataNewestChange: null,
    parts: [],
    ...overrides,
  };
}

describe('scan --summary --json', () => {
  it('has a stable, versioned shape', async () => {
    const t = await testCli();
    t.disk.notCheckedMessage = 'Could not read HOME/Library/Secret: permission denied';
    expect(await runCli(['scan', '--summary', '--json'], t.env)).toBe(0);
    const summary = JSON.parse(t.stdout.join('\n')) as SummaryV1;
    expect(Object.keys(summary)).toEqual([
      'schema',
      'schemaVersion',
      'rulesVersion',
      'scannedAt',
      'thresholds',
      'totals',
      'safe',
      'system',
      'notChecked',
      'errors',
    ]);
    expect(summary.schema).toBe('mac-cleaner.summary');
    expect(summary.schemaVersion).toBe(1);
    expect(Object.keys(summary.totals)).toEqual(['safe', 'review', 'reportOnly', 'system', 'unusedApps', 'hidden']);
    expect(Object.keys(summary.safe[0]!)).toEqual([
      'id',
      'title',
      'path',
      'bytes',
      'sizeIsLowerBound',
      'sizeUnknown',
      'removal',
      'ready',
      'waits',
      'created',
      'updated',
    ]);
  });

  it('lists the Safe items largest first with removal kind and why they wait', async () => {
    const t = await testCli();
    await runCli(['scan', '--summary', '--json'], t.env);
    const summary = JSON.parse(t.stdout.join('\n')) as SummaryV1;
    expect(summary.safe.map((item) => [item.id, item.path, item.removal, item.ready, item.waits])).toEqual([
      ['test/tool:build-cache', null, 'deleted-for-good', true, []],
      ['test/cache:cache/a', '~/cache/a', 'quarantine', true, []],
      ['test/cache:cache/b', '~/cache/b', 'quarantine', true, []],
      ['test/cache:cache/c', '~/cache/c', 'quarantine', false, ['App c is running; quit it first']],
    ]);
    const bytes = summary.safe.map((item) => item.bytes);
    expect(bytes).toEqual([...bytes].sort((a, b) => b - a));
    const { safe, review, reportOnly } = summary.totals;
    expect(safe.items).toBe(4);
    expect(safe.readyItems).toBe(3);
    expect(safe.plannableItems).toBe(2);
    expect(safe.plannableBytes).toBe(summary.safe[1]!.bytes + summary.safe[2]!.bytes);
    expect(review.items).toBe(1);
    expect(reportOnly).toEqual({ items: 1, bytes: 7_000_000_000 });
  });

  it('never prints the home folder, in JSON or as text', async () => {
    const t = await testCli();
    t.disk.notCheckedMessage = 'Could not read HOME/Library/Secret: permission denied';
    await runCli(['scan', '--summary', '--json'], t.env);
    await runCli(['scan', '--summary'], t.env);
    const output = t.output();
    expect(output).toContain('~/Library/Secret');
    expect(output).not.toContain(t.home);
  });
});

describe('buildSummary', () => {
  it('counts apps not opened for 180 days, but not running or macOS apps', () => {
    const now = new Date('2026-11-27T00:00:00.000Z');
    const old = '2026-01-01T00:00:00.000Z';
    const summary = buildSummary({
      version: 1,
      startedAt: '',
      finishedAt: '',
      findings: [],
      notChecked: [],
      nothingFound: [],
      errors: [],
    }, [
      app('Old', { lastUsed: old, totalBytes: 5_000 }),
      app('Running', { lastUsed: old, running: true }),
      app('Safari', { lastUsed: old, partOfMacOS: true }),
      app('Recent', { lastUsed: '2026-11-01T00:00:00.000Z' }),
      app('Unknown', { lastUsed: null }),
    ], { home: '/Users/x', now, rulesVersion: 3, thresholds: DEFAULT_THRESHOLDS });
    expect(summary.totals.unusedApps).toEqual({ apps: 1, bytes: 5_000, days: 180 });
  });
});

describe('formatSummary', () => {
  it('shows the totals, each Safe item with its ID, and the next step', async () => {
    const t = await testCli();
    await runCli(['scan', '--summary', '--json'], t.env);
    const text = formatSummary(JSON.parse(t.stdout.join('\n')) as SummaryV1, 'yarn mac-cleaner');
    expect(text).toMatch(/Safe to remove +4 items/);
    expect(text).toMatch(/in a plan now: 2 items/);
    expect(text).toMatch(/Needs review +1 items .*never removed from the command line/);
    expect(text).toMatch(/Report only +1 items +7\.0 GB +shown only; you remove them yourself \(for example Docker/);
    expect(text).toContain('id: test/cache:cache/a · quarantine, restorable for 30 days');
    expect(text).toContain('id: test/tool:build-cache · deleted for good by its own tool');
    expect(text).toContain('⏸ waits because App c is running; quit it first');
    expect(text).toContain('Next: `yarn mac-cleaner plan --safe`');
  });
});

describe('Needs review totals', () => {
  it('count one project\'s folders as one item, and every path separately', () => {
    const finding = (id: string, group?: string): Finding => ({
      id: `rule:${id}`,
      ruleId: 'rule',
      ruleVersion: 1,
      list: 'review',
      title: id,
      bytes: 1_000,
      partial: false,
      facts: [],
      blockedBy: [],
      warnings: [],
      action: { kind: 'quarantine' },
      why: '',
      after: '',
      sources: [],
      evidence: '',
      ...(group === undefined ? {} : { group: { id: `rule#${group}`, title: group, displayPath: `~/${group}` } }),
    });
    const report: ScanReport = {
      version: 1,
      startedAt: '',
      finishedAt: '',
      findings: [finding('a/node_modules', 'a'), finding('a/b/node_modules', 'a'), finding('c/node_modules', 'c'), finding('d')],
      notChecked: [],
      nothingFound: [],
      errors: [],
    };
    const summary = buildSummary(report, [], { home: '/Users/x', now: new Date(), rulesVersion: 1, thresholds: DEFAULT_THRESHOLDS });
    expect(summary.totals.review).toEqual({ items: 3, paths: 4, bytes: 4_000 });
    expect(formatSummary(summary, 'cli')).toMatch(/Needs review +3 items .* 4 paths; decide in the app/);
  });

  it('count custom items apart, and leave the fields out when there are none', () => {
    const finding = (id: string, custom: boolean): Finding => ({
      id: `${custom ? 'custom/x' : 'rule'}:${id}`,
      ruleId: custom ? 'custom/x' : 'rule',
      ruleVersion: 1,
      list: 'review',
      ...(custom ? { origin: 'custom' as const } : {}),
      title: id,
      bytes: 1_000,
      partial: false,
      facts: [],
      blockedBy: [],
      warnings: [],
      action: { kind: 'quarantine' },
      why: '',
      after: '',
      sources: [],
      evidence: '',
    });
    const report: ScanReport = {
      version: 1,
      startedAt: '',
      finishedAt: '',
      findings: [finding('a', true), finding('b', true), finding('c', false)],
      notChecked: [],
      nothingFound: [],
      errors: [],
    };
    const options = { home: '/Users/x', now: new Date(), rulesVersion: 1, thresholds: DEFAULT_THRESHOLDS };
    const summary = buildSummary(report, [], { ...options, customRules: 1 });
    expect(summary.customRules).toBe(1);
    expect(summary.totals.review).toEqual({ items: 3, paths: 3, bytes: 3_000, custom: { items: 2, bytes: 2_000 } });
    expect(formatSummary(summary, 'cli')).toMatch(/Needs review +3 items .* 2 custom \(rules written on this Mac\); decide in the app/);
    const plain = buildSummary({ ...report, findings: [finding('c', false)] }, [], { ...options, customRules: 0 });
    expect(plain).not.toHaveProperty('customRules');
    expect(plain.totals.review).not.toHaveProperty('custom');
  });
});

describe('System totals', () => {
  it('count one folder\'s log archives as one row, apart from the report-only line', () => {
    const finding = (id: string, overrides: Partial<Finding>): Finding => ({
      id: `rule:${id}`,
      ruleId: 'rule',
      ruleVersion: 1,
      list: 'system',
      title: id,
      bytes: 1_000,
      partial: false,
      facts: [],
      blockedBy: [],
      warnings: [],
      action: { kind: 'report' },
      why: '',
      after: '',
      sources: [],
      evidence: '',
      ...overrides,
    });
    const logs = { id: 'rule#private/var/log', title: 'Old logs in /private/var/log', displayPath: '/private/var/log' };
    const report: ScanReport = {
      version: 1,
      startedAt: '',
      finishedAt: '',
      findings: [
        finding('system.log.0.gz', { path: '/private/var/log/system.log.0.gz', displayPath: '/private/var/log/system.log.0.gz', group: logs }),
        finding('system.log.1.gz', { path: '/private/var/log/system.log.1.gz', displayPath: '/private/var/log/system.log.1.gz', group: logs }),
        finding('snapshots', { title: 'Time Machine local snapshots · 2', bytes: 0, sizeUnknown: true }),
        finding('docker', { list: 'review', bytes: 5_000 }),
      ],
      notChecked: [],
      nothingFound: [],
      errors: [],
    };
    const summary = buildSummary(report, [], { home: '/Users/x', now: new Date(), rulesVersion: 1, thresholds: DEFAULT_THRESHOLDS });
    expect(summary.totals.system).toEqual({ items: 2, paths: 2, bytes: 2_000 });
    expect(summary.totals.reportOnly).toEqual({ items: 1, bytes: 5_000 });
    expect(summary.system).toEqual([
      { title: 'Old logs in /private/var/log · 2 files', path: '/private/var/log', bytes: 2_000, paths: 2 },
      { title: 'Time Machine local snapshots · 2', path: null, bytes: null, paths: 0 },
    ]);
    const text = formatSummary(summary, 'cli');
    expect(text).toMatch(/System +2 items +2\.0 KB +outside your home folder, needs an admin password; shown only/);
    expect(text).toMatch(/unknown +Time Machine local snapshots · 2/);
  });
});

describe('scan --json', () => {
  it('wraps the full report in a versioned envelope', async () => {
    const t = await testCli();
    await runCli(['scan', '--json'], t.env);
    const report = JSON.parse(t.stdout.join('\n')) as Record<string, unknown>;
    expect(Object.keys(report)).toEqual([
      'schema',
      'schemaVersion',
      'rulesVersion',
      'version',
      'startedAt',
      'finishedAt',
      'findings',
      'notChecked',
      'nothingFound',
      'errors',
      'hidden',
      'apps',
    ]);
    expect(report['schema']).toBe('mac-cleaner.scan');
    expect(report['schemaVersion']).toBe(1);
  });
});

describe('item dates', () => {
  it('says when a Safe item changed last, in days before the scan', () => {
    expect(updatedText('2026-07-01T08:00:00.000Z', '2026-12-19T12:00:00.000Z')).toBe('updated 2026-07-01, 171 days ago');
    expect(updatedText('2026-12-19T08:00:00.000Z', '2026-12-19T12:00:00.000Z')).toBe('updated 2026-12-19, today');
    expect(updatedText(null, '2026-12-19T12:00:00.000Z')).toBe('updated unknown');
  });

  it('carries created and updated for each Safe item, null for a tool\'s own item', async () => {
    const t = await testCli();
    await runCli(['scan', '--summary', '--json'], t.env);
    const summary = JSON.parse(t.stdout.join('\n')) as SummaryV1;
    const tool = summary.safe.find((item) => item.path === null)!;
    expect([tool.created, tool.updated]).toEqual([null, null]);
    for (const item of summary.safe.filter((i) => i.path !== null)) {
      expect(Date.parse(item.created ?? '')).toBeGreaterThan(0);
      expect(Date.parse(item.updated ?? '')).toBeGreaterThan(0);
    }
    t.stdout.length = 0;
    await runCli(['scan', '--summary'], t.env);
    expect(t.stdout.join('\n')).toMatch(/id: test\/cache:cache\/a · quarantine, restorable for 30 days · updated \d{4}-\d\d-\d\d, today/);
  });
});
