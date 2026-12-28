import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  endReadLimits,
  lstat,
  noticingSkipped,
  readdirFast,
  readFile,
  ReadSession,
  rememberReads,
  ScanTimeoutError,
  startReadLimits,
} from './reads.ts';
import type { ReadLimits } from './reads.ts';
import { makeTempDir, writeTree } from './testing/fixture.ts';

const LIMITS: ReadLimits = { noticeMs: 60, limitMs: 200, budgetMs: 10_000, lateLimitMs: 40 };
const never = (): Promise<never> => new Promise(() => undefined);
const after = (ms: number): Promise<string> => new Promise((resolve) => {
  setTimeout(() => {
    resolve('answer');
  }, ms);
});

afterEach(endReadLimits);

describe('limited reads', () => {
  it('gives up a read that never answers, then refuses its folder and everything below at once', async () => {
    const session = new ReadSession({ threads: 16, limits: LIMITS });
    await expect(session.run('/home/stuck', never)).rejects.toThrow(ScanTimeoutError);
    expect(session.skipped.map((s) => s.path)).toEqual(['/home/stuck']);
    expect(session.skipped[0]!.waitedMs).toBeGreaterThanOrEqual(200);

    const started = performance.now();
    let asked = 0;
    const read = (): Promise<string> => {
      asked += 1;
      return after(0);
    };
    await expect(session.run('/home/stuck', read)).rejects.toMatchObject({ path: '/home/stuck' });
    await expect(session.run('/home/stuck/inside/deep', read)).rejects.toMatchObject({ path: '/home/stuck' });
    expect(asked).toBe(0);
    expect(performance.now() - started).toBeLessThan(100);
    // A name that only starts the same is another folder.
    await expect(session.run('/home/stuck-not', read)).resolves.toBe('answer');
    expect(session.hits).toBe(3);
    session.close();
  });

  it('waits for a slow read that answers within the limit, and names it meanwhile', async () => {
    const waiting: (string | null)[] = [];
    const session = new ReadSession({
      threads: 16,
      limits: { ...LIMITS, limitMs: 5_000 },
      onWaiting: (p) => waiting.push(p),
    });
    await expect(session.run('/home/slow', () => after(200))).resolves.toBe('answer');
    expect(session.skipped).toEqual([]);
    expect(session.hits).toBe(0);
    session.close();
    expect(waiting).toEqual(['/home/slow', null]);
  });

  it('counts only reads that can have a thread: those behind them are not blamed', async () => {
    const session = new ReadSession({ threads: 8, limits: LIMITS });
    const blocked = Promise.allSettled([1, 2, 3].map((n) => session.run(`/home/stuck${String(n)}`, never)));
    // Eight run at once; these answer only when the blocked ones were given up long ago.
    const queued = Array.from({ length: 20 }, (_, n) => (
      session.run(`/home/fine${String(n)}`, () => after(n < 5 ? 10 : 150))
    ));
    await expect(Promise.all(queued)).resolves.toHaveLength(20);
    expect((await blocked).every((r) => r.status === 'rejected')).toBe(true);
    expect(session.skipped).toHaveLength(3);
    expect(session.skipped.every((s) => s.waitedMs >= 200)).toBe(true);
    session.close();
  });

  it('waits less once the time for waiting is used up', async () => {
    const session = new ReadSession({ threads: 16, limits: { ...LIMITS, budgetMs: 150 } });
    await session.run('/a', never).catch(() => undefined);
    expect(session.limitMs).toBe(40);
    const started = performance.now();
    await session.run('/b', never).catch(() => undefined);
    expect(performance.now() - started).toBeLessThan(180);
    session.close();
  });

  it('reads nothing more when nearly every thread is held', async () => {
    const session = new ReadSession({ threads: 8, limits: LIMITS });
    await Promise.allSettled(Array.from({ length: 5 }, (_, n) => session.run(`/stuck${String(n)}`, never)));
    await expect(session.run('/fine', () => after(0))).rejects.toThrow(/too many folders/);
    session.close();
  });

  it('gives up reads that wait in line once no thread is left', async () => {
    const session = new ReadSession({ threads: 8, limits: LIMITS });
    const answers: ((value: string) => void)[] = [];
    const all = await Promise.allSettled(Array.from({ length: 20 }, (_, n) => (
      session.run(`/stuck${String(n)}`, () => new Promise<string>((resolve) => answers.push(resolve)))
    )));
    expect(all.every((r) => r.status === 'rejected')).toBe(true);
    expect(session.skipped).toHaveLength(8);
    await expect(session.run('/fine', () => after(0))).rejects.toThrow(/too many folders/);
    // Late answers free the threads again.
    for (const answer of answers) {
      answer('late');
    }
    await after(0);
    await expect(session.run('/fine', () => after(0))).resolves.toBe('answer');
    session.close();
  });

  it('gives the plain functions back their answers and errors', async () => {
    const home = await makeTempDir();
    await writeTree(home, { 'a/b.txt': 'text' });
    startReadLimits({ threads: 4 });
    expect(await readFile(path.join(home, 'a/b.txt'), 'utf8')).toBe('text');
    expect((await lstat(path.join(home, 'a'), { bigint: true })).isDirectory()).toBe(true);
    await expect(lstat(path.join(home, 'gone'))).rejects.toMatchObject({ code: 'ENOENT' });
    const names = await new Promise<string[]>((resolve, reject) => {
      readdirFast(home, (error, found) => {
        if (error === null) {
          resolve(found);
        } else {
          reject(error);
        }
      });
    });
    expect(names).toEqual(['a']);
  });
});

describe('knowing that something met a skipped folder', () => {
  it('counts for everyone who uses a remembered value', async () => {
    const session = startReadLimits({ threads: 16, limits: LIMITS });
    // Swallows the error, as many rules do: "not there".
    const value = rememberReads(session.run('/stuck', never).catch(() => 'nothing there'));
    expect((await noticingSkipped(value)).skipped).toBe(true);
    const between = session.hits;
    expect(await noticingSkipped(value)).toEqual({ value: 'nothing there', skipped: true });
    expect(session.hits).toBe(between);
    expect((await noticingSkipped(() => session.run('/fine', () => after(0)))).skipped).toBe(false);
  });
});
