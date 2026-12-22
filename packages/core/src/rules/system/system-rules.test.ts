import { chmod, readdir, symlink } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { removeFindings } from '../../removal/guard.ts';
import { scan } from '../../scanner.ts';
import { fakeSystem } from '../../testing/fake-system.ts';
import type { FakeSystemOptions } from '../../testing/fake-system.ts';
import { makeTempDir, writeTree } from '../../testing/fixture.ts';
import { testContext } from '../test-context.ts';
import type { ScanContext } from '../types.ts';
import { orphanLaunchJobs, programState } from './orphan-launch-jobs.ts';
import { rotatedFrom, rotatedSystemLogs } from './rotated-logs.ts';
import { snapshotTime, timeMachineSnapshots } from './time-machine-snapshots.ts';

/** A fake home and a fake system root (standing for `/`), never the real /Library. */
async function context(
  tree: Record<string, string | number | null> = {},
  tool?: FakeSystemOptions['tool'],
): Promise<ScanContext & { systemRoot: string }> {
  const systemRoot = await makeTempDir('mac-cleaner-system-');
  await writeTree(systemRoot, tree);
  return { ...await testContext(tool === undefined ? {} : { tool }), systemRoot };
}

/** Folders made unreadable by a test, opened again afterwards so the temp folder can be cleaned. */
const locked: string[] = [];
afterEach(async () => {
  for (const folder of locked.splice(0)) {
    await chmod(folder, 0o755);
  }
});

async function lock(folder: string): Promise<void> {
  await chmod(folder, 0o000);
  locked.push(folder);
}

describe('Time Machine local snapshots', () => {
  const listing = [
    'Snapshots for disk /:',
    'com.apple.TimeMachine.2026-12-04-102003.local',
    'com.apple.TimeMachine.2026-10-02-085515.local',
    'com.apple.os.update-ABC',
    '',
  ].join('\n');

  it('reads the date and time from a snapshot name', () => {
    expect(snapshotTime('com.apple.TimeMachine.2026-12-04-102003.local')).toBe('2026-12-04 10:20');
    expect(snapshotTime('com.apple.os.update-ABC')).toBeNull();
  });

  it('shows how many there are and from when, as information only', async () => {
    const seen: string[][] = [];
    const ctx = await context({}, (candidates, args) => {
      seen.push([...candidates, ...args]);
      return { exitCode: 0, stdout: listing };
    });
    const report = await scan([timeMachineSnapshots], ctx);
    expect(seen).toEqual([['/usr/bin/tmutil', 'listlocalsnapshots', '/']]);
    expect(report.errors).toEqual([]);
    const [finding] = report.findings;
    expect(finding).toMatchObject({ list: 'system', title: 'Time Machine local snapshots · 2', bytes: 0, sizeUnknown: true, action: { kind: 'report' } });
    expect(finding?.path).toBeUndefined();
    expect(finding?.facts).toContain('Oldest 2026-10-02 08:55, newest 2026-12-04 10:20');
  });

  it('finds nothing without snapshots, and is not checked without tmutil', async () => {
    const none = await context({}, () => ({ exitCode: 0, stdout: 'Snapshots for disk /:\n' }));
    expect((await scan([timeMachineSnapshots], none)).nothingFound).toHaveLength(1);
    const missing = await context();
    expect((await scan([timeMachineSnapshots], missing)).notChecked[0]?.message).toMatch(/tmutil was not found/);
    const failing = await context({}, () => ({ exitCode: 1, stdout: '' }));
    expect((await scan([timeMachineSnapshots], failing)).notChecked).toHaveLength(1);
  });
});

