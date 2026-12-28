// Starts measuring processes for the scanner. The packaged app cannot fork itself as Node (its
// runAsNode fuse is off), so each worker is an Electron utility process running measureWorker.js.
// It stays the app's responsibility for macOS privacy checks (no disclaim), so Full Disk Access
// granted to the app covers it. Like the command line's forked workers (core's measure/fork.ts), it
// gets nothing from the app's environment: only its thread pool size.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { utilityProcess } from 'electron';

import { WORKER_UV_THREADPOOL_SIZE } from '@mac-cleaner/core/measure';
import type { MeasureRequest, MeasureWorker } from '@mac-cleaner/core/measure';

const here = path.dirname(fileURLToPath(import.meta.url));

let answers = 0;

/** Answers received from measuring processes since the app started (the smoke test checks it is used). */
export function workerAnswers(): number {
  return answers;
}

export function spawnUtilityMeasureWorker(): MeasureWorker {
  const child = utilityProcess.fork(path.join(here, 'measureWorker.js'), [], {
    serviceName: 'Mac Cleaner measuring',
    stdio: 'ignore',
    env: { UV_THREADPOOL_SIZE: WORKER_UV_THREADPOOL_SIZE },
  });
  // Requests sent before the process has started wait here.
  let pending: MeasureRequest[] | null = [];
  let killed = false;
  child.once('spawn', () => {
    if (killed) {
      child.kill();
      return;
    }
    for (const request of pending ?? []) {
      child.postMessage(request);
    }
    pending = null;
  });
  return {
    send: (request) => {
      if (pending === null) {
        child.postMessage(request);
      } else {
        pending.push(request);
      }
    },
    onMessage: (listener) => {
      child.on('message', (message: unknown) => {
        answers += 1;
        listener(message);
      });
    },
    onExit: (listener) => {
      child.once('exit', listener);
    },
    kill: () => {
      // Electron ignores a kill before the process has started: the spawn handler above does it then.
      killed = true;
      child.kill();
    },
  };
}
