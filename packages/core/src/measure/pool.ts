// Measuring folders in separate processes. One process measures one folder at a time with the
// same measure() as everywhere else, so the results are exactly the same: allocated bytes, hard
// links counted once per folder, one disk, no symbolic link followed, unreadable entries counted.
//
// Why processes: measuring is bound by system calls and by the JavaScript thread. Threads in one
// process share one libuv thread pool and did not scale; separate processes with 8 libuv threads
// each measured 400,000 files in 2.6 s instead of 5.8 s (specs/20261127-111504-read-only-scanner/research.md,
// "Scan speed").
//
// How a process starts is up to the caller: the CLI forks Node (forkMeasureWorker), the app uses
// Electron's utilityProcess, because its binary refuses to run as plain Node (the runAsNode fuse).
import { availableParallelism } from 'node:os';

import { READ_LIMITS, readSession, ScanTimeoutError, TIMEOUT_CODE } from '../reads.ts';
import { measure } from './measure.ts';
import type { Measurement } from './measure.ts';
import { parseReply } from './protocol.ts';
import type { MeasureWorker, SpawnMeasureWorker } from './protocol.ts';

export interface MeasurePool {
  /**
   * Like measure(root, { signal, beside: true }), in a worker process when one is free. Rejects
   * with a ScanTimeoutError for a folder macOS does not answer for (reads.ts).
   */
  measure: (root: string, signal?: AbortSignal) => Promise<Measurement>;
  /**
   * Ends every worker process. Measurements still waiting, also those that fell back to this
   * process, are refused; a walk already running here finishes, and its result is dropped.
   */
  close: () => void;
}

/**
 * Worker processes a scan may use at once: half the cores, 2 to 6. Beyond that the kernel is the
 * limit (8 processes measured no faster than 4 to 6).
 */
function defaultMeasureWorkers(): number {
  return Math.min(6, Math.max(2, Math.floor(availableParallelism() / 2)));
}

interface Job {
  id: number;
  root: string;
  signal: AbortSignal | undefined;
  resolve: (result: Measurement) => void;
  reject: (error: unknown) => void;
  settled: boolean;
  /** How long its process may wait for one folder. */
  limitMs: number;
  onAbort?: () => void;
}

interface Slot {
  worker: MeasureWorker;
  job: Job | null;
  gone: boolean;
}

function errorFrom(reply: { message: string; code?: string }): Error {
  const error: NodeJS.ErrnoException = new Error(reply.message);
  if (reply.code !== undefined) {
    error.code = reply.code;
  }
  return error;
}

/**
 * Starts worker processes as they are needed, up to `size`, and gives each one folder at a time.
 * When a worker cannot start, ends unexpectedly or answers nonsense, that folder and every later
 * one are measured in this process instead: slower, never different.
 */
