import { chmod, link, mkdir, symlink, utimes } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { makeTempDir, writeTree } from '../testing/fixture.ts';
import { forkMeasureWorker } from './fork.ts';
import { measure } from './measure.ts';
import { createMeasurePool } from './pool.ts';
import type { MeasurePool } from './pool.ts';
import type { MeasureRequest, MeasureWorker } from './protocol.ts';

const locked: string[] = [];
const pools: MeasurePool[] = [];

afterEach(async () => {
  for (const pool of pools.splice(0)) {
    pool.close();
  }
  for (const folder of locked.splice(0)) {
    await chmod(folder, 0o755);
  }
});

/** What measure() treats specially: hard links inside and to outside, a link, optionally an unreadable folder. */
async function trickyFolder(withLocked = true): Promise<string> {
  const base = await makeTempDir();
  const root = path.join(base, 'item');
  await writeTree(base, {
    'store/pkg.bin': 300_000,
    'item/a/one.bin': 50_000,
    'item/a/b/c/deep.txt': 'deep',
    'item/empty.txt': '',
    'item/locked/secret.bin': 1_000,
  });
  await link(path.join(root, 'a/one.bin'), path.join(root, 'a/two.bin'));
  await link(path.join(base, 'store/pkg.bin'), path.join(root, 'pkg.bin'));
  await symlink(path.join(base, 'store'), path.join(root, 'to-store'));
  await utimes(path.join(root, 'a/b/c/deep.txt'), new Date('2025-03-01T10:00:00.123Z'), new Date('2025-03-01T10:00:00.123Z'));
  if (withLocked) {
    await chmod(path.join(root, 'locked'), 0o000);
    locked.push(path.join(root, 'locked'));
  }
  return root;
}

function pool(...args: Parameters<typeof createMeasurePool>): MeasurePool {
  const created = createMeasurePool(...args);
  pools.push(created);
  return created;
}

async function failure(promise: Promise<unknown>): Promise<{ message: string; code: unknown }> {
  try {
    await promise;
  } catch (error: unknown) {
    return { message: (error as Error).message, code: (error as NodeJS.ErrnoException).code };
  }
  throw new Error('expected a failure');
}

/** A worker in this process that the test drives: it records requests and answers when told. */
interface FakeWorker extends MeasureWorker {
  requests: MeasureRequest[];
  killed: boolean;
  answer: (reply: unknown) => void;
  exit: () => void;
}

function fakeWorkers(): { spawn: () => MeasureWorker; workers: FakeWorker[] } {
  const workers: FakeWorker[] = [];
  return {
    workers,
    spawn: () => {
      let onMessage: (reply: unknown) => void = () => undefined;
      let onExit: () => void = () => undefined;
      const worker: FakeWorker = {
        requests: [],
        killed: false,
        send: (request) => {
          worker.requests.push(request);
        },
        onMessage: (listener) => {
          onMessage = listener;
        },
        onExit: (listener) => {
          onExit = listener;
        },
        kill: () => {
          worker.killed = true;
        },
        answer: (reply) => {
          onMessage(reply);
        },
        exit: () => {
          onExit();
        },
      };
      workers.push(worker);
      return worker;
    },
  };
}

