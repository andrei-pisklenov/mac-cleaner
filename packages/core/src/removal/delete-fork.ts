// The deleting process for plain Node (the command line, tests): a forked Node process running
// delete-worker.ts (specs/20261220-225901-purge-never-follows-links/). Not for Electron, where
// process.execPath is the app itself: the app sets its utility process with setDeleteProcess.
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import type { DeleteProcess } from './delete-serve.ts';

export function forkDeleteProcess(): DeleteProcess {
  const child = fork(fileURLToPath(new URL('./delete-worker.ts', import.meta.url)), [], {
    // Nothing from the caller's environment or flags: the walk needs none of it.
    env: {},
    execArgv: [],
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  return {
    send: (request) => {
      child.send(request);
    },
    onMessage: (listener) => {
      child.on('message', listener);
    },
    onExit: (listener) => {
      let told = false;
      const tell = (detail: string): void => {
        if (!told) {
          told = true;
          listener(detail);
        }
      };
      child.once('exit', (code, signal) => {
        tell(signal ?? `exit code ${String(code)}`);
      });
      child.once('error', (error) => {
        tell(error.message);
      });
    },
    kill: () => {
      child.kill();
    },
  };
}
