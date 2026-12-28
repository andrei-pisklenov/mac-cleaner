// The asking side: runs scans, re-checks before a removal and Large folders walks in a scan process
// each, so that a read macOS never answers can neither block the caller nor keep it from quitting
// (reads.ts). Stopping one settles at once and ends the process without waiting for it.
import type { FreshApp } from '../apps/inventory.ts';
import { currentLocale } from '../format.ts';
import type { MeasureWorker, SpawnMeasureWorker } from '../measure/protocol.ts';
import type { ReadLimits } from '../reads.ts';
import type { Rule } from '../rules/types.ts';
import { createMacSystemProbe } from '../system/probe.ts';
import type { MacSystemProbeOptions } from '../system/probe.ts';
import { runScanJob } from './job.ts';
import type { AgainOutcome, JobContext, JobProgress, JobResult, ScanJob, ScanOutcome, TreeOutcome } from './job.ts';
import { isResultOf, parseFromScanProcess } from './protocol.ts';
import type { ScanProcess, SpawnScanProcess } from './protocol.ts';

export interface JobHooks {
  signal?: AbortSignal;
  onProgress?: (progress: JobProgress) => void;
  /** The folder macOS has not answered for during the last seconds (absolute), or null once it goes on. */
  onWaiting?: (path: string | null) => void;
}

export interface ScanRunner {
  scan: (
    ruleIds: readonly string[],
    context: JobContext,
    apps: { caskroomRoots?: readonly string[] } | null,
    hooks?: JobHooks,
  ) => Promise<ScanOutcome>;
  /** Runs rules once more right before a removal: each one's answer by its ID. */
  findAgain: (ruleIds: readonly string[], context: JobContext) => Promise<Record<string, AgainOutcome>>;
  /** Looks at one app again right before its removal. */
  appAgain: (appPath: string, context: JobContext, caskroomRoots?: readonly string[]) => Promise<FreshApp>;
  measureTree: (root: string, options: { home: string; depth?: number }, hooks?: JobHooks) => Promise<TreeOutcome>;
}

/** Only what can go to another process: a whole ScanContext holds its probe and signal, env may be process.env. */
function plainContext(context: JobContext): JobContext {
  const plain: JobContext & { system?: unknown; signal?: unknown } = { ...context, env: { ...context.env } };
  delete plain.system;
  delete plain.signal;
  return plain;
}

function runnerOf(run: (job: ScanJob, hooks: JobHooks) => Promise<JobResult>): ScanRunner {
  const wrong = (): Error => new Error('The scan process gave another answer than it was asked for');
  return {
    scan: async (ruleIds, context, apps, hooks = {}) => {
      const result = await run({ kind: 'scan', ruleIds, context: plainContext(context), apps }, hooks);
      if (result.kind !== 'scan') {
        throw wrong();
      }
      return { report: result.report, apps: result.apps };
    },
    findAgain: async (ruleIds, context) => {
      const result = await run({ kind: 'find-again', ruleIds, context: plainContext(context) }, {});
      if (result.kind !== 'find-again') {
        throw wrong();
      }
      return result.rules;
    },
    appAgain: async (appPath, context, caskroomRoots) => {
      const roots = caskroomRoots === undefined ? {} : { caskroomRoots };
      const result = await run({ kind: 'app-again', appPath, context: plainContext(context), ...roots }, {});
      if (result.kind !== 'app-again') {
        throw wrong();
      }
      return result.app;
    },
    measureTree: async (root, options, hooks = {}) => {
      const result = await run({ kind: 'tree', root, ...options }, hooks);
      if (result.kind !== 'tree') {
        throw wrong();
      }
      return { tree: result.tree, skipped: result.skipped };
    },
  };
}

export interface LocalRunnerOptions extends MacSystemProbeOptions {
  rules: readonly Rule[];
  spawnMeasureWorker?: SpawnMeasureWorker;
}

