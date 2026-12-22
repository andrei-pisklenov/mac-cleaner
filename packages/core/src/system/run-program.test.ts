import { EventEmitter } from 'node:events';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { runProgram } from './run-program.ts';

/** A program no signal ends, like one blocked inside the kernel: its callback comes only from the test. */
const stuck = vi.hoisted(() => ({
  signals: [] as string[],
  released: [] as string[],
  finish: (): void => undefined,
}));

vi.mock('node:child_process', () => ({
  execFile: (_file: string, _args: string[], _options: object, callback: (error: null, stdout: string) => void) => {
    stuck.finish = () => {
      callback(null, 'n/cut/off\n');
    };
    return Object.assign(new EventEmitter(), {
      kill: (signal: string) => stuck.signals.push(signal),
      unref: () => stuck.released.push('process'),
      stdout: { destroy: () => stuck.released.push('stdout') },
      stderr: { destroy: () => stuck.released.push('stderr') },
    });
  },
}));

beforeEach(() => {
  vi.useFakeTimers();
  stuck.signals = [];
  stuck.released = [];
});

afterEach(() => {
  vi.useRealTimers();
});

describe('runProgram with a program that does not end', () => {
  it('asks it to stop at the time limit, then kills it, answers and lets go of it', async () => {
    const result = runProgram('/usr/sbin/lsof', [], { env: {}, timeoutMs: 1000, graceMs: 500 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(stuck.signals).toEqual(['SIGTERM']);
    await vi.advanceTimersByTimeAsync(500);
    expect(stuck.signals).toEqual(['SIGTERM', 'SIGKILL']);
    expect(await result).toEqual({ exitCode: -1, stdout: '' });
    expect(stuck.released.sort()).toEqual(['process', 'stderr', 'stdout']);
  });

  it('kills it at the time limit without a grace period', async () => {
    const result = runProgram('/usr/bin/osascript', [], { env: {}, timeoutMs: 1000, graceMs: 0 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(stuck.signals).toEqual(['SIGKILL']);
    expect((await result).exitCode).toBe(-1);
  });

  it('is a failure when it exits with 0 after the time limit: its output may be cut off', async () => {
    const result = runProgram('/usr/sbin/lsof', [], { env: {}, timeoutMs: 1000, graceMs: 500 });
    await vi.advanceTimersByTimeAsync(1100);
    stuck.finish();
    expect((await result).exitCode).toBe(-1);
  });

  it('leaves a program that ended in time alone', async () => {
    const result = runProgram('/bin/ps', [], { env: {}, timeoutMs: 1000 });
    stuck.finish();
    expect(await result).toEqual({ exitCode: 0, stdout: 'n/cut/off\n' });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(stuck.signals).toEqual([]);
  });
});