describe('rotated system logs', () => {
  it('knows newsyslog archive names and nothing else', () => {
    expect(rotatedFrom('system.log.0.gz')).toBe('system.log');
    expect(rotatedFrom('wifi.log.10.bz2')).toBe('wifi.log');
    expect(rotatedFrom('keybagd.log.0')).toBe('keybagd.log');
    expect(rotatedFrom('daily.out.1.gz')).toBe('daily.out');
    for (const name of ['system.log', 'bundle.gz', 'data.bz2', '0.gz', 'install.log.gz', 'x.1234.gz', 'com.vendor.DeviceDatabase.501', 'Tool-1.2.0', 'Tool-1.2.0.gz', 'cache.0']) {
      expect(rotatedFrom(name), name).toBeNull();
    }
  });

  it('lists only archives directly in the three folders, one row per folder', async () => {
    const ctx = await context({
      'private/var/log/system.log': 100,
      'private/var/log/system.log.0.gz': 4000,
      'private/var/log/system.log.1.gz': 4000,
      'private/var/log/wifi.log.3.bz2': 4000,
      'private/var/log/keybagd.log.0': 4000,
      'private/var/log/asl/old.log.0.gz': 4000,
      'private/var/log/folder.log.0/inside': 10,
      'Library/Logs/Vendor.log.2.gz': 4000,
      'Library/Logs/Vendor.log': 100,
      'Library/Caches/com.vendor.cache/data.0': 10,
      'Library/Caches/bundle.gz': 10,
    });
    await symlink(path.join(ctx.systemRoot, 'private/var/log/system.log'), path.join(ctx.systemRoot, 'private/var/log/link.log.0'));
    const report = await scan([rotatedSystemLogs], ctx);
    expect(report.errors).toEqual([]);
    const shown = report.findings.map((f) => path.relative(ctx.systemRoot, f.path ?? '')).sort();
    expect(shown).toEqual([
      'Library/Logs/Vendor.log.2.gz',
      'private/var/log/keybagd.log.0',
      'private/var/log/system.log.0.gz',
      'private/var/log/system.log.1.gz',
      'private/var/log/wifi.log.3.bz2',
    ]);
    expect(new Set(report.findings.map((f) => f.group?.title))).toEqual(new Set(['Old logs in /Library/Logs', 'Old logs in /private/var/log']));
    expect(report.findings.every((f) => f.list === 'system' && f.action.kind === 'report')).toBe(true);
  });

  it('never lists another user\'s files', async () => {
    const ctx = { ...(await context({ 'Library/Caches/other.log.0.gz': 4000 })), uid: 424242 };
    const report = await scan([rotatedSystemLogs], ctx);
    expect(report.findings).toEqual([]);
    expect(report.errors).toEqual([]);
  });

  it('is never removed by the app, whatever is asked', async () => {
    const ctx = await context({ 'private/var/log/system.log.0.gz': 4000 });
    const report = await scan([rotatedSystemLogs], ctx);
    const ids = report.findings.map((f) => f.id);
    for (const mode of ['quarantine', 'permanent'] as const) {
      const result = await removeFindings({ ctx, rules: [rotatedSystemLogs], report }, {
        findingIds: ids,
        mode,
        runCommands: ids,
        confirmation: { typed: 'delete', acknowledged: ids },
      });
      expect(result.items.map((i) => [i.status, i.reason])).toEqual([['skipped', 'It is shown only; you remove it yourself']]);
    }
    expect(await readdir(path.join(ctx.systemRoot, 'private/var/log'))).toEqual(['system.log.0.gz']);
  });

  it('names the folders it could not read on the rows it lists', async () => {
    const ctx = await context({ 'private/var/log/system.log.0.gz': 4000, 'Library/Caches': null });
    await lock(path.join(ctx.systemRoot, 'Library/Caches'));
    const report = await scan([rotatedSystemLogs], ctx);
    expect(report.findings).toHaveLength(1);
    expect(report.findings[0]!.facts).toContain('Could not read /Library/Caches; archives there are not listed');
  });

  it('finds nothing in empty folders and is not checked when none can be read', async () => {
    const empty = await context({ 'private/var/log/system.log': 10 });
    expect((await scan([rotatedSystemLogs], empty)).nothingFound).toHaveLength(1);
    const closed = await context({ 'Library/Caches': null, 'Library/Logs': null, 'private/var/log': null });
    for (const folder of ['Library/Caches', 'Library/Logs', 'private/var/log']) {
      await lock(path.join(closed.systemRoot, folder));
    }
    expect((await scan([rotatedSystemLogs], closed)).notChecked[0]?.message).toMatch(/Could not read/);
  });
});

