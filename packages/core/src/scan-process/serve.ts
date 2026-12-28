// The scan process's side, for any channel: takes one job, does it with limited reads (reads.ts) and
// answers. The parent ends the process afterwards.
import { setDisplayLocale } from '../format.ts';
import type { MeasureWorker, SpawnMeasureWorker } from '../measure/protocol.ts';
import { startReadLimits } from '../reads.ts';
import { exportProjectWalk, importProjectWalk } from '../rules/shared/projects/walk.ts';
import type { Rule } from '../rules/types.ts';
import { createMacSystemProbe } from '../system/probe.ts';
import { runScanJob } from './job.ts';
import { parseToScanProcess, SCAN_UV_THREADPOOL_SIZE } from './protocol.ts';
import type { FromScanProcess, StartMessage } from './protocol.ts';

export { SCAN_UV_THREADPOOL_SIZE } from './protocol.ts';
export type { ScanProcess, ToScanProcess } from './protocol.ts';

export interface ScanProcessPort {
  onMessage: (listener: (message: unknown) => void) => void;
  send: (message: FromScanProcess) => void;
}

/** Measuring processes the parent starts for this one: only Electron's main process can. */
function relayedWorkers(port: ScanProcessPort): {
  spawn: SpawnMeasureWorker;
  message: (worker: number, message: unknown) => void;
  exit: (worker: number) => void;
} {
  interface Listeners { message?: (reply: unknown) => void; exit?: () => void }
  const listeners = new Map<number, Listeners>();
  let next = 1;
  return {
    spawn: (): MeasureWorker => {
      const worker = next;
      next += 1;
      const own: Listeners = {};
      listeners.set(worker, own);
      port.send({ type: 'worker-start', worker });
      return {
        send: (request) => {
          port.send({ type: 'worker-send', worker, request });
        },
        onMessage: (listener) => {
          own.message = listener;
        },
        onExit: (listener) => {
          own.exit = listener;
        },
        kill: () => {
          listeners.delete(worker);
          port.send({ type: 'worker-kill', worker });
        },
      };
    },
    message: (worker, message) => {
      listeners.get(worker)?.message?.(message);
    },
    exit: (worker) => {
      listeners.get(worker)?.exit?.();
    },
  };
}

export interface ServeOptions {
  /** The rules a job may name. */
  rules: (start: StartMessage) => readonly Rule[];
  /** Starts a measuring process from this one, when the parent does not do it. */
  spawnMeasureWorker?: SpawnMeasureWorker;
}

export function serveScanProcess(port: ScanProcessPort, options: ServeOptions): void {
  const relay = relayedWorkers(port);
  let started = false;
  port.onMessage((raw) => {
    const message = parseToScanProcess(raw);
    if (message === null) {
      return;
    }
    if (message.type === 'worker-message') {
      relay.message(message.worker, message.message);
    } else if (message.type === 'worker-exit') {
      relay.exit(message.worker);
    } else if (!started) {
      started = true;
      void work(message);
    }
  });

  const work = async (start: StartMessage): Promise<void> => {
    try {
      setDisplayLocale(start.locale);
      if (start.walk !== null) {
        importProjectWalk(start.walk);
      }
      startReadLimits({
        threads: Number(SCAN_UV_THREADPOOL_SIZE),
        ...(start.limits === null ? {} : { limits: start.limits }),
        onWaiting: (path) => {
          port.send({ type: 'waiting', path });
        },
      });
      const spawnMeasureWorker = start.relayWorkers ? relay.spawn : options.spawnMeasureWorker;
      const result = await runScanJob(start.job, {
        rules: options.rules(start),
        // This process and those that started it (the app, the command line) are not "running apps".
        system: (home) => createMacSystemProbe(home, {
          ownPid: process.pid,
          isolated: start.isolated,
          homeTools: start.homeTools,
        }),
        ...(spawnMeasureWorker === undefined ? {} : { spawnMeasureWorker }),
        onProgress: (progress) => {
          port.send({ type: 'progress', progress });
        },
      });
      port.send({ type: 'done', result, walk: start.job.kind === 'tree' ? null : exportProjectWalk() });
    } catch (error: unknown) {
      port.send({ type: 'failed', message: error instanceof Error ? error.message : String(error) });
    }
  };
}
