// The messages between the main process and a measuring process, for any channel: Node's fork
// (fork.ts) or Electron's utilityProcess (the app). The worker side answers with serveMeasurements;
// the main process trusts a reply only after parseReply has rebuilt it field by field.
import { endReadLimits, READ_LIMITS, ScanTimeoutError, startReadLimits } from '../reads.ts';
import { measure } from './measure.ts';
import type { Measurement } from './measure.ts';

/** Main process to worker: measure one folder. */
export interface MeasureRequest {
  id: number;
  root: string;
  /** Milliseconds a read may take in this measurement (reads.ts); the usual limit when left out. */
  limitMs?: number;
}

/** Worker to main process: the measurement, or the error measure() threw. */
export type MeasureReply =
  | { id: number; ok: true; result: Measurement }
  /** `code` TIMEOUT_CODE with `path`: macOS did not answer for that folder. */
  | { id: number; ok: false; message: string; code?: string; path?: string }
  /** Not an answer yet: the folder waited for, or null when it goes on. */
  | { id: number; waiting: string | null };

/** One worker process, however it was started. */
export interface MeasureWorker {
  send: (request: MeasureRequest) => void;
  onMessage: (listener: (reply: unknown) => void) => void;
  /** Called when the process ends or could not start. */
  onExit: (listener: () => void) => void;
  kill: () => void;
}

export type SpawnMeasureWorker = () => MeasureWorker;

/** The worker side, for any channel: answers each request with measure()'s result or error. */
export function serveMeasurements(port: {
  onRequest: (listener: (message: unknown) => void) => void;
  reply: (reply: MeasureReply) => void;
}): void {
  port.onRequest((message) => {
    if (!isRequest(message)) {
      return;
    }
    // One request at a time (pool.ts), so one session at a time.
    const limitMs = message.limitMs ?? READ_LIMITS.limitMs;
    startReadLimits({
      threads: Number(WORKER_UV_THREADPOOL_SIZE),
      limits: { ...READ_LIMITS, limitMs, lateLimitMs: Math.min(limitMs, READ_LIMITS.lateLimitMs) },
      onWaiting: (path) => {
        port.reply({ id: message.id, waiting: path });
      },
    });
    measure(message.root).finally(endReadLimits).then(
      (result) => {
        port.reply({ id: message.id, ok: true, result });
      },
      (error: unknown) => {
        const code = (error as NodeJS.ErrnoException | null)?.code;
        port.reply({
          id: message.id,
          ok: false,
          message: error instanceof Error ? error.message : String(error),
          ...(typeof code === 'string' ? { code } : {}),
          ...(error instanceof ScanTimeoutError ? { path: error.path } : {}),
        });
      },
    );
  });
}

/** Whether a message is a request to measure a folder. */
export function isRequest(value: unknown): value is MeasureRequest {
  const v = value as Partial<MeasureRequest> | null;
  return typeof v === 'object' && v !== null && typeof v.id === 'number' && typeof v.root === 'string'
    && (v.limitMs === undefined || (typeof v.limitMs === 'number' && v.limitMs > 0));
}

/** Every field of a Measurement: the compiler refuses this object when one is missing or unknown. */
const MEASUREMENT_FIELDS: Record<keyof Measurement, true> = {
  bytes: true,
  files: true,
  folders: true,
  newestChangeMs: true,
  createdMs: true,
  symlinks: true,
  otherDisks: true,
  unreadable: true,
  notOnDisk: true,
  sharedBytes: true,
};
const MEASUREMENT_KEYS = Object.keys(MEASUREMENT_FIELDS) as (keyof Measurement)[];

/** A reply as the pool trusts it: the id it waits for and every field of a measurement a number. */
export function parseReply(value: unknown, id: number): MeasureReply | null {
  const v = value as Record<'id' | 'ok' | 'result' | 'message' | 'code' | 'path' | 'waiting', unknown> | null;
  if (typeof v !== 'object' || v?.id !== id) {
    return null;
  }
  if (v.ok === undefined && (typeof v.waiting === 'string' || v.waiting === null)) {
    return { id, waiting: v.waiting };
  }
  if (v.ok === false && typeof v.message === 'string') {
    return {
      id,
      ok: false,
      message: v.message,
      ...(typeof v.code === 'string' ? { code: v.code } : {}),
      ...(typeof v.path === 'string' ? { path: v.path } : {}),
    };
  }
  const result = v.result as Record<string, unknown> | null | undefined;
  if (v.ok !== true || typeof result !== 'object' || result === null
    || !MEASUREMENT_KEYS.every((key) => typeof result[key] === 'number' && Number.isFinite(result[key]))) {
    return null;
  }
  const clean = Object.fromEntries(MEASUREMENT_KEYS.map((key) => [key, result[key]])) as unknown as Measurement;
  return { id, ok: true, result: clean };
}

/** UV_THREADPOOL_SIZE of each worker process: libuv threads (Node's default is 4); 8 measured fastest. */
export const WORKER_UV_THREADPOOL_SIZE = '8';
