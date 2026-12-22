import { chmod, lstat, readdir, symlink, utimes } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { isStrictlyInside } from '../../paths.ts';
import { scan } from '../../scanner.ts';
import { fakeSystem, proc } from '../../testing/fake-system.ts';
import type { FakeSystemOptions } from '../../testing/fake-system.ts';
import { makeTempDir, writeTree } from '../../testing/fixture.ts';
import { RULES } from '../index.ts';
import type { Rule, ScanContext } from '../types.ts';
import { iosBackupsOld, olderBackups } from './ios-backups.ts';
import { macosInstallers, majorVersion, versionFact } from './macos-installers.ts';
import { oldCrashReports, oldUserLogs } from './old-logs.ts';
import { unnamedCachesRule } from './unnamed-caches.ts';
import { xcodeDerivedData } from './xcode-derived-data.ts';
import { runtimeLabel, simctlCandidates, unavailableDevices, xcodeUnavailableSimulators } from './xcode-unavailable-simulators.ts';
import { testContext } from '../test-context.ts';

/** Sets the modification time of `target` and everything inside it to `days` ago. */
async function age(target: string, days: number): Promise<void> {
  // An hour more, so a test's "60 days" is not 59.99 by the time the rule looks.
  const when = new Date(Date.now() - days * 86_400_000 - 3_600_000);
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

const unnamedCaches = (): Rule => RULES.find((r) => r.id === 'app-caches/unnamed')!;

describe('old crash reports', () => {
  it('offers reports older than 30 days, in Retired too, never newer ones, links or folders', async () => {
    const ctx = await testContext();
    const reports = path.join(ctx.home, 'Library/Logs/DiagnosticReports');
    await writeTree(reports, {
      'Old App-2026-09-01-101010.ips': 'old',
      'New App-2026-12-01-101010.ips': 'new',
      'Retired/Gone-2026-08-01-101010.ips': 'retired',
      'Other/Inner-2026-08-01.ips': 'not looked at',
    });
    await age(path.join(reports, 'Old App-2026-09-01-101010.ips'), 60);
    await age(path.join(reports, 'Retired'), 90);
    await age(path.join(reports, 'Other'), 90);
    await symlink(path.join(reports, 'Old App-2026-09-01-101010.ips'), path.join(reports, 'link.ips'));
    await age(reports, 1);
    await age(path.join(reports, 'New App-2026-12-01-101010.ips'), 2);
    await age(path.join(reports, 'Old App-2026-09-01-101010.ips'), 60);
    await age(path.join(reports, 'Retired'), 90);

    const report = await scan([oldCrashReports], ctx);
    expect(report.errors).toEqual([]);
    expect(report.findings.map((f) => f.displayPath).sort()).toEqual([
      '~/Library/Logs/DiagnosticReports/Old App-2026-09-01-101010.ips',
      '~/Library/Logs/DiagnosticReports/Retired/Gone-2026-08-01-101010.ips',
    ]);
    const old = report.findings.find((f) => f.displayPath?.includes('Old App'))!;
    expect(old.list).toBe('review');
    expect(old.facts[0]).toMatch(/Unchanged for 60 days/);
    expect(old.warnings.length).toBeGreaterThan(0);
    // One row for all of them, Retired included, counted as reports.
    expect(new Set(report.findings.map((f) => f.group?.id))).toEqual(new Set(['logs/crash-reports-old#DiagnosticReports']));
    expect(old.group).toMatchObject({ title: 'Old crash reports', displayPath: '~/Library/Logs/DiagnosticReports' });
    expect(oldCrashReports.memberNoun).toEqual({ one: 'report', many: 'reports' });
  });

  it('says when the Retired folder could not be read', async () => {
    const ctx = await testContext();
    const reports = path.join(ctx.home, 'Library/Logs/DiagnosticReports');
    await writeTree(reports, { 'Old App-2026-09-01-101010.ips': 'old', 'Retired/Gone-2026-08-01-101010.ips': 'retired' });
    await chmod(path.join(reports, 'Retired'), 0o000);
    try {
      const found = await scan([oldCrashReports], ctx);
      expect(found.findings).toEqual([]);
      expect(found.nothingFound[0]?.message).toMatch(/the Retired folder could not be read/);
      await age(path.join(reports, 'Old App-2026-09-01-101010.ips'), 60);
      const report = await scan([oldCrashReports], ctx);
      expect(report.findings[0]!.facts).toContain('The Retired folder could not be read; reports there are not listed');
    } finally {
      await chmod(path.join(reports, 'Retired'), 0o755);
    }
  });

  it('says so when there is no DiagnosticReports folder', async () => {
    const ctx = await testContext();
    const report = await scan([oldCrashReports], ctx);
    expect(report.nothingFound[0]?.message).toMatch(/no DiagnosticReports/);
  });
});

describe('old user logs', () => {
  it('offers log folders and files unchanged for 30 days, never reports, our own log or recent ones', async () => {
    const ctx = await testContext();
    const logs = path.join(ctx.home, 'Library/Logs');
    await writeTree(logs, {
      'Old Tool/run.log': 'x',
      'Busy Tool/old.log': 'x',
      'Busy Tool/today.log': 'x',
      'old-file.log': 'x',
      'DiagnosticReports/a.ips': 'x',
      'MacCleaner/actions.jsonl': '{}',
    });
    await age(logs, 90);
    await age(path.join(logs, 'Busy Tool/today.log'), 0);

    const report = await scan([oldUserLogs], ctx);
    expect(report.errors).toEqual([]);
    expect(report.findings.map((f) => [f.title, f.displayPath])).toEqual([
      ['Logs in Old Tool', '~/Library/Logs/Old Tool'],
      ['Log old-file.log', '~/Library/Logs/old-file.log'],
    ]);
    expect(report.findings[0]!.facts[0]).toMatch(/nothing inside changed/);
  });

  it('names recent logs and folders it could not read completely apart when it offers nothing', async () => {
    const ctx = await testContext();
    const logs = path.join(ctx.home, 'Library/Logs');
    await writeTree(logs, { 'Recent Tool/today.log': 'x', 'Closed Tool/inner/old.log': 'x' });
    await age(path.join(logs, 'Closed Tool'), 90);
    await chmod(path.join(logs, 'Closed Tool/inner'), 0o000);
    try {
      const report = await scan([oldUserLogs], ctx);
      expect(report.nothingFound[0]?.message)
        .toBe('No logs unchanged for 30 days (1 changed more recently; 1 could not be read completely)');
    } finally {
      await chmod(path.join(logs, 'Closed Tool/inner'), 0o755);
    }
  });
});

describe('unnamed caches', () => {
  async function cachesHome(system: FakeSystemOptions = {}): Promise<ScanContext> {
    const apps = await makeTempDir('mac-cleaner-apps-');
    await writeTree(apps, { 'Claude.app/Contents/Info.plist': '<plist/>' });
    const ctx = await testContext({ installed: ['com.vendor.app'], ...system }, { appFolders: [apps] });
    const caches = path.join(ctx.home, 'Library/Caches');
    await writeTree(caches, {
      'Old Tool/data.bin': 1000,
      'Fresh Tool/data.bin': 1000,
      'com.vendor.App/Cache.db': 1000,
      'com.gone.App/Cache.db': 1000,
      'com.vendor.App.ShipIt/update.zip': 1000,
      'com.apple.Safari/Cache.db': 1000,
      'CloudKit/data': 1000,
      'Claude/Cache_Data/x': 1000,
      'Google/Chrome/Default/Cache/x': 1000,
      'JetBrains/IntelliJIdea2024.1/caches/x': 1000,
      'ms-playwright/.links/x': 'x',
      'pip/http-v2/x': 1000,
      'Yarn/v6/x': 1000,
      'MacCleaner/x': 1000,
      'com.apple.nsservicescache.plist': 'x',
      // Tool folders that hold user data or a key next to their caches (sections 37 to 39).
      'pypoetry/virtualenvs/app-AbCdEf12-py3.12/pyvenv.cfg': 'x',
      'pypoetry/artifacts/aa/bb/x.whl': 1000,
      'deno/location_data/0123abcd/local_storage': 'x',
      'deno/deno_history.txt': 'x',
      'deno/npm/registry.npmjs.org/x/index.js': 1000,
      'pipx/.run-key': 'SECRET-RUN-KEY-BYTES',
      'pipx/0123456789abcde/pyvenv.cfg': 'x',
    });
    await age(caches, 60);
    await age(path.join(caches, 'Fresh Tool'), 1);
    await symlink(path.join(caches, 'Old Tool'), path.join(caches, 'Linked Tool'));
    return { ...ctx, appFolders: [apps] };
  }

  it('offers only caches no other rule speaks for, never Apple\'s, leftovers or files', async () => {
    const ctx = await cachesHome();
    const report = await scan([unnamedCaches()], ctx);
    expect(report.errors).toEqual([]);
    expect(report.findings.map((f) => [f.title, f.displayPath, f.blockedBy])).toEqual([
      ['Cache of Claude', '~/Library/Caches/Claude', []],
      ['Cache folder Old Tool', '~/Library/Caches/Old Tool', []],
      ['Cache of com.vendor.App', '~/Library/Caches/com.vendor.App', []],
    ]);
    const unknown = report.findings.find((f) => f.title === 'Cache folder Old Tool')!;
    expect(unknown.list).toBe('review');
    expect(unknown.warnings.some((w) => w.includes('cannot tell which app'))).toBe(true);
    expect(unknown.facts.join(' ')).toMatch(/Nothing inside changed for 60 days/);
    expect(report.nothingFound).toEqual([]);
  });

  it('waits while the owning app runs, and when that cannot be checked', async () => {
    const running = await cachesHome({ bundleIds: ['com.vendor.App'] });
    const apps = running.appFolders![0]!;
    const withClaude: ScanContext = {
      ...running,
      system: fakeSystem({
        installed: ['com.vendor.app'],
        bundleIds: ['com.vendor.App'],
        processes: [proc(`${apps}/Claude.app/Contents/MacOS/Claude`)],
      }),
    };
    const report = await scan([unnamedCaches()], withClaude);
    const blocked = Object.fromEntries(report.findings.map((f) => [f.title, f.blockedBy]));
    expect(blocked['Cache of com.vendor.App']?.[0]).toMatch(/is running/);
    expect(blocked['Cache of Claude']?.[0]).toMatch(/Claude is running \(1 process\)/);
    expect(blocked['Cache folder Old Tool']).toEqual([]);

    const unknown = await cachesHome({ bundleIds: null, processes: null });
    const unsure = await scan([unnamedCaches()], unknown);
    for (const finding of unsure.findings.filter((f) => !f.title.startsWith('Cache folder'))) {
      expect(finding.blockedBy[0]).toMatch(/Could not check/);
    }
  });

  it('does not look when the installed apps cannot be listed', async () => {
    const ctx = await cachesHome({ installed: null });
    const report = await scan([unnamedCaches()], ctx);
    expect(report.findings).toEqual([]);
    expect(report.notChecked[0]?.message).toMatch(/installed apps/);
  });

  it('never offers a folder another rule found or holds back (every rule, one home)', async () => {
    const ctx = await cachesHome();
    // The System rules read a fixture system root, never the real /Library.
    const systemRoot = await makeTempDir('mac-cleaner-system-');
    const report = await scan(RULES, { ...ctx, systemRoot });
    expect(report.errors).toEqual([]);
    // User data and keys in tool cache folders: no rule offers them, nor a folder around them.
    const caches = path.join(ctx.home, 'Library/Caches');
    for (const kept of ['pypoetry/virtualenvs', 'deno/location_data', 'deno/deno_history.txt', 'pipx/.run-key']) {
      const full = path.join(caches, kept);
      for (const finding of report.findings.filter((f) => f.path !== undefined)) {
        expect(finding.path === full || isStrictlyInside(full, finding.path!) || isStrictlyInside(finding.path!, full), `${finding.ruleId}: ${finding.path!}`)
          .toBe(false);
      }
    }
    expect(JSON.stringify(report)).not.toContain('SECRET-RUN-KEY-BYTES');
    expect(report.findings.filter((f) => f.ruleId.startsWith('package-caches/')).map((f) => f.displayPath)).toEqual(expect.arrayContaining([
      '~/Library/Caches/pypoetry/artifacts',
      '~/Library/Caches/deno/npm',
      '~/Library/Caches/pipx/0123456789abcde',
    ]));
    const mine = report.findings.filter((f) => f.ruleId === 'app-caches/unnamed' && f.path !== undefined);
    const others = report.findings.filter((f) => f.ruleId !== 'app-caches/unnamed' && f.path !== undefined);
    expect(mine.length).toBeGreaterThan(0);
    expect(others.length).toBeGreaterThan(0);
    for (const a of mine) {
      for (const b of others) {
        expect(a.path === b.path || isStrictlyInside(a.path!, b.path!) || isStrictlyInside(b.path!, a.path!), `${a.path!} / ${b.path!}`)
          .toBe(false);
      }
    }
  });

  it('every rule with a folder inside ~/Library/Caches says which one it claims', async () => {
    const ctx = await cachesHome();
    const caches = path.join(ctx.home, 'Library/Caches');
    // Rules whose roots are all of Caches judge each folder by its name: they are handled by name.
    const byName = new Set(['app-caches/unnamed', 'app-caches/update-downloads', 'app-leftovers/caches']);
    for (const rule of RULES.filter((r) => !byName.has(r.id))) {
      const roots = await rule.roots(ctx);
      if (roots.some((root) => root === caches || isStrictlyInside(root, caches))) {
        expect(rule.claims, rule.id).toBeDefined();
      }
    }
    const lister = unnamedCachesRule(() => []);
    const alone = await scan([lister], ctx);
    // Without the other rules' claims, their folders would be offered: the claims do the work.
    expect(alone.findings.map((f) => f.displayPath)).toEqual(expect.arrayContaining([
      '~/Library/Caches/pip',
      '~/Library/Caches/pypoetry',
      '~/Library/Caches/deno',
      '~/Library/Caches/pipx',
    ]));
  });
});

describe('macOS installers', () => {
  it('reports each installer with its size and version against the running macOS, never a path to remove', async () => {
    const apps = await makeTempDir('mac-cleaner-apps-');
    await writeTree(apps, {
      'Install macOS Sonoma.app/Contents/SharedSupport/SharedSupport.dmg': 50_000,
      'Install macOS Tahoe beta.app/Contents/Info.plist': '<plist/>',
      'Install macOS Mystery.app/Contents/Info.plist': '<plist/>',
      'Install Something Else.app/Contents/Info.plist': '<plist/>',
    });
    const ctx = await testContext({
      tool: (candidates, args) => (candidates[0] === '/usr/bin/sw_vers' && args[0] === '-productVersion'
        ? { exitCode: 0, stdout: '15.6.1\n' }
        : null),
    }, { appFolders: [apps] });
    const report = await scan([macosInstallers], ctx);
    expect(report.errors).toEqual([]);
    expect(report.findings.map((f) => f.title).sort()).toEqual([
      'Install macOS Mystery',
      'Install macOS Sonoma',
      'Install macOS Tahoe beta',
    ]);
    const [mystery, sonoma, tahoe] = [...report.findings].sort((a, b) => a.title.localeCompare(b.title));
    expect(sonoma!.facts[0]).toBe('Installs macOS Sonoma (14), older than the macOS 15.6.1 you run');
    expect(tahoe!.facts[0]).toMatch(/newer than the macOS 15\.6\.1/);
    expect(mystery!.facts[0]).toMatch(/not compared/);
    expect(sonoma!.bytes).toBeGreaterThan(40_000);
    for (const finding of report.findings) {
      expect(finding.path).toBeUndefined();
      expect(finding.action.kind).toBe('report');
      expect(finding.list).toBe('review');
    }
  });

  it('names an installer in ~/Applications with ~, and gives a lower bound when files could not be read', async () => {
    const ctx = await testContext({}, {});
    const apps = path.join(ctx.home, 'Applications');
    await writeTree(apps, { 'Install OS X Mavericks.app/Contents/SharedSupport/InstallESD.dmg': 50_000 });
    const closed = path.join(apps, 'Install OS X Mavericks.app/Contents/SharedSupport');
    await chmod(closed, 0o000);
    try {
      const outcome = await macosInstallers.find({ ...ctx, appFolders: [apps] });
      expect(outcome.status).toBe('found');
      const candidate = outcome.status === 'found' ? outcome.candidates[0] : undefined;
      expect(candidate?.facts).toContain('In ~/Applications/Install OS X Mavericks.app');
      expect(candidate?.facts[0]).toMatch(/Installs macOS Mavericks \(10\.9\)/);
      expect(candidate?.bytesPartial).toBe(true);
    } finally {
      await chmod(closed, 0o755);
    }
  });

  it('compares major versions only, and says when the running version is unknown', () => {
    expect(majorVersion('10.15.7')).toBe('10.15');
    expect(majorVersion('26.1')).toBe('26');
    expect(majorVersion('garbage')).toBeNull();
    expect(versionFact('Sequoia', '15', '15.6')).toMatch(/the same version/);
    expect(versionFact('Catalina', '10.15', '10.14.6')).toMatch(/newer/);
    expect(versionFact('Sequoia', '15', null)).toMatch(/could not be read/);
  });
});

describe('older iPhone and iPad backups', () => {
  const PHONE = '+49 170 0000000';
  const BACKUPS = 'Library/Application Support/MobileSync/Backup';
  const values: Record<string, Record<string, string>> = {
    'aaaa': { 'Device Name': 'Test iPhone', 'Last Backup Date': '2026-11-30T10:00:00Z', 'Unique Identifier': 'AAAA' },
    'aaaa-20250101-101010': { 'Device Name': 'Test iPhone', 'Last Backup Date': '2025-01-01T10:10:10Z', 'Unique Identifier': 'AAAA' },
    'bbbb': { 'Device Name': 'Old iPad', 'Last Backup Date': '2023-05-01T08:00:00Z', 'Unique Identifier': 'BBBB' },
  };
  type Tool = NonNullable<FakeSystemOptions['tool']>;
  const plutil = (unreadable: string | null = null): Tool => (candidates, args) => {
    if (candidates[0] !== '/usr/bin/plutil' || args[0] !== '-extract') {
      return null;
    }
    const folder = path.basename(path.dirname(args.at(-1) ?? ''));
    const value = folder === unreadable ? undefined : values[folder]?.[args[1] ?? ''];
    return value === undefined ? { exitCode: 1, stdout: '' } : { exitCode: 0, stdout: `${value}\n` };
  };
  type Entry = [string, string | number];
  const tree: Record<string, string | number> = Object.fromEntries(Object.keys(values).flatMap((name): Entry[] => [
    [`${BACKUPS}/${name}/Info.plist`, `<plist><key>Phone Number</key><string>${PHONE}</string></plist>`],
    [`${BACKUPS}/${name}/Manifest.db`, 5000],
  ]));

  it('says how many backup folders it did not read: links and other users\' folders', async () => {
    const ctx = await testContext({ tool: plutil() });
    await writeTree(ctx.home, tree);
    const elsewhere = await makeTempDir('mac-cleaner-backup-');
    await symlink(elsewhere, path.join(ctx.home, BACKUPS, 'cccc'));
    const report = await scan([iosBackupsOld], ctx);
    expect(report.findings.map((f) => f.title)).toEqual(['Backup of Test iPhone from 2025-01-01']);
    expect(report.findings[0]!.facts).toContain('1 backup folder that is a link or belongs to another user was not read');
  });

  it('keeps the newest backup of each device and offers the older one, archived, with a warning', async () => {
    const ctx = await testContext({ tool: plutil() });
    await writeTree(ctx.home, tree);
    const report = await scan([iosBackupsOld], ctx);
    expect(report.errors).toEqual([]);
    expect(report.findings.map((f) => [f.title, f.displayPath])).toEqual([
      ['Backup of Test iPhone from 2025-01-01', `~/${BACKUPS}/aaaa-20250101-101010`],
    ]);
    const [finding] = report.findings;
    expect(finding!.facts).toContain('A newer backup of this device, from 2026-11-30, is kept');
    expect(finding!.warnings.some((w) => w.includes('archived backup'))).toBe(true);
    expect(JSON.stringify(report)).not.toContain(PHONE);
  });

  it('offers nothing when a backup cannot be read, or the folder needs Full Disk Access', async () => {
    const ctx = await testContext({ tool: plutil('aaaa') });
    await writeTree(ctx.home, tree);
    const report = await scan([iosBackupsOld], ctx);
    expect(report.findings).toEqual([]);
    expect(report.notChecked[0]?.message).toMatch(/could not be read/);

    const locked = await testContext({ tool: plutil() });
    await writeTree(locked.home, tree);
    const root = path.join(locked.home, BACKUPS);
    await chmod(root, 0o000);
    try {
      const denied = await scan([iosBackupsOld], locked);
      expect(denied.notChecked[0]?.message).toMatch(/Full Disk Access/);
    } finally {
      await chmod(root, 0o755);
    }
  });

  it('picks the newest per device by the backup date', () => {
    const backup = (device: string, date: string): Parameters<typeof olderBackups>[0][number] => ({
      folder: `/x/${device}-${date}`,
      name: device,
      device,
      deviceName: device,
      date: new Date(date),
      archived: false,
    });
    const { offered } = olderBackups([backup('a', '2024-01-01'), backup('a', '2025-01-01'), backup('b', '2020-01-01')]);
    expect(offered.map((b) => b.folder)).toEqual(['/x/a-2024-01-01']);
  });
});

describe('unavailable simulators', () => {
  const BETA = '/Applications/Xcode-beta.app/Contents/Developer';

  it('reports the devices simctl marks unavailable with their size and Apple\'s command', async () => {
    const ctx = await testContext();
    const devices = path.join(ctx.home, 'Library/Developer/CoreSimulator/Devices');
    await writeTree(devices, { 'U1/data/x': 20_000, 'U2/data/x': 20_000 });
    const json = JSON.stringify({
      devices: {
        'com.apple.CoreSimulator.SimRuntime.iOS-16-4': [
          { name: 'iPhone 14', udid: 'U1', isAvailable: false, dataPath: path.join(devices, 'U1/data') },
          { name: 'iPhone 15', udid: 'U9', isAvailable: false, dataPath: '/private/tmp/elsewhere/data' },
        ],
        'com.apple.CoreSimulator.SimRuntime.iOS-26-0': [
          { name: 'iPhone 17', udid: 'U2', isAvailable: true, dataPath: path.join(devices, 'U2/data') },
        ],
      },
    });
    const calls: string[][] = [];
    const system = fakeSystem({
      tool: (candidates, args) => {
        calls.push([...candidates, ...args]);
        return candidates[0] === '/usr/bin/xcode-select'
          ? { exitCode: 0, stdout: `${BETA}\n` }
          : { exitCode: 0, stdout: json };
      },
    });
    const report = await scan([xcodeUnavailableSimulators], { ...ctx, system });
    expect(report.errors).toEqual([]);
    expect(calls).toEqual([
      ['/usr/bin/xcode-select', '-p'],
      [`${BETA}/usr/bin/simctl`, '/Applications/Xcode.app/Contents/Developer/usr/bin/simctl', 'list', 'devices', '-j'],
    ]);
    const [finding] = report.findings;
    expect(finding!.title).toBe('2 unavailable simulators');
    expect(finding!.action).toEqual({ kind: 'report', command: 'xcrun simctl delete unavailable' });
    expect(finding!.bytes).toBeGreaterThan(15_000);
    expect(finding!.bytes).toBeLessThan(40_000);
    expect(finding!.facts[0]).toMatch(/iPhone 14 \(iOS 16\.4\), iPhone 15 \(iOS 16\.4\)/);
    expect(finding!.facts[1]).toMatch(/size of 1 could not be measured/);
    // The rule says the total is a lower bound (the scanner and the window still have to show it).
    const outcome = await xcodeUnavailableSimulators.find({ ...ctx, system });
    expect(outcome.status === 'found' ? outcome.candidates[0]?.bytesPartial : null).toBe(true);
  });

  it('runs simctl only from fixed places, never xcrun or the Command Line Tools', async () => {
    expect(simctlCandidates('/Library/Developer/CommandLineTools\n')).toEqual(['/Applications/Xcode.app/Contents/Developer/usr/bin/simctl']);
    expect(simctlCandidates(null)).toEqual(['/Applications/Xcode.app/Contents/Developer/usr/bin/simctl']);
    const none = await scan([xcodeUnavailableSimulators], await testContext());
    expect(none.nothingFound[0]?.message).toMatch(/Xcode is not installed/);
    const broken = await scan([xcodeUnavailableSimulators], await testContext({
      tool: () => ({ exitCode: 0, stdout: 'not json' }),
    }));
    expect(broken.notChecked[0]?.message).toMatch(/did not list/);
  });

  it('reads older simctl output and names runtimes', () => {
    expect(unavailableDevices('{"devices":{"iOS 12.1":[{"name":"X","udid":"1","isAvailable":"NO"}]}}')).toHaveLength(1);
    expect(unavailableDevices('{}')).toBeNull();
    expect(runtimeLabel('com.apple.CoreSimulator.SimRuntime.watchOS-10-2')).toBe('watchOS 10.2');
  });
});

describe('Xcode DerivedData', () => {
  it('finds DerivedData and waits while Xcode or xcodebuild runs', async () => {
    const ctx = await testContext({ bundleIds: ['com.apple.dt.Xcode'], processes: [proc('/usr/bin/xcodebuild -scheme App')] });
    await writeTree(ctx.home, { 'Library/Developer/Xcode/DerivedData/App-abc/Build/x': 1000 });
    const report = await scan([xcodeDerivedData], ctx);
    expect(report.findings.map((f) => f.displayPath)).toEqual(['~/Library/Developer/Xcode/DerivedData']);
    expect(report.findings[0]!.blockedBy).toHaveLength(2);
    expect(report.findings[0]!.list).toBe('review');
    expect(report.findings[0]!.facts).toEqual(['1 entry built by Xcode']);
  });

  it('never offers Archives, which sit next to DerivedData', async () => {
    const ctx = await testContext();
    await writeTree(ctx.home, { 'Library/Developer/Xcode/Archives/2026-11-01/App.xcarchive/x': 'x' });
    const report = await scan([xcodeDerivedData], ctx);
    expect(report.findings).toEqual([]);
  });
});
