// Measuring processes for plain Node (the CLI, tests): a forked Node process running worker.ts.
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { WORKER_UV_THREADPOOL_SIZE } from './protocol.ts';
import type { MeasureWorker } from './protocol.ts';

/** A worker as a forked Node process. Not for Electron, where process.execPath is the app itself. */
export function forkMeasureWorker(): MeasureWorker {
  const child = fork(fileURLToPath(new URL('./worker.ts', import.meta.url)), [], {
    // Nothing from the caller's environment or flags: the worker needs none of it.
    env: { UV_THREADPOOL_SIZE: WORKER_UV_THREADPOOL_SIZE },
    execArgv: [],
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    serialization: 'advanced',
  });
  return {
    send: (request) => {
      child.send(request);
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
