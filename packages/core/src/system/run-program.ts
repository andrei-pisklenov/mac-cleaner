import { execFile } from 'node:child_process';

import { exitCodeOf } from './parse.ts';

export interface ToolResult {
  exitCode: number;
  stdout: string;
}

export interface RunOptions {
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
  /**
   * How long the program may take to stop after it was asked to at the time limit; then it is killed
   * and no longer waited for. Default 2 seconds; 0 kills it at the time limit.
   */
  graceMs?: number;
  /** Output above this ends the program and counts as a failure (exit code -1). Default 32 MiB. */
  maxBuffer?: number | undefined;
  /** Where the program runs; by default the folder the app or the CLI was started in. */
  cwd?: string;
}

/**
 * Runs a program without a shell. Never throws: one that failed or did not start has its exit code,
 * and one that reached its time limit has -1, whatever it exits with then (its output may be cut off).
 *
 * The answer always comes by `timeoutMs` + `graceMs`. execFile's own timeout does not promise that:
 * it sends a signal and then waits for the program to end, and one blocked inside the kernel (`lsof`
 * on a file whose disk does not answer) ends for no signal, not even SIGKILL.
 */
export function runProgram(file: string, args: readonly string[], options: RunOptions): Promise<ToolResult> {
  const { env, timeoutMs, graceMs = 2000, maxBuffer = 32 * 1024 * 1024, cwd } = options;
  return new Promise((resolve) => {
    let timer: NodeJS.Timeout | undefined;
    let timedOut = false;
    const child = execFile(file, args, { env, maxBuffer, encoding: 'utf8', ...(cwd === undefined ? {} : { cwd }) }, (error, stdout) => {
      clearTimeout(timer);
      resolve({ exitCode: timedOut ? -1 : exitCodeOf(error), stdout });
    });
    const giveUp = (): void => {
      timedOut = true;
      child.kill('SIGKILL');
      // Nothing of a program that does not end may keep this process running (the CLI must exit).
      child.stdout?.destroy();
      child.stderr?.destroy();
      child.unref();
      resolve({ exitCode: -1, stdout: '' });
    };
    timer = setTimeout(() => {
      if (graceMs === 0) {
        giveUp();
        return;
      }
      timedOut = true;
      child.kill('SIGTERM');
      timer = setTimeout(giveUp, graceMs);
    }, timeoutMs);
  });
}
