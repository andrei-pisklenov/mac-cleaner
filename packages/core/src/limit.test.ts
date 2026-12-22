import { describe, expect, it } from 'vitest';

import { createLimiter } from './limit.ts';

describe('createLimiter', () => {
  it('runs at most `limit` tasks at once, in the order they came, also with thousands waiting', async () => {
    const limit = createLimiter(3);
    let active = 0;
    let most = 0;
    const started: number[] = [];
    const results = await Promise.all(Array.from({ length: 5_000 }, (_, i) => limit(async () => {
      started.push(i);
      active += 1;
      most = Math.max(most, active);
      await new Promise((resolve) => setImmediate(resolve));
      active -= 1;
      return i * 2;
    })));
    expect(most).toBe(3);
    expect(started).toEqual(Array.from({ length: 5_000 }, (_, i) => i));
    expect(results[4_999]).toBe(9_998);
  });

  it('goes on after a task fails', async () => {
    const limit = createLimiter(1);
    const failed = limit(() => Promise.reject(new Error('no')));
    const next = limit(() => Promise.resolve('yes'));
    await expect(failed).rejects.toThrow('no');
    await expect(next).resolves.toBe('yes');
  });

  it('refuses a limit that is not a positive whole number', () => {
    expect(() => createLimiter(0)).toThrow(RangeError);
    expect(() => createLimiter(1.5)).toThrow(RangeError);
  });
});