describe('measuring in worker processes', () => {
  it('gives exactly what measure() gives in this process', async () => {
    const root = await trickyFolder(false);
    const expected = await measure(root);
    expect(expected.sharedBytes).toBeGreaterThan(0);
    expect(expected.symlinks).toBe(1);
    let answers = 0;
    const counted = (): MeasureWorker => {
      const worker = forkMeasureWorker();
      return { ...worker, onMessage: (listener) => {
        worker.onMessage((reply) => {
          answers += 1;
          listener(reply);
        });
      } };
    };
    const workers = pool(counted, 2);
    expect(await workers.measure(root)).toEqual(expected);
    // A single file, as rules propose them too.
    expect(await workers.measure(path.join(root, 'a/one.bin'))).toEqual(await measure(path.join(root, 'a/one.bin')));
    expect(answers).toBe(2);
  });

  it('measures here again what a worker found partly unreadable or was refused', async () => {
    const root = await trickyFolder();
    const expected = await measure(root);
    expect(expected.unreadable).toBe(1);
    // With the real worker: the same result (the worker reads as much as this process here).
    expect(await pool(forkMeasureWorker, 1).measure(root)).toEqual(expected);
    // A worker that could read less (a permission that does not reach it) never decides the result.
    const { spawn, workers } = fakeWorkers();
    const measurements = pool(spawn, 1);
    const partial = measurements.measure(root);
    const zero = { folders: 0, newestChangeMs: 0, createdMs: 0, symlinks: 0, otherDisks: 0, notOnDisk: 0 };
    const less = { ...zero, sharedBytes: 0, bytes: 5, files: 1, unreadable: 9 };
    workers[0]?.answer({ id: workers[0].requests[0]?.id, ok: true, result: less });
    expect(await partial).toEqual(expected);
    const refused = measurements.measure(root);
    workers[0]?.answer({ id: workers[0].requests[1]?.id, ok: false, message: 'EPERM: operation not permitted', code: 'EPERM' });
    expect(await refused).toEqual(expected);
    // Not a broken worker: it gets the next folder.
    void measurements.measure(root).catch(() => undefined);
    expect(workers[0]?.requests).toHaveLength(3);
  });

  it('measures many folders at once, each with its own result', async () => {
    const base = await makeTempDir();
    const roots: string[] = [];
    for (let i = 0; i < 9; i += 1) {
      await writeTree(base, { [`p${String(i)}/f.bin`]: 1_000 * (i + 1), [`p${String(i)}/sub/g.txt`]: 'x'.repeat(i) });
      roots.push(path.join(base, `p${String(i)}`));
    }
    const workers = pool(forkMeasureWorker, 3);
    const results = await Promise.all(roots.map((root) => workers.measure(root)));
    expect(results).toEqual(await Promise.all(roots.map((root) => measure(root))));
  });

  it('fails like measure() does, with the same message and code', async () => {
    const base = await makeTempDir();
    await mkdir(path.join(base, 'real'));
    await symlink(path.join(base, 'real'), path.join(base, 'link'));
    const workers = pool(forkMeasureWorker, 1);
    for (const root of [path.join(base, 'missing'), path.join(base, 'link')]) {
      expect(await failure(workers.measure(root))).toEqual(await failure(measure(root)));
    }
  });

  it('starts workers only when needed, at most `size`, one folder each at a time', async () => {
    const { spawn, workers } = fakeWorkers();
    const measurements = pool(spawn, 2);
    expect(workers).toHaveLength(0);
    const jobs = ['/a', '/b', '/c'].map((root) => measurements.measure(root));
    expect(workers).toHaveLength(2);
    expect(workers.map((w) => w.requests.map((r) => r.root))).toEqual([['/a'], ['/b']]);
    const zero = { folders: 0, newestChangeMs: 0, createdMs: 0, symlinks: 0, otherDisks: 0, unreadable: 0 };
    const result = { ...zero, notOnDisk: 0, sharedBytes: 0, bytes: 1, files: 1 };
    workers[0]?.answer({ id: workers[0].requests[0]?.id, ok: true, result });
    expect(await jobs[0]).toEqual(result);
    expect(workers[0]?.requests.map((r) => r.root)).toEqual(['/a', '/c']);
    workers[1]?.answer({ id: workers[1].requests[0]?.id, ok: false, message: 'ENOENT: gone', code: 'ENOENT' });
    expect(await failure(jobs[1] ?? Promise.resolve())).toEqual({ message: 'ENOENT: gone', code: 'ENOENT' });
    workers[0]?.answer({ id: workers[0].requests[1]?.id, ok: true, result: { ...result, bytes: 7 } });
    expect((await jobs[2])?.bytes).toBe(7);
  });

  it('measures in this process when a worker cannot start, ends, or answers nonsense', async () => {
    const root = await trickyFolder();
    const expected = await measure(root);

    const cannotStart = pool(() => {
      throw new Error('no helper');
    }, 2);
    expect(await cannotStart.measure(root)).toEqual(expected);

    const ends = fakeWorkers();
    const crashing = pool(ends.spawn, 1);
    const first = crashing.measure(root);
    const second = crashing.measure(root);
    ends.workers[0]?.exit();
    expect(await first).toEqual(expected);
    expect(await second).toEqual(expected);
    expect(await crashing.measure(root)).toEqual(expected);
    expect(ends.workers).toHaveLength(1);

    const nonsense = fakeWorkers();
    const confused = pool(nonsense.spawn, 1);
    const job = confused.measure(root);
    nonsense.workers[0]?.answer({ id: nonsense.workers[0].requests[0]?.id, ok: true, result: { bytes: 'lots' } });
    expect(await job).toEqual(expected);
    expect(nonsense.workers[0]?.killed).toBe(true);
  });

  it('treats an answer to another request as nonsense', async () => {
    const { spawn, workers } = fakeWorkers();
    const measurements = pool(spawn, 1);
    const job = measurements.measure('/no-such-folder-here');
    workers[0]?.answer({ id: 999, ok: false, message: 'not yours' });
    // Measured in this process instead, which fails with the real error, not the worker's message.
    expect((await failure(job)).code).toBe('ENOENT');
    expect(workers[0]?.killed).toBe(true);
  });

  it('stops on cancel: rejects with the reason and ends the busy worker', async () => {
    const { spawn, workers } = fakeWorkers();
    const measurements = pool(spawn, 1);
    const controller = new AbortController();
    const busy = measurements.measure('/a', controller.signal);
    const waiting = measurements.measure('/b', controller.signal);
    controller.abort(new Error('cancelled'));
    expect((await failure(busy)).message).toBe('cancelled');
    expect((await failure(waiting)).message).toBe('cancelled');
    expect(workers[0]?.killed).toBe(true);
    expect((await failure(measurements.measure('/c', controller.signal))).message).toBe('cancelled');
    // A cancelled worker is not a broken one: the next folder gets a new worker.
    void measurements.measure('/d').catch(() => undefined);
    expect(workers).toHaveLength(2);
  });

  it('starts no new worker for the other jobs of a cancelled scan, and gives the freed slot to the next job', async () => {
    const { spawn, workers } = fakeWorkers();
    const measurements = pool(spawn, 1);
    const controller = new AbortController();
    const jobs = ['/a', '/b', '/c'].map((root) => measurements.measure(root, controller.signal));
    const other = measurements.measure('/d');
    controller.abort(new Error('cancelled'));
    for (const job of jobs) {
      expect((await failure(job)).message).toBe('cancelled');
    }
    // One new worker, for the job of another scan; none for /b and /c.
    expect(workers).toHaveLength(2);
    expect(workers[1]?.requests.map((r) => r.root)).toEqual(['/d']);
    workers[1]?.answer({ id: workers[1].requests[0]?.id, ok: false, message: 'ENOENT: gone', code: 'ENOENT' });
    expect((await failure(other)).code).toBe('ENOENT');
  });

  it('refuses on close what waits to be measured in this process', async () => {
    const measurements = pool(() => {
      throw new Error('no helper');
    }, 1);
    const root = await trickyFolder(false);
    const running = measurements.measure(root);
    const waiting = measurements.measure(root);
    measurements.close();
    expect((await failure(running)).message).toMatch(/closed/);
    expect((await failure(waiting)).message).toMatch(/closed/);
  });

  it('ends every worker on close and refuses what still waits', async () => {
    const { spawn, workers } = fakeWorkers();
    const measurements = pool(spawn, 1);
    const busy = measurements.measure('/a');
    const waiting = measurements.measure('/b');
    measurements.close();
    expect(workers[0]?.killed).toBe(true);
    expect((await failure(busy)).message).toMatch(/closed/);
    expect((await failure(waiting)).message).toMatch(/closed/);
    expect((await failure(measurements.measure('/c'))).message).toMatch(/closed/);
  });
});