describe('launch jobs without their program', () => {
  /** A fake plutil that answers from these key-value pairs per job file. */
  function plutil(systemRoot: string, plists: Record<string, Record<string, string>>): NonNullable<FakeSystemOptions['tool']> {
    return (candidates, args) => {
      if (candidates[0] !== '/usr/bin/plutil') {
        return null;
      }
      const [, key, , , , , file] = args;
      const value = plists[path.relative(systemRoot, file ?? '')]?.[key ?? ''];
      return value === undefined ? { exitCode: 1, stdout: '' } : { exitCode: 0, stdout: `${value}\n` };
    };
  }

  it('says whether a program is missing, and judges only absolute paths it can check', async () => {
    const root = await makeTempDir('mac-cleaner-programs-');
    await writeTree(root, { 'bin/tool': 'x', 'closed/tool': 'x' });
    await symlink(path.join(root, 'gone'), path.join(root, 'bin/dangling'));
    await lock(path.join(root, 'closed'));
    expect(await programState(path.join(root, 'bin/tool'))).toBe('exists');
    expect(await programState(path.join(root, 'bin/missing'))).toBe('missing');
    expect(await programState(path.join(root, 'bin/tool/below'))).toBe('missing');
    expect(await programState(path.join(root, 'bin/dangling'))).toBe('missing');
    expect(await programState(path.join(root, 'closed/tool'))).toBe('unknown');
    expect(await programState('sh')).toBe('not-judged');
    expect(await programState('/Volumes/External/App.app/Contents/MacOS/helper')).toBe('not-judged');
  });

  it('lists agents and daemons whose program is gone, and nothing else', async () => {
    const programs = await makeTempDir('mac-cleaner-programs-');
    await writeTree(programs, { 'present/helper': 'x' });
    const gone = path.join(programs, 'uninstalled/helper');
    const tree = {
      'Library/LaunchDaemons/com.gone.daemon.plist': 'x',
      'Library/LaunchDaemons/com.gone.args.plist': 'x',
      'Library/LaunchDaemons/com.present.daemon.plist': 'x',
      'Library/LaunchDaemons/com.shell.daemon.plist': 'x',
      'Library/LaunchDaemons/com.external.daemon.plist': 'x',
      'Library/LaunchDaemons/com.empty.daemon.plist': 'x',
      'Library/LaunchDaemons/com.bundle.daemon.plist': 'x',
      'Library/LaunchDaemons/notes.txt': 'x',
      'Library/LaunchAgents/com.gone.agent.plist': 'x',
    };
    const ctx = await context(tree);
    ctx.system = fakeSystem({
      tool: plutil(ctx.systemRoot, {
        'Library/LaunchDaemons/com.gone.daemon.plist': { Program: gone, Label: 'com.gone.daemon' },
        'Library/LaunchDaemons/com.gone.args.plist': { 'ProgramArguments.0': gone },
        'Library/LaunchDaemons/com.present.daemon.plist': { 'Program': path.join(programs, 'present/helper'), 'ProgramArguments.0': gone },
        'Library/LaunchDaemons/com.shell.daemon.plist': { 'ProgramArguments.0': 'sh' },
        'Library/LaunchDaemons/com.external.daemon.plist': { Program: '/Volumes/External/helper' },
        'Library/LaunchDaemons/com.bundle.daemon.plist': { 'BundleProgram': 'Contents/MacOS/helper', 'ProgramArguments.0': gone },
        'Library/LaunchAgents/com.gone.agent.plist': { 'ProgramArguments.0': gone, 'Label': 'com.gone.agent' },
      }),
    });
    const report = await scan([orphanLaunchJobs], ctx);
    expect(report.errors).toEqual([]);
    expect(report.findings.map((f) => f.title).sort()).toEqual([
      'Launch agent com.gone.agent',
      'Launch daemon com.gone.args.plist',
      'Launch daemon com.gone.daemon',
    ]);
    const daemon = report.findings.find((f) => f.title === 'Launch daemon com.gone.daemon');
    expect(daemon?.path).toBe(path.join(ctx.systemRoot, 'Library/LaunchDaemons/com.gone.daemon.plist'));
    expect(daemon?.facts[0]).toBe(`Its program ${gone} does not exist (read from Program)`);
    expect(daemon?.warnings[0]).toMatch(/No documentation/);
  });

  it('counts job files it cannot read, and never calls them missing', async () => {
    const ctx = await context({ 'Library/LaunchDaemons/com.closed.plist': 'x' });
    await chmod(path.join(ctx.systemRoot, 'Library/LaunchDaemons/com.closed.plist'), 0o000);
    ctx.system = fakeSystem({ tool: () => ({ exitCode: 0, stdout: '/nowhere/helper\n' }) });
    try {
      const report = await scan([orphanLaunchJobs], ctx);
      expect(report.findings).toEqual([]);
      expect(report.nothingFound[0]?.message).toMatch(/1 could not be read/);
    } finally {
      await chmod(path.join(ctx.systemRoot, 'Library/LaunchDaemons/com.closed.plist'), 0o644);
    }
  });

  it('finds nothing where there are no job folders', async () => {
    const ctx = await context();
    expect((await scan([orphanLaunchJobs], ctx)).nothingFound[0]?.message).toMatch(/no system-wide/);
  });

  it('is not checked when a job folder cannot be read, never "nothing found"', async () => {
    const both = await context({ 'Library/LaunchAgents': null, 'Library/LaunchDaemons': null });
    await lock(path.join(both.systemRoot, 'Library/LaunchAgents'));
    await lock(path.join(both.systemRoot, 'Library/LaunchDaemons'));
    const closed = await scan([orphanLaunchJobs], both);
    expect(closed.nothingFound).toEqual([]);
    expect(closed.notChecked[0]?.message).toBe('Could not read /Library/LaunchAgents, /Library/LaunchDaemons');

    // One folder unreadable, the other missing or without an orphaned job: still not checked.
    const one = await context({ 'Library/LaunchAgents/com.fine.plist': 'x', 'Library/LaunchDaemons': null });
    one.system = fakeSystem({ tool: () => ({ exitCode: 1, stdout: '' }) });
    await lock(path.join(one.systemRoot, 'Library/LaunchDaemons'));
    const partly = await scan([orphanLaunchJobs], one);
    expect(partly.nothingFound).toEqual([]);
    expect(partly.notChecked[0]?.message).toMatch(/^Could not read \/Library\/LaunchDaemons/);
  });
});