export function createMeasurePool(spawn: SpawnMeasureWorker, size = defaultMeasureWorkers()): MeasurePool {
  if (!Number.isInteger(size) || size < 1) {
    throw new RangeError(`Invalid pool size: ${String(size)}`);
  }
  const slots: Slot[] = [];
  const queue: Job[] = [];
  let nextId = 1;
  let broken = false;
  let closed = false;

  const settle = (job: Job, outcome: { result: Measurement } | { error: unknown }): void => {
    if (job.settled) {
      return;
    }
    job.settled = true;
    if (job.onAbort !== undefined) {
      job.signal?.removeEventListener('abort', job.onAbort);
    }
    if ('result' in outcome) {
      job.resolve(outcome.result);
    } else {
      job.reject(outcome.error);
    }
  };

  // Measured in this process, one folder at a time (each walk already runs 32 calls at once): a
  // broken pool must not start hundreds of walks in the app's main process together.
  const local: Job[] = [];
  let localJob: Job | null = null;
  const runLocal = (): void => {
    if (localJob !== null || closed) {
      return;
    }
    let job = local.shift();
    // A job settled meanwhile (its scan was cancelled) needs no walk.
    while (job?.settled === true) {
      job = local.shift();
    }
    if (job === undefined) {
      return;
    }
    localJob = job;
    const done = (outcome: { result: Measurement } | { error: unknown }): void => {
      settle(job, outcome);
      localJob = null;
      runLocal();
    };
    measure(job.root, { beside: true, ...(job.signal ? { signal: job.signal } : {}) }).then(
      (result) => {
        done({ result });
      },
      (error: unknown) => {
        done({ error });
      },
    );
  };
  const inProcess = (job: Job): void => {
    local.push(job);
    runLocal();
  };

  const fail = (slot: Slot): void => {
    if (slot.gone) {
      return;
    }
    slot.gone = true;
    readSession()?.waitingElsewhere(slot, null);
    slots.splice(slots.indexOf(slot), 1);
    broken = true;
    slot.worker.kill();
    const { job } = slot;
    slot.job = null;
    if (job !== null && !job.settled) {
      inProcess(job);
    }
    for (const waiting of queue.splice(0)) {
      inProcess(waiting);
    }
  };

  const start = (): Slot | null => {
    let worker: MeasureWorker;
    try {
      worker = spawn();
    } catch {
      broken = true;
      return null;
    }
    const slot: Slot = { worker, job: null, gone: false };
    worker.onMessage((message) => {
      const { job } = slot;
      if (job === null || slot.gone) {
        return;
      }
      const reply = parseReply(message, job.id);
      if (reply === null) {
        fail(slot);
        return;
      }
      if ('waiting' in reply) {
        readSession()?.waitingElsewhere(slot, reply.waiting);
        return;
      }
      readSession()?.waitingElsewhere(slot, null);
      slot.job = null;
      if (!reply.ok && reply.code === TIMEOUT_CODE) {
        // One of its threads is held for good: end it, and never wait for that folder again. Not
        // measured again here: it would hold up this process too.
        const blocked = reply.path ?? job.root;
        slot.gone = true;
        slots.splice(slots.indexOf(slot), 1);
        slot.worker.kill();
        readSession()?.skip(blocked, job.limitMs);
        settle(job, { error: new ScanTimeoutError(blocked) });
        pump();
        return;
      }
      // A worker that could read less than this process (a privacy permission that does not reach
      // it) must not change the result: what it found partly unreadable or refused is measured
      // again here, as the removal guard will measure it.
      const denied = reply.ok ? reply.result.unreadable > 0 : reply.code === 'EACCES' || reply.code === 'EPERM';
      if (denied) {
        inProcess(job);
      } else {
        settle(job, reply.ok ? { result: reply.result } : { error: errorFrom(reply) });
      }
      pump();
    });
    worker.onExit(() => {
      fail(slot);
    });
    slots.push(slot);
    return slot;
  };

  const run = (slot: Slot, job: Job): void => {
    slot.job = job;
    job.limitMs = readSession()?.limitMs ?? READ_LIMITS.limitMs;
    try {
      slot.worker.send({ id: job.id, root: job.root, limitMs: job.limitMs });
    } catch {
      fail(slot);
    }
  };

  const pump = (): void => {
    while (queue.length > 0 && !broken) {
      // A job whose scan was cancelled needs no worker; its own abort listener may not have run yet.
      const next = queue[0];
      if (next?.signal?.aborted === true) {
        queue.shift();
        settle(next, { error: next.signal.reason });
        continue;
      }
      // Skipped while it waited here: it is, holds or lies in a folder macOS does not answer for.
      const blocked = next === undefined ? null : readSession()?.overlap(next.root) ?? null;
      if (next !== undefined && blocked !== null) {
        queue.shift();
        settle(next, { error: new ScanTimeoutError(blocked) });
        continue;
      }
      const slot = slots.find((s) => s.job === null && !s.gone) ?? (slots.length < size ? start() : null);
      const job = slot === null ? undefined : queue.shift();
      if (slot === null || job === undefined) {
        break;
      }
      run(slot, job);
    }
    if (broken) {
      for (const job of queue.splice(0)) {
        inProcess(job);
      }
    }
  };

  return {
    measure: (root, signal) => new Promise<Measurement>((resolve, reject) => {
      if (signal?.aborted === true) {
        // As measure() does in this process: the abort reason itself.
        reject(signal.reason as Error);
        return;
      }
      const job: Job = { id: nextId, root, signal, resolve, reject, settled: false, limitMs: READ_LIMITS.limitMs };
      nextId += 1;
      if (closed) {
        reject(new Error('The measuring processes were closed'));
        return;
      }
      if (signal !== undefined) {
        job.onAbort = () => {
          const index = queue.indexOf(job);
          if (index !== -1) {
            queue.splice(index, 1);
          }
          const slot = slots.find((s) => s.job === job);
          if (slot !== undefined) {
            // The process may be deep in a large folder: end it; the next folder starts a new one.
            slot.gone = true;
            slots.splice(slots.indexOf(slot), 1);
            slot.worker.kill();
          }
          settle(job, { error: signal.reason });
          // Jobs with another signal, or none, may now have a slot.
          pump();
        };
        signal.addEventListener('abort', job.onAbort, { once: true });
      }
      queue.push(job);
      pump();
    }),
    close: () => {
      closed = true;
      for (const job of [...queue.splice(0), ...local.splice(0), ...(localJob === null ? [] : [localJob])]) {
        settle(job, { error: new Error('The measuring processes were closed') });
      }
      for (const slot of slots.splice(0)) {
        slot.gone = true;
        slot.worker.kill();
        if (slot.job !== null) {
          settle(slot.job, { error: new Error('The measuring processes were closed') });
        }
      }
    },
  };
}