/** Does the work in this process, without limits: for tests, which bring rules of their own. */
export function localScanRunner({ rules, spawnMeasureWorker, ...probe }: LocalRunnerOptions): ScanRunner {
  return runnerOf((job, hooks) => runScanJob(job, {
    rules,
    system: (home) => createMacSystemProbe(home, probe),
    ...(spawnMeasureWorker === undefined ? {} : { spawnMeasureWorker }),
    ...(hooks.onProgress === undefined ? {} : { onProgress: hooks.onProgress }),
    ...(hooks.signal === undefined ? {} : { signal: hooks.signal }),
  }));
}

export interface ProcessRunnerOptions {
  spawn: SpawnScanProcess;
  /** Starts measuring processes for the scan process, which then does not start its own (Electron). */
  spawnMeasureWorker?: SpawnMeasureWorker;
  isolated?: boolean;
  homeTools?: boolean;
  limits?: ReadLimits;
}

export function processScanRunner(options: ProcessRunnerOptions): ScanRunner {
  // The project walk makes the next scan and the re-check before a removal quick. This process only
  // keeps it for the next one; reading it here would hold up the window.
  let walk: string | null = null;

  return runnerOf((job, hooks) => new Promise<JobResult>((resolve, reject) => {
    const { signal } = hooks;
    if (signal?.aborted === true) {
      reject(signal.reason as Error);
      return;
    }
    let child: ScanProcess;
    try {
      child = options.spawn();
    } catch (error: unknown) {
      reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    const workers = new Map<number, MeasureWorker>();
    let settled = false;
    const settle = (finish: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      child.kill();
      for (const worker of workers.values()) {
        worker.kill();
      }
      workers.clear();
      finish();
    };
    const fail = (message: string): void => {
      settle(() => {
        reject(new Error(message));
      });
    };
    const onAbort = (): void => {
      settle(() => {
        reject(signal?.reason as Error);
      });
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    const startWorker = (number: number): void => {
      const exited = (): void => {
        if (workers.delete(number) && !settled) {
          child.send({ type: 'worker-exit', worker: number });
        }
      };
      let worker: MeasureWorker;
      try {
        if (options.spawnMeasureWorker === undefined) {
          throw new Error('No measuring processes here');
        }
        worker = options.spawnMeasureWorker();
      } catch {
        child.send({ type: 'worker-exit', worker: number });
        return;
      }
      workers.set(number, worker);
      worker.onMessage((message) => {
        if (workers.has(number) && !settled) {
          child.send({ type: 'worker-message', worker: number, message });
        }
      });
      worker.onExit(exited);
    };

    child.onExit(() => {
      fail('The scan process ended unexpectedly');
    });
    child.onMessage((raw) => {
      if (settled) {
        return;
      }
      const message = parseFromScanProcess(raw);
      switch (message?.type) {
        case 'progress':
          hooks.onProgress?.(message.progress);
          break;
        case 'waiting':
          hooks.onWaiting?.(message.path);
          break;
        case 'worker-start':
          startWorker(message.worker);
          break;
        case 'worker-send':
          workers.get(message.worker)?.send(message.request);
          break;
        case 'worker-kill': {
          const worker = workers.get(message.worker);
          workers.delete(message.worker);
          worker?.kill();
          break;
        }
        case 'failed':
          fail(message.message);
          break;
        case 'done': {
          const { result } = message;
          if (!isResultOf(job.kind, result)) {
            fail('The scan process gave an answer that could not be read');
            break;
          }
          walk = message.walk ?? walk;
          settle(() => {
            resolve(result);
          });
          break;
        }
        case undefined:
          fail('The scan process gave an answer that could not be read');
          break;
      }
    });
    child.send({
      type: 'start',
      job,
      locale: currentLocale(),
      isolated: options.isolated === true,
      homeTools: options.homeTools === true,
      relayWorkers: options.spawnMeasureWorker !== undefined,
      walk: job.kind === 'tree' ? null : walk,
      limits: options.limits ?? null,
    });
  }));
}
