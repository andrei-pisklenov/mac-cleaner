// The scan process for plain Node (the CLI, tests): a forked Node process running worker.ts.
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { SCAN_UV_THREADPOOL_SIZE } from './protocol.ts';
import type { ScanProcess } from './protocol.ts';

/**
 * A scan process as a forked Node process. Not for Electron, where process.execPath is the app itself.
 * `tz` is the caller's TZ, when set, so dates in the text read the same as in the caller.
 */
export function forkScanProcess(tz?: string): ScanProcess {
  const child = fork(fileURLToPath(new URL('./worker.ts', import.meta.url)), [], {
    // Nothing from the caller's environment: what the rules may see of it comes with the job.
    env: { UV_THREADPOOL_SIZE: SCAN_UV_THREADPOOL_SIZE, ...(tz === undefined ? {} : { TZ: tz }) },
    execArgv: [],
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    serialization: 'advanced',
  });
  return {
    send: (message) => {
      // Without a callback, a channel that closed meanwhile would throw here; onExit reports it.
      child.send(message, () => undefined);
    },
    onMessage: (listener) => {
      child.on('message', listener);
    },
    onExit: (listener) => {
      child.once('exit', listener);
      child.once('error', listener);
    },
    kill: () => {
      child.kill('SIGKILL');
      // A process that does not end must not keep this one running.
      child.unref();
      child.channel?.unref();
    },
  };
}
