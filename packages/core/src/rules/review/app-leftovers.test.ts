import { chmod, lstat, readdir, symlink, utimes } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { setDisplayLocale } from '../../format.ts';
import { removeFindings } from '../../removal/guard.ts';
import { scan } from '../../scanner.ts';
import type { FakeSystemOptions } from '../../testing/fake-system.ts';
import { makeTempDir, writeTree } from '../../testing/fixture.ts';
import { looksLikeAppBundleId, relatedInstalledApp, vendorOf } from '../shared/bundle-ids.ts';
import type { ScanContext } from '../types.ts';
import { leftoverAppSupport, leftoverCaches, leftoverContainers } from './app-leftovers.ts';
import { testContext } from '../test-context.ts';

const RULES = [leftoverAppSupport, leftoverContainers, leftoverCaches];
const DAY = 86_400_000;
const INSTALLED = ['com.example.installed', 'org.other.tool'];

async function context(system: FakeSystemOptions = {}, home?: string): Promise<ScanContext> {
  return testContext({ installed: INSTALLED, ...system }, home === undefined ? {} : { home });
}

/** Sets the modification time of a folder and everything inside it. */
async function age(target: string, days: number): Promise<void> {
  const when = new Date(Date.now() - days * DAY);
  const stats = await lstat(target);
  if (stats.isDirectory()) {
    for (const name of await readdir(target)) {
      await age(path.join(target, name), days);
    }
  }
  if (!stats.isSymbolicLink()) {
    await utimes(target, when, when);
  }
}

/** Creates leftovers below ~/Library and makes them `days` old. */
async function leftovers(home: string, tree: Record<string, string | number | null>, days = 60): Promise<void> {
  await writeTree(path.join(home, 'Library'), tree);
  for (const top of new Set(Object.keys(tree).map((p) => p.split('/').slice(0, 2).join('/')))) {
    await age(path.join(home, 'Library', top), days);
  }
}

const locked: string[] = [];
afterEach(async () => {
  for (const folder of locked.splice(0)) {
    await chmod(folder, 0o755);
  }
});

describe('bundle ID names', () => {
  it('accepts app bundle IDs and rejects Apple, groups, team IDs, tools and other names', () => {
    for (const id of ['com.example.app', 'de.firma.Tool', 'us.zoom.xos', 'io.github.someone.app', 'app.vendor.thing']) {
      expect(looksLikeAppBundleId(id), id).toBe(true);
    }
    for (const name of [
      'com.apple.Safari',
      'is.workflow.my.app',
      'group.com.example',
      'ABCDE12345.com.example.app',
      'systemgroup.com.apple.x',
      'jetbrains.iu.251',
      'main.kts.compiled.cache',
      'com.example',
      'Some App',
      'com.amazonaws.jsii',
      'org.swift.swiftpm',
      'com.example.app.ShipIt',
    ]) {
      expect(looksLikeAppBundleId(name), name).toBe(false);
    }
  });

  it('relates helpers, extensions and same-vendor apps to an installed app', () => {
    const installed = new Set(['com.vendor.app', 'com.electron.chat', 'com.todesktop.abc123']);
    expect(relatedInstalledApp('com.vendor.app', installed)).toMatch(/has this bundle ID/);
    expect(relatedInstalledApp('COM.Vendor.App', installed)).toMatch(/has this bundle ID/);
    expect(relatedInstalledApp('com.vendor.app.helper', installed)).toMatch(/belongs to the installed com.vendor.app/);
    expect(relatedInstalledApp('com.vendor', new Set(['com.vendor.app.x']))).not.toBeNull();
    expect(relatedInstalledApp('com.vendor.updater', installed)).toMatch(/another app from com.vendor/);
    // Shared hosting prefixes need the third label to match.
    expect(relatedInstalledApp('com.electron.notes', installed)).toBeNull();
    expect(relatedInstalledApp('com.electron.chat.helper', installed)).not.toBeNull();
    expect(relatedInstalledApp('com.todesktop.xyz789', installed)).toBeNull();
    expect(relatedInstalledApp('org.unrelated.app', installed)).toBeNull();
    expect(vendorOf('io.github.someone.app')).toBe('io.github.someone');
  });
});

