// Starts the scan process: scans, the re-check before a removal and Large folders walks run there,
// so a folder macOS never answers for cannot hold up the window or keep the app from quitting
// (core's scan-process/). Like the measuring processes (measureProcess.ts) it is an Electron utility
// process, covered by the app's Full Disk Access, and gets nothing from the app's environment but
// its thread pool size and the time zone, when one is set.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { utilityProcess } from 'electron';

import { SCAN_UV_THREADPOOL_SIZE } from '@mac-cleaner/core/scan-process';
import type { ScanProcess, ToScanProcess } from '@mac-cleaner/core/scan-process';

const here = path.dirname(fileURLToPath(import.meta.url));

export function spawnUtilityScanProcess(): ScanProcess {
  const tz = process.env['TZ'];
  const child = utilityProcess.fork(path.join(here, 'scanWorker.js'), [], {
    serviceName: 'Mac Cleaner scanning',
    stdio: 'ignore',
    env: { UV_THREADPOOL_SIZE: SCAN_UV_THREADPOOL_SIZE, ...(tz === undefined ? {} : { TZ: tz }) },
  });
  // Messages sent before the process has started wait here.
  let pending: ToScanProcess[] | null = [];
  let killed = false;
  child.once('spawn', () => {
    if (killed) {
      child.kill();
      return;
    }
    for (const message of pending ?? []) {
      child.postMessage(message);
    }
    pending = null;
  });
  return {
    send: (message) => {
      if (pending === null) {
        child.postMessage(message);
      } else {
        pending.push(message);
      }
    },
    onMessage: (listener) => {
      child.on('message', listener);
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
