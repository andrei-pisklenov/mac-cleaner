import { mkdir, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { removeFindings } from '../removal/guard.ts';
import { actionLogFile, listRuns } from '../removal/journal.ts';
import type { Manifest, ManifestItem } from '../removal/journal.ts';
import { restoreItems } from '../removal/restore.ts';
import type { Rule, ScanContext } from '../rules/types.ts';
import { scan } from '../scanner.ts';
import { fakeSystem } from '../testing/fake-system.ts';
import { makeTempDir, writeTree } from '../testing/fixture.ts';
import { buildCleanupStats, categoryTitle, readCleanupStats } from './stats.ts';

// Mid-month, midday: the same calendar month in every time zone the tests may run in.
const NOW = new Date('2026-11-15T12:00:00Z');
const HOME = '/Users/test';

const RULES = [
  { id: 'package-caches/npm', title: 'npm cache', list: 'safe' as const },
  { id: 'docker/build-cache', title: 'Docker build cache', list: 'safe' as const },
  { id: 'downloads/installers', title: 'Old installers', list: 'review' as const },
];

function item(n: number, overrides: Partial<ManifestItem> = {}): ManifestItem {
  return {
    n,
    findingId: `safe:package-caches/npm:${String(n)}`,
    ruleId: 'package-caches/npm',
    ruleVersion: 1,
    list: 'safe',
    title: 'npm cache',
    originalPath: `${HOME}/.npm/_cacache`,
    kind: 'folder',
    bytes: 1000,
    device: 1,
    inode: n,
    state: 'moved',
    origin: 'removal',
    movedAt: '2026-11-10T10:00:00Z',
    ...overrides,
  };
}

function manifest(runId: string, items: ManifestItem[], mode: Manifest['mode'] = 'quarantine'): Manifest {
  return { version: 1, runId, createdAt: '2026-11-10T10:00:00Z', purgeAfter: '2026-12-10T10:00:00Z', mode, items };
}

function log(...events: Record<string, unknown>[]): string {
  return `${events.map((e) => JSON.stringify(e)).join('\n')}\n`;
}

describe('buildCleanupStats', () => {
  it('is empty without manifests or a log', () => {
    const stats = buildCleanupStats([], '', NOW);
    expect(stats.freed.allTime).toEqual({ bytes: 0, items: 0 });
    expect(stats.held).toEqual({ bytes: 0, items: 0 });
    expect(stats.months).toHaveLength(12);
    expect(stats.months.at(-1)!.month).toBe('2026-11');
    expect(stats.months[0]!.month).toBe('2025-12');
    expect(stats.byCategory).toEqual([]);
  });

  it('counts a quarantine followed by a purge of the same item once, as freed', () => {
    const m = manifest('run-a', [item(1, { state: 'purged', purgedAt: '2026-11-12T09:00:00Z' })]);
    const text = log(
      { at: '2026-11-10T10:00:00Z', event: 'request', runId: 'run-a', count: 1 },
      { at: '2026-11-10T10:00:01Z', event: 'quarantine', runId: 'run-a', findingId: 'safe:package-caches/npm:1', ruleId: 'package-caches/npm', bytes: 1000 },
      { at: '2026-11-12T09:00:00Z', event: 'purge', runId: 'run-a', findingId: 'safe:package-caches/npm:1', bytes: 1000 },
    );
    const stats = buildCleanupStats([m], text, NOW, RULES);
    expect(stats.freed.allTime).toEqual({ bytes: 1000, items: 1 });
    expect(stats.freed.thisMonth).toEqual({ bytes: 1000, items: 1 });
    expect(stats.held).toEqual({ bytes: 0, items: 0 });
    expect(stats.months.at(-1)!.freedBytes).toBe(1000);
    expect(stats.byList).toEqual([{ list: 'safe', bytes: 1000, items: 1 }]);
    expect(stats.byCategory).toEqual([{
      category: 'package-caches',
      title: 'Package caches',
      bytes: 1000,
      items: 1,
      rules: [{ ruleId: 'package-caches/npm', title: 'npm cache', bytes: 1000, items: 1 }],
    }]);
  });

  it('counts quarantined items as held, restored items as restored, and neither as freed', () => {
    const m = manifest('run-a', [
      item(1),
      item(2, { state: 'restored', restoredAt: '2026-11-11T00:00:00Z', bytes: 500 }),
      item(3, { state: 'failed', bytes: 700 }),
    ]);
    const stats = buildCleanupStats([m], '', NOW, RULES);
    expect(stats.held).toEqual({ bytes: 1000, items: 1 });
    expect(stats.restored).toEqual({ bytes: 500, items: 1 });
    expect(stats.freed.allTime.bytes).toBe(0);
  });

  it('never counts a failed or partly purged item as held, whatever its log lines say', () => {
    const m = manifest('run-a', [
      item(1, { state: 'purge-incomplete', bytes: 400 }),
      item(2, { findingId: 'f2', state: 'failed', bytes: 700 }),
    ]);
    const text = log(
      { at: '2026-11-10T10:00:01Z', event: 'quarantine', runId: 'run-a', findingId: 'safe:package-caches/npm:1', bytes: 400 },
      { at: '2026-11-10T10:00:01Z', event: 'error', runId: 'run-a', findingId: 'f2', reason: 'x' },
      { at: '2026-11-10T10:00:02Z', event: 'quarantine', runId: 'run-a', findingId: 'f2', bytes: 700 },
    );
    const stats = buildCleanupStats([m], text, NOW, RULES);
    expect(stats.held).toEqual({ bytes: 0, items: 0 });
    expect(stats.freed.allTime).toEqual({ bytes: 0, items: 0 });
  });

  it('trusts the log when the manifest missed its last write (stale manifest)', () => {
    const m = manifest('run-a', [item(1), item(2, { findingId: 'f2' })]);
    const text = log(
      { at: '2026-11-12T09:00:00Z', event: 'purge', runId: 'run-a', findingId: 'safe:package-caches/npm:1', bytes: 1000 },
      { at: '2026-11-12T09:00:00Z', event: 'restore', runId: 'run-a', findingId: 'f2', bytes: 1000 },
    );
    const stats = buildCleanupStats([m], text, NOW, RULES);
    expect(stats.freed.allTime).toEqual({ bytes: 1000, items: 1 });
    expect(stats.restored).toEqual({ bytes: 1000, items: 1 });
    expect(stats.held).toEqual({ bytes: 0, items: 0 });
  });

  it('trusts the manifest when the log missed a line, and never goes back from purged to moved', () => {
    const m = manifest('run-a', [item(1, { state: 'purged', purgedAt: '2026-10-05T00:00:00Z' })]);
    const text = log({ at: '2026-11-10T10:00:01Z', event: 'quarantine', runId: 'run-a', findingId: 'safe:package-caches/npm:1', bytes: 1000 });
    const stats = buildCleanupStats([m], text, NOW, RULES);
    expect(stats.freed.allTime).toEqual({ bytes: 1000, items: 1 });
    expect(stats.freed.thisMonth).toEqual({ bytes: 0, items: 0 });
    expect(stats.months.find((x) => x.month === '2026-10')!.freedBytes).toBe(1000);
  });

  it('uses the log alone when the quarantine record is gone, but counts held only from the quarantine', () => {
    const text = log(
      { at: '2026-09-01T10:00:00Z', event: 'quarantine', runId: 'gone', findingId: 'a', ruleId: 'package-caches/npm', bytes: 300 },
      { at: '2026-09-01T10:00:01Z', event: 'purge', runId: 'gone', findingId: 'a', bytes: 300 },
      { at: '2026-09-01T10:00:00Z', event: 'quarantine', runId: 'gone', findingId: 'b', ruleId: 'package-caches/npm', bytes: 50 },
    );
    const stats = buildCleanupStats([], text, NOW, RULES);
    expect(stats.freed.allTime).toEqual({ bytes: 300, items: 1 });
    expect(stats.byList).toEqual([{ list: 'safe', bytes: 300, items: 1 }]);
    expect(stats.byCategory[0]!.rules[0]!.title).toBe('npm cache');
    expect(stats.held).toEqual({ bytes: 0, items: 0 });
  });

  it('counts tool commands as freed and Trash moves separately, never as freed', () => {
    const text = log(
      { at: '2026-11-03T10:00:00Z', event: 'command', findingId: 'safe:docker/build-cache:x', ruleId: 'docker/build-cache', bytes: 8000, reason: 'docker builder prune' },
      { at: '2026-11-04T10:00:00Z', event: 'trash', findingId: 't', ruleId: 'package-caches/npm', path: '~/.npm/_cacache', bytes: 400 },
      { at: '2026-06-04T10:00:00Z', event: 'trash', findingId: 't', ruleId: 'package-caches/npm', path: '~/.npm/_cacache', bytes: 600 },
    );
    const stats = buildCleanupStats([], text, NOW, RULES);
    expect(stats.freed.allTime).toEqual({ bytes: 8000, items: 1 });
    expect(stats.trash.allTime).toEqual({ bytes: 1000, items: 2 });
    expect(stats.trash.thisMonth).toEqual({ bytes: 400, items: 1 });
    expect(stats.byCategory.map((c) => c.category)).toEqual(['docker']);
    expect(stats.months.find((x) => x.month === '2026-06')!.trashBytes).toBe(600);
  });

  it('skips damaged and partly written lines and counts them', () => {
    const text = `${log(
      { at: '2026-11-03T10:00:00Z', event: 'command', ruleId: 'docker/build-cache', bytes: 8000 },
    )}not json\n["an","array"]\n{"event":"purge"}\n{"at":"2026-11-03T10:00:00Z","event":"command","ruleId":"docker/build-ca`;
    const stats = buildCleanupStats([], text, NOW, RULES);
    expect(stats.freed.allTime.bytes).toBe(8000);
    expect(stats.sources).toEqual({ manifests: 0, logEvents: 1, damagedLogLines: 4 });
  });

  it('ignores negative or invalid byte counts', () => {
    const text = log({ at: '2026-11-03T10:00:00Z', event: 'command', ruleId: 'docker/build-cache', bytes: -5 });
    expect(buildCleanupStats([], text, NOW).freed.allTime).toEqual({ bytes: 0, items: 1 });
  });

  it('does not count items moved aside on restore', () => {
    const m = manifest('run-a', [
      item(1, { state: 'restored' }),
      item(2, { findingId: 'safe:package-caches/npm:1#replaced-2', origin: 'replaced-on-restore', bytes: 0, state: 'purged' }),
    ]);
    const text = log({ at: '2026-11-12T09:00:00Z', event: 'purge', runId: 'run-a', findingId: 'safe:package-caches/npm:1#replaced-2', bytes: 0 });
    const stats = buildCleanupStats([m], text, NOW, RULES);
    expect(stats.freed.allTime.items).toBe(0);
  });

  it('splits freed space by list and puts unknown rules in "Other"', () => {
    const m = manifest('run-r', [item(1, {
      findingId: 'review:downloads/installers:x',
      ruleId: 'downloads/installers',
      list: 'review',
      bytes: 2000,
      state: 'purged',
      purgedAt: '2026-11-01T12:00:00Z',
    })]);
    const text = log({ at: '2026-11-03T10:00:00Z', event: 'command', bytes: 10 });
    const stats = buildCleanupStats([m], text, NOW, RULES);
    expect(stats.byList).toEqual([{ list: 'review', bytes: 2000, items: 1 }, { list: 'unknown', bytes: 10, items: 1 }]);
    expect(stats.byCategory.map((c) => [c.title, c.bytes])).toEqual([['Downloads', 2000], ['Other', 10]]);
  });

  it('counts removed apps: the bundle by its Trash or brew event, the data from quarantine', () => {
    const m = manifest('run-app', [item(1, {
      findingId: 'app:com.acme.tool:~/Library/Application Support/Acme',
      ruleId: 'apps/remove-app',
      list: 'review',
      title: 'Application Support/Acme',
      bytes: 3000,
      state: 'purged',
      purgedAt: '2026-11-12T00:00:00Z',
    })]);
    const text = log(
      { at: '2026-11-10T10:00:00Z', event: 'request', findingId: 'app:com.acme.tool', path: '~/Applications/Acme.app', count: 1, reason: 'remove app' },
      { at: '2026-11-10T10:00:01Z', event: 'trash', findingId: 'app:com.acme.tool', path: '/Applications/Acme.app', bytes: 9000 },
      { at: '2026-11-10T10:00:02Z', event: 'command', findingId: 'app:com.other', bytes: 500, reason: 'brew uninstall --cask other' },
    );
    const stats = buildCleanupStats([m], text, NOW, RULES);
    expect(stats.trash.allTime).toEqual({ bytes: 9000, items: 1 });
    expect(stats.freed.allTime).toEqual({ bytes: 3500, items: 2 });
    expect(stats.byList).toEqual([{ list: 'review', bytes: 3500, items: 2 }]);
    expect(stats.byCategory).toEqual([{
      category: 'apps',
      title: 'Removed apps',
      bytes: 3500,
      items: 2,
      rules: [{ ruleId: 'apps/remove-app', title: 'Removed apps and their data', bytes: 3500, items: 2 }],
    }]);
  });

  it('splits freed space by how it came back; purges before the reason was recorded are unknown', () => {
    const manifests = [manifest('r1', [
      item(1, { state: 'purged', purgedAt: '2026-11-12T10:00:00Z', purgedBy: 'retention' }),
      item(2, { state: 'purged', purgedAt: '2026-11-12T10:00:00Z', bytes: 2000 }),
      item(3, { state: 'purged', purgedAt: '2026-11-12T10:00:00Z', bytes: 3000 }),
      item(4, { state: 'purged', purgedAt: '2026-11-12T10:00:00Z', bytes: 4000, purgedBy: 'permanent' }),
    ])];
    const text = log(
      // The manifest missed the reason for item 2; its log line has it.
      { at: '2026-11-12T10:00:00Z', event: 'purge', runId: 'r1', findingId: 'safe:package-caches/npm:2', bytes: 2000, purgedBy: 'chosen' },
      // A purge logged before purgedBy was recorded: no reason anywhere.
      { at: '2026-11-12T10:00:00Z', event: 'purge', runId: 'r1', findingId: 'safe:package-caches/npm:3', bytes: 3000 },
      // The manifest's reason wins over a log line that says something else.
      { at: '2026-11-12T10:00:00Z', event: 'purge', runId: 'r1', findingId: 'safe:package-caches/npm:4', bytes: 4000, purgedBy: 'chosen' },
      { at: '2026-11-13T10:00:00Z', event: 'command', ruleId: 'docker/build-cache', bytes: 5000 },
      { at: '2026-11-13T10:00:00Z', event: 'purge', runId: 'r2', findingId: 'safe:package-caches/npm:9', bytes: 6000, purgedBy: 'nonsense' },
    );
    expect(buildCleanupStats(manifests, text, NOW, RULES).freedBy).toEqual([
      { how: 'retention', bytes: 1000, items: 1 },
      { how: 'chosen', bytes: 2000, items: 1 },
      { how: 'permanent', bytes: 4000, items: 1 },
      { how: 'tool', bytes: 5000, items: 1 },
      { how: 'unknown', bytes: 9000, items: 2 },
    ]);
  });

  it('counts what a Time Machine snapshot may still hold, and the free space macOS reported', () => {
    const text = log(
      { at: '2026-11-03T10:00:00Z', event: 'command', ruleId: 'docker/build-cache', bytes: 5000, freeBefore: 100_000, freeAfter: 104_000 },
      { at: '2026-11-12T10:00:00Z', event: 'purge', runId: 'r1', findingId: 'safe:package-caches/npm:1', bytes: 1000, freeBefore: 50_000, freeAfter: 50_000 },
      { at: '2026-10-01T10:00:00Z', event: 'purge', runId: 'r1', findingId: 'safe:package-caches/npm:2', bytes: 2000 },
    );
    const stats = buildCleanupStats([], text, NOW, RULES, { snapshotDates: [new Date('2026-10-02T06:55:15Z'), new Date('2026-11-14T00:00:00Z')] });
    // Deleted after the oldest snapshot (2 Oct): the command and the first purge, not the 1 Oct purge.
    expect(stats.snapshotHold).toEqual({ since: '2026-10-02T06:55:15.000Z', bytes: 6000, items: 2 });
    expect(stats.measured).toEqual({ items: 2, deletedBytes: 6000, freeGainBytes: 4000 });
    expect(buildCleanupStats([], text, NOW, RULES).snapshotHold).toBeNull();
    expect(buildCleanupStats([], text, NOW, RULES, { snapshotDates: [new Date('2026-11-14T00:00:00Z')] }).snapshotHold).toBeNull();
  });

  it('names categories', () => {
    expect(categoryTitle('ml-models')).toBe('AI models');
    expect(categoryTitle('some-new-thing')).toBe('Some new thing');
  });
});

describe('readCleanupStats on a fake home', () => {
  it('never reads an action log that is a link (specs/20261221-122204-data-files-no-links/)', async () => {
    const elsewhere = await makeTempDir('mac-cleaner-stats-elsewhere-');
    const forged = path.join(elsewhere, 'forged.jsonl');
    const at = '2026-12-01T10:00:00.000Z';
    await writeFile(forged, `${JSON.stringify({ at, event: 'purge', runId: 'r', findingId: 'f', ruleId: 'test/a', bytes: 5_000, purgedBy: 'permanent' })}\n`);
    const home = await makeTempDir('mac-cleaner-stats-home-');
    await mkdir(path.dirname(actionLogFile(home)), { recursive: true });
    await symlink(forged, actionLogFile(home));
    const now = new Date('2026-12-02T10:00:00.000Z');
    const empty = await readCleanupStats(await makeTempDir('mac-cleaner-stats-empty-'), now);
    expect(await readCleanupStats(home, now)).toEqual(empty);
  });

  function rule(list: 'safe' | 'review', name: string): Rule {
    return {
      id: `test/${name}`,
      version: 1,
      list,
      title: `Cache ${name}`,
      why: 'w',
      after: 'a',
      ...(list === 'review' ? { risk: 'r' } : {}),
      action: { kind: 'quarantine' },
      sources: [],
      evidence: 'e',
      roots: (ctx) => [path.join(ctx.home, 'cache')],
      find: (ctx) => Promise.resolve({
        status: 'found',
        candidates: [{ key: name, path: path.join(ctx.home, 'cache', name), facts: [], blockedBy: [] }],
      }),
    };
  }

  it('matches what the removal module did: permanent is freed, quarantine is held, restore is not counted', async () => {
    const home = await makeTempDir('mac-cleaner-stats-home-');
    await writeTree(home, { 'cache/a/x.bin': 10_000, 'cache/b/y.bin': 20_000, 'cache/c/z.bin': 30_000 });
    const rules = [rule('safe', 'a'), rule('safe', 'b'), rule('safe', 'c')];
    const ctx = (): ScanContext => ({
      home,
      env: {},
      uid: process.getuid?.() ?? 0,
      system: fakeSystem({}),
      now: new Date(),
    });
    const report = await scan(rules, ctx());
    const id = (name: string): string => report.findings.find((f) => f.ruleId === `test/${name}`)!.id;
    const env = { ctx: ctx(), rules, report };

    const permanent = await removeFindings(env, { findingIds: [id('a')], mode: 'permanent' });
    const held = await removeFindings({ ...env, ctx: ctx() }, { findingIds: [id('b')], mode: 'quarantine' });
    const restored = await removeFindings({ ...env, ctx: ctx() }, { findingIds: [id('c')], mode: 'quarantine' });
    await restoreItems(home, restored.runId!);

    const stats = await readCleanupStats(home, new Date(), rules);
    const { manifests } = await listRuns(home);
    const quarantineHeld = manifests.flatMap((m) => m.items).filter((i) => i.state === 'moved').reduce((s, i) => s + i.bytes, 0);
    expect(stats.freed.allTime).toEqual({ bytes: permanent.items[0]!.bytes, items: 1 });
    expect(stats.freed.thisMonth.bytes).toBe(permanent.items[0]!.bytes);
    expect(stats.held).toEqual({ bytes: held.items[0]!.bytes, items: 1 });
    expect(stats.held.bytes).toBe(quarantineHeld);
    expect(stats.restored).toEqual({ bytes: restored.items[0]!.bytes, items: 1 });
    expect(stats.byCategory[0]!.rules[0]!.title).toBe('Cache a');
    expect(stats.sources.damagedLogLines).toBe(0);
    expect(stats.freedBy).toEqual([{ how: 'permanent', bytes: permanent.items[0]!.bytes, items: 1 }]);

    // A partly written last line does not break anything.
    await writeFile(actionLogFile(home), '{"at":"2026', { flag: 'a' });
    expect((await readCleanupStats(home, new Date(), rules)).freed.allTime.bytes).toBe(permanent.items[0]!.bytes);
  });

  it('is empty for a home that never removed anything', async () => {
    const home = await makeTempDir('mac-cleaner-stats-empty-');
    const stats = await readCleanupStats(home, NOW);
    expect(stats.freed.allTime.items + stats.held.items + stats.trash.allTime.items).toBe(0);
  });
});