describe('Leftovers of uninstalled apps', () => {
  it('offers the cache, data and container of an app nobody has, each naming the others', async () => {
    const ctx = await context();
    await leftovers(ctx.home, {
      'Caches/com.gone.app/Cache.db': 2000,
      'Application Support/com.gone.app/library.sqlite': 5000,
      'Containers/com.gone.app/Data/Library/Preferences/x.plist': 'x',
    });
    const report = await scan(RULES, ctx);
    expect(report.errors).toEqual([]);
    expect(report.findings.map((f) => [f.ruleId, f.displayPath, f.list, f.action.kind]).sort()).toEqual([
      ['app-leftovers/app-support', '~/Library/Application Support/com.gone.app', 'review', 'quarantine'],
      ['app-leftovers/caches', '~/Library/Caches/com.gone.app', 'review', 'quarantine'],
      ['app-leftovers/containers', '~/Library/Containers/com.gone.app', 'review', 'quarantine'],
    ]);
    const cache = report.findings.find((f) => f.ruleId === 'app-leftovers/caches')!;
    expect(cache.title).toBe('Cache of com.gone.app');
    expect(cache.blockedBy).toEqual([]);
    expect(cache.warnings.length).toBeGreaterThan(0);
    expect(cache.facts.join('\n')).toMatch(/Unchanged for (59|60) days/);
    expect(cache.facts.join('\n')).toMatch(/Other leftovers of com.gone.app: ~\/Library\/Application Support\/com.gone.app .*~\/Library\/Containers\/com.gone.app/);
  });

  it('writes the age in the display locale (mac-region-formats FR-004)', async () => {
    const ctx = await context();
    await leftovers(ctx.home, { 'Caches/com.gone.app/Cache.db': 2000 }, 1500);
    setDisplayLocale('de-DE');
    try {
      const report = await scan(RULES, ctx);
      expect(report.findings[0]!.facts.join('\n')).toMatch(/Unchanged for 1\.(499|500) days/);
    } finally {
      setDisplayLocale(undefined);
    }
  });

  it('leaves data of installed apps, their helpers and same-vendor apps alone', async () => {
    const ctx = await context({ installed: ['com.example.installed', 'com.electron.chat'] });
    await leftovers(ctx.home, {
      'Caches/com.example.installed/a': 'x',
      'Caches/COM.EXAMPLE.INSTALLED.Helper/a': 'x',
      'Application Support/com.example.updater/a': 'x',
      'Containers/com.example.installed.extension/Data/a': 'x',
      'Caches/com.electron.notes/a': 'x',
    });
    const report = await scan(RULES, ctx);
    expect(report.findings.map((f) => f.displayPath)).toEqual(['~/Library/Caches/com.electron.notes']);
  });

  it('leaves the data of a running app alone, and waits when running apps cannot be listed', async () => {
    const running = await context({ bundleIds: ['com.gone.app'] });
    await leftovers(running.home, { 'Caches/com.gone.app/a': 'x' });
    expect((await scan(RULES, running)).findings).toEqual([]);

    const unknown = await context({ bundleIds: null });
    await leftovers(unknown.home, { 'Caches/com.gone.app/a': 'x' });
    const report = await scan(RULES, unknown);
    expect(report.findings[0]!.blockedBy).toEqual(['Could not check which apps are running']);
    expect(report.findings[0]!.facts.join('\n')).not.toMatch(/running apps/);
  });

  it('offers nothing when the installed apps cannot be listed', async () => {
    const ctx = await context({ installed: null });
    await leftovers(ctx.home, { 'Caches/com.gone.app/a': 'x' });
    const report = await scan(RULES, ctx);
    expect(report.findings).toEqual([]);
    expect(report.notChecked.map((p) => p.ruleId).sort()).toEqual(RULES.map((r) => r.id).sort());
  });

  it('says "not checked" for a place it cannot read, such as Containers without Full Disk Access', async () => {
    const ctx = await context();
    await leftovers(ctx.home, { 'Containers/com.gone.app/Data/x': 'x', 'Caches/com.gone.app/x': 'x' });
    const containers = path.join(ctx.home, 'Library/Containers');
    await chmod(containers, 0o000);
    locked.push(containers);
    const report = await scan(RULES, ctx);
    expect(report.notChecked.map((p) => p.ruleId)).toEqual(['app-leftovers/containers']);
    expect(report.notChecked[0]!.message).toMatch(/~\/Library\/Containers could not be read/);
    expect(report.findings.map((f) => f.ruleId)).toEqual(['app-leftovers/caches']);
  });

  it('offers nothing for an ID Spotlight finds, or when Spotlight cannot be asked', async () => {
    const found = await context({ apps: { 'com.gone.app': ['/Volumes/External/Gone.app'] } });
    await leftovers(found.home, { 'Caches/com.gone.app/a': 'x' });
    expect((await scan(RULES, found)).findings).toEqual([]);

    const unknown = await context({ apps: null });
    await leftovers(unknown.home, { 'Caches/com.gone.app/a': 'x' });
    expect((await scan(RULES, unknown)).findings).toEqual([]);
  });

  it('waits 30 days after the last change anywhere inside', async () => {
    const ctx = await context();
    await leftovers(ctx.home, { 'Caches/com.gone.app/old': 'x', 'Caches/com.fresh.app/a': 'x' }, 60);
    await age(path.join(ctx.home, 'Library/Caches/com.fresh.app'), 10);
    // Deep change: the folder is old, one file inside is new.
    await leftovers(ctx.home, { 'Application Support/com.deep.app/sub/old': 'x' }, 90);
    await age(path.join(ctx.home, 'Library/Application Support/com.deep.app/sub/old'), 2);
    const report = await scan(RULES, ctx);
    expect(report.findings.map((f) => f.displayPath)).toEqual(['~/Library/Caches/com.gone.app']);
  });

  it('never offers Apple’s, group, team-ID, tool or name-only folders, files or links', async () => {
    const ctx = await context();
    const elsewhere = await makeTempDir('mac-cleaner-elsewhere-');
    await writeTree(elsewhere, { a: 'x' });
    await leftovers(ctx.home, {
      'Caches/com.apple.Safari/a': 'x',
      'Caches/com.amazonaws.jsii/a': 'x',
      'Caches/com.gone.app.ShipIt/update.zip': 'x',
      'Caches/com.gone.file': 'not a folder',
      'Application Support/Some App/a': 'x',
      'Application Support/jetbrains.iu.251/a': 'x',
      'Containers/ABCDE12345.com.gone.app/a': 'x',
      'Containers/group.com.gone.app/a': 'x',
    });
    await symlink(elsewhere, path.join(ctx.home, 'Library/Caches/com.linked.app'));
    const report = await scan(RULES, ctx);
    expect(report.findings).toEqual([]);
    expect(report.errors).toEqual([]);
  });

  it('does not offer a folder it cannot read completely', async () => {
    const ctx = await context();
    await leftovers(ctx.home, { 'Containers/com.gone.app/Data/private/a': 'x' });
    const inner = path.join(ctx.home, 'Library/Containers/com.gone.app/Data/private');
    await chmod(inner, 0o000);
    locked.push(inner);
    expect((await scan(RULES, ctx)).findings).toEqual([]);
  });

  it('skips the item at removal time when the app is installed again', async () => {
    const ctx = await context();
    await leftovers(ctx.home, { 'Caches/com.gone.app/a': 'x' });
    const report = await scan(RULES, ctx);
    const id = report.findings[0]!.id;
    const request = { findingIds: [id], mode: 'quarantine' as const, confirmation: { typed: 'delete', acknowledged: [id] } };

    const reinstalled = await context({ installed: [...INSTALLED, 'com.gone.app'] }, ctx.home);
    const result = await removeFindings({ ctx: reinstalled, rules: RULES, report }, request);
    expect(result.items[0]).toMatchObject({ status: 'skipped', reason: 'The rule no longer finds it; scan again' });
    expect((await lstat(path.join(ctx.home, 'Library/Caches/com.gone.app'))).isDirectory()).toBe(true);

    const unknown = await context({ installed: null }, ctx.home);
    expect((await removeFindings({ ctx: unknown, rules: RULES, report }, request)).items[0]!.status).toBe('skipped');

    const still = await context({}, ctx.home);
    expect((await removeFindings({ ctx: still, rules: RULES, report }, request)).items[0]!.status).toBe('moved');
  });

  it('leaves a shared library folder alone while an installed app has a subfolder in it', async () => {
    const ctx = await context();
    await leftovers(ctx.home, {
      'Caches/com.crashkit.data/com.example.installed/report': 'x',
      'Caches/com.crashkit.data/com.gone.app/report': 'x',
      'Caches/com.unused.sdk/com.gone.app/report': 'x',
    });
    const report = await scan(RULES, ctx);
    expect(report.findings.map((f) => f.displayPath)).toEqual(['~/Library/Caches/com.unused.sdk']);
  });

  it('never puts the contents of app data into the report', async () => {
    const ctx = await context();
    const token = 'sk-live-0123456789abcdef';
    await leftovers(ctx.home, { 'Application Support/com.gone.app/credentials.json': `{"token":"${token}"}` });
    const report = await scan(RULES, ctx);
    expect(report.findings.map((f) => f.displayPath)).toEqual(['~/Library/Application Support/com.gone.app']);
    expect(JSON.stringify(report)).not.toContain(token);
  });

  it('leaves an item in place, with the reason, when the move is refused, and moves the others', async () => {
    const ctx = await context();
    await leftovers(ctx.home, { 'Containers/com.gone.app/Data/a': 'x', 'Caches/com.gone.app/a': 'x' });
    const report = await scan(RULES, ctx);
    const ids = report.findings.map((f) => f.id);
    expect(ids).toHaveLength(2);
    // Stands in for macOS refusing to move another app's container.
    const containers = path.join(ctx.home, 'Library/Containers');
    await chmod(containers, 0o555);
    locked.push(containers);
    const result = await removeFindings(
      { ctx: await context({}, ctx.home), rules: RULES, report },
      { findingIds: ids, mode: 'quarantine', confirmation: { typed: 'delete', acknowledged: ids } },
    );
    const pathOf = (id: string): string | undefined => report.findings.find((f) => f.id === id)?.displayPath;
    const byPath = new Map(result.items.map((item) => [pathOf(item.findingId), item]));
    // The rename itself was refused and the folder is still in its place: skipped, not failed.
    expect(byPath.get('~/Library/Containers/com.gone.app')).toMatchObject({ status: 'skipped' });
    expect(byPath.get('~/Library/Containers/com.gone.app')!.reason).toMatch(/EACCES|permission/i);
    expect(byPath.get('~/Library/Caches/com.gone.app')).toMatchObject({ status: 'moved' });
    expect((await lstat(path.join(containers, 'com.gone.app'))).isDirectory()).toBe(true);
  });
});
