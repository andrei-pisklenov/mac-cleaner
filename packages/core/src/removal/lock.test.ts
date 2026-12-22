import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { renameSync, symlinkSync } from 'node:fs';
import { chmod, link, mkdir, readdir, readFile, symlink, utimes, writeFile } from 'node:fs/promises';
import { uptime } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { scan } from '../scanner.ts';
import { makeTempDir, writeTree } from '../testing/fixture.ts';
import { dataFileHooks } from './data-files.ts';
import { removeFindings } from './guard.ts';
import { listRuns, runDir, storedPath } from './journal.ts';
import { runLockTiming, withRunLock } from './lock.ts';
import { purgeExpired, purgeItems, repairVanished } from './purge.ts';
import { restoreItems } from './restore.ts';
import { exists, fixture } from './test-fixture.ts';

const LOCK_MODULE = new URL('./lock.ts', import.meta.url).pathname;

/**
 * Another process that holds the run's lock with the real withRunLock for `holdMs`, and writes
 * `marker` (when given) as the last thing before it releases the lock. Resolves once it holds it.
 */
function holdInOtherProcess(home: string, runId: string, holdMs: number, marker?: string): Promise<ChildProcess> {
  const script = `
    const { withRunLock } = await import(${JSON.stringify(LOCK_MODULE)});
    const { writeFile } = await import('node:fs/promises');
    await withRunLock(${JSON.stringify(home)}, ${JSON.stringify(runId)}, async () => {
      process.stdout.write('held\\n');
      await new Promise((resolve) => setTimeout(resolve, ${String(holdMs)}));
      ${marker === undefined ? '' : `await writeFile(${JSON.stringify(marker)}, 'released');`}
    });
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'inherit'] });
  children.push(child);
  return new Promise((resolve, reject) => {
    child.stdout.on('data', (data: Buffer) => {
      if (data.toString().includes('held')) {
        resolve(child);
      }
    });
    child.on('exit', (code) => {
      reject(new Error(`the holder exited early (${String(code)})`));
    });
  });
}

const children: ChildProcess[] = [];
const timing = { ...runLockTiming };

beforeEach(() => {
  runLockTiming.waitMs = 300;
  runLockTiming.pollMs = 20;
});

afterEach(() => {
  Object.assign(runLockTiming, timing);
  for (const child of children.splice(0)) {
    child.kill();
  }
});

async function removedRun(): Promise<{ home: string; runId: string; id: string }> {
  const f = await fixture();
  const id = f.report.findings[0]!.id;
  const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report, retentionDays: 30 }, { findingIds: [id], mode: 'quarantine' });
  return { home: f.home, runId: removed.runId!, id };
}

describe('run lock across processes', () => {
  it('refuses a purge or restore while another process works on the run, and changes nothing', async () => {
    const { home, runId } = await removedRun();
    await holdInOtherProcess(home, runId, 5_000);
    await expect(purgeItems(home, runId, { reason: 'chosen', allowReview: false })).rejects.toThrow(/working on this quarantine run/);
    await expect(restoreItems(home, runId)).rejects.toThrow(/working on this quarantine run/);
    expect(await exists(storedPath(home, runId, 1))).toBe(true);
  }, 20_000);

  it('waits for the other process to finish, then works', async () => {
    const { home, runId, id } = await removedRun();
    runLockTiming.waitMs = 10_000;
    const marker = path.join(await makeTempDir('mac-cleaner-marker-'), 'released');
    await holdInOtherProcess(home, runId, 400, marker);
    const result = await purgeItems(home, runId, { reason: 'chosen', allowReview: false });
    expect(result.purged).toEqual([id]);
    // The other process wrote this right before it released the lock: the purge ran after that.
    expect(await exists(marker)).toBe(true);
    expect(await exists(path.join(runDir(home, runId), '.lock'))).toBe(false);
  }, 20_000);

  it('takes over a lock whose process is gone', async () => {
    const { home, runId, id } = await removedRun();
    const gone = spawn(process.execPath, ['-e', '']);
    const pid = gone.pid!;
    await new Promise((resolve) => gone.on('exit', resolve));
    await writeFile(path.join(runDir(home, runId), '.lock'), JSON.stringify({ pid, at: new Date().toISOString() }));
    expect((await purgeItems(home, runId, { reason: 'chosen', allowReview: false })).purged).toEqual([id]);
    expect(await exists(path.join(runDir(home, runId), '.lock'))).toBe(false);
  });

  it('takes over a lock written before this Mac last started, even when its process ID is in use again', async () => {
    const { home, runId, id } = await removedRun();
    const lock = path.join(runDir(home, runId), '.lock');
    // The parent process is alive, like an unrelated program that got the crashed holder's ID.
    await writeFile(lock, JSON.stringify({ pid: process.ppid, at: new Date().toISOString() }));
    const beforeStart = new Date(Date.now() - uptime() * 1000 - 3_600_000);
    await utimes(lock, beforeStart, beforeStart);
    expect((await purgeItems(home, runId, { reason: 'chosen', allowReview: false })).purged).toEqual([id]);
  });

  it('does the work without the lock file when the lock cannot be written (a full disk)', async () => {
    const { home, runId } = await removedRun();
    const folder = runDir(home, runId);
    await chmod(folder, 0o555);
    try {
      expect(await withRunLock(home, runId, () => Promise.resolve('done'))).toBe('done');
    } finally {
      await chmod(folder, 0o755);
    }
    expect(await exists(path.join(folder, '.lock'))).toBe(false);
  });

  it('removes a link at the lock file as a link, never its target, and takes the lock', async () => {
    const { home, runId } = await removedRun();
    const lock = path.join(runDir(home, runId), '.lock');
    const target = path.join(await makeTempDir('mac-cleaner-outside-'), 'target');
    await writeFile(target, 'keep me');
    await symlink(path.join(home, 'nowhere'), lock);
    expect(await withRunLock(home, runId, () => Promise.resolve('dangling'))).toBe('dangling');
    await symlink(target, lock);
    expect(await withRunLock(home, runId, () => Promise.resolve('linked'))).toBe('linked');
    expect(await readFile(target, 'utf8')).toBe('keep me');
    expect(await exists(lock)).toBe(false);
  });

  it('gives up as busy after the wait when a folder stands at the lock file, instead of spinning forever', async () => {
    const { home, runId } = await removedRun();
    const lock = path.join(runDir(home, runId), '.lock');
    await mkdir(lock);
    const started = Date.now();
    await expect(withRunLock(home, runId, () => Promise.resolve('never'))).rejects.toThrow(/working on this quarantine run/);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(await exists(lock)).toBe(true);
  });

  it('lets the automatic purge pass over a busy run and go on with the others', async () => {
    const f = await fixture();
    const first = f.report.findings[0]!.id;
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [first], mode: 'quarantine' });
    const busy = removed.runId!;
    // The tool made its cache again, and it was removed again: a second run.
    await writeTree(f.home, { 'cache/tool/again.bin': 2000 });
    const rescan = await scan([f.rule], f.ctx());
    const second = rescan.findings[0]!.id;
    const free = (await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: rescan }, { findingIds: [second], mode: 'quarantine' })).runId!;
    await holdInOtherProcess(f.home, busy, 5_000);
    const expired = await purgeExpired(f.home, (await listRuns(f.home)).manifests, new Date('2027-02-01T00:00:00Z'));
    expect(expired.purged).toEqual([second]);
    expect(expired.skipped.map((i) => i.findingId)).toEqual([first]);
    expect(expired.skipped[0]!.reason).toMatch(/working on this quarantine run/);
    expect(await repairVanished(f.home)).toEqual([]);
    expect(await exists(storedPath(f.home, busy, 1))).toBe(true);
    expect(await exists(storedPath(f.home, free, 1))).toBe(false);
  }, 20_000);
});

describe('the run lock and a planted link (specs/20261221-122204-data-files-no-links/)', () => {
  it('never creates the lock through a linked run folder', async () => {
    const home = await makeTempDir('mac-cleaner-lock-link-');
    const outside = path.join(home, 'outside');
    await mkdir(outside);
    const runId = '20261201-120000Z-linked';
    await mkdir(path.dirname(runDir(home, runId)), { recursive: true });
    await symlink(outside, runDir(home, runId));
    // Looked at while the lock is held: a lock made through the link would stand there now.
    const during = await withRunLock(home, runId, () => readdir(outside));
    expect(during).toEqual([]);
    expect(await readdir(outside)).toEqual([]);
  });

  it('removes a lock that is a link as a link, and its target keeps its content', async () => {
    const f = await fixture();
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' });
    const target = path.join(f.home, 'protected.db');
    await writeFile(target, JSON.stringify({ pid: 1, at: new Date().toISOString() }));
    await symlink(target, path.join(runDir(f.home, removed.runId!), '.lock'));
    await withRunLock(f.home, removed.runId!, () => Promise.resolve());
    expect(await readFile(target, 'utf8')).toContain('"pid":1');
    expect(await exists(path.join(runDir(f.home, removed.runId!), '.lock'))).toBe(false);
  });
});

describe('the run lock is read and removed only in its own run folder (specs/20261221-122204-data-files-no-links/)', () => {
  afterEach(() => {
    delete dataFileHooks.afterLook;
  });

  async function run(): Promise<{ home: string; runId: string; outside: string; lock: string }> {
    const f = await fixture();
    const removed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' });
    const outside = path.join(f.home, 'outside');
    await mkdir(outside);
    await writeFile(path.join(outside, '.lock'), 'NOT MAC CLEANER\'S');
    return { home: f.home, runId: removed.runId!, outside, lock: path.join(runDir(f.home, removed.runId!), '.lock') };
  }

  /** Swaps the run folder for a link to `outside` at the `nth` look at it. */
  function swapRunFolderAt(nth: number, home: string, runId: string, outside: string): void {
    let looks = 0;
    dataFileHooks.afterLook = (folder) => {
      if (folder === runDir(home, runId) && ++looks === nth) {
        renameSync(folder, `${folder}-moved`);
        symlinkSync(outside, folder);
      }
    };
  }

  it('never reads a lock that is a second name of another file: an old one counts as left over', async () => {
    const { home, runId } = await run();
    const target = path.join(home, 'protected.json');
    // A live process's ID (launchd): read through the second name, it would hold the run.
    await writeFile(target, JSON.stringify({ pid: 1, at: new Date().toISOString() }));
    const old = new Date(Date.now() - 60_000);
    await utimes(target, old, old);
    await link(target, path.join(runDir(home, runId), '.lock'));
    expect(await withRunLock(home, runId, () => Promise.resolve('ran'))).toBe('ran');
    expect(await readFile(target, 'utf8')).toContain('"pid":1');
  });

  it('releases its lock only in its own run folder, even when the folder was swapped meanwhile', async () => {
    const { home, runId, outside } = await run();
    await withRunLock(home, runId, () => {
      renameSync(runDir(home, runId), `${runDir(home, runId)}-moved`);
      symlinkSync(outside, runDir(home, runId));
      return Promise.resolve();
    });
    expect(await readFile(path.join(outside, '.lock'), 'utf8')).toBe('NOT MAC CLEANER\'S');
  });

  it('removes a left-over lock only in its own run folder, even when the folder is swapped after the lock was read', async () => {
    const { home, runId, outside, lock } = await run();
    await writeFile(lock, JSON.stringify({ pid: 999_999, at: new Date().toISOString() }));
    // Look 1: the first try to create the lock; look 2: reading the left-over lock.
    swapRunFolderAt(2, home, runId, outside);
    expect(await withRunLock(home, runId, () => Promise.resolve('ran'))).toBe('ran');
    expect(await readFile(path.join(outside, '.lock'), 'utf8')).toBe('NOT MAC CLEANER\'S');
  });
});
