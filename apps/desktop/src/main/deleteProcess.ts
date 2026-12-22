// Starts the deleting process of a purge (specs/20261220-225901-purge-never-follows-links/), which
// also makes the checked moves (specs/20261221-121628-checked-moves/). The
// packaged app cannot fork itself as Node (its runAsNode fuse is off), so it is an Electron utility
// process running deleteWorker.js, which runs core's walk. Like the measuring processes, it stays
// the app's responsibility for macOS privacy checks (no disclaim), so Full Disk Access granted to the
// app covers the quarantine, and it gets nothing from the app's environment. A utility process ends
// with the app.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { utilityProcess } from 'electron';

import type { DeleteProcess, DeleteRequest, MoveRequest } from '@mac-cleaner/core/delete-process';

const here = path.dirname(fileURLToPath(import.meta.url));

export function spawnUtilityDeleteProcess(): DeleteProcess {
  const child = utilityProcess.fork(path.join(here, 'deleteWorker.js'), [], {
    serviceName: 'Mac Cleaner deleting',
    stdio: 'ignore',
    env: {},
  });
  // Requests sent before the process has started wait here. Once it was killed, nothing is sent.
  let pending: (DeleteRequest | MoveRequest)[] = [];
  let state: 'starting' | 'running' | 'killed' = 'starting';
  child.once('spawn', () => {
    if (state === 'starting') {
      state = 'running';
      for (const request of pending) {
        child.postMessage(request);
      }
    }
    pending = [];
  });
  return {
    send: (request) => {
      if (state === 'running') {
        child.postMessage(request);
      } else if (state === 'starting') {
        pending.push(request);
      }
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
      child.once('exit', (code) => {
        tell(`exit code ${String(code)}`);
      });
      // A fatal error, which may come without an exit: the purge must not wait for its time limit.
      child.once('error', (type) => {
        tell(type);
      });
    },
    kill: () => {
      // Also before it started: what waited is never sent.
      state = 'killed';
      pending = [];
      child.kill();
    },
  };
}
