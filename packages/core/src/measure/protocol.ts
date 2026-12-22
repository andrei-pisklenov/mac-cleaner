// The messages between the main process and a measuring process, for any channel: Node's fork
// (fork.ts) or Electron's utilityProcess (the app). The worker side answers with serveMeasurements;
// the main process trusts a reply only after parseReply has rebuilt it field by field.
import { measure } from './measure.ts';
import type { Measurement } from './measure.ts';

/** Main process to worker: measure one folder. */
export interface MeasureRequest {
  id: number;
  root: string;
}

/** Worker to main process: the measurement, or the error measure() threw. */
export type MeasureReply =
  | { id: number; ok: true; result: Measurement }
  | { id: number; ok: false; message: string; code?: string };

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
    measure(message.root).then(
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
        });
      },
    );
  });
}

function isRequest(value: unknown): value is MeasureRequest {
  const v = value as Partial<MeasureRequest> | null;
  return typeof v === 'object' && v !== null && typeof v.id === 'number' && typeof v.root === 'string';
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
  const v = value as { id?: unknown; ok?: unknown; result?: unknown; message?: unknown; code?: unknown } | null;
  if (typeof v !== 'object' || v?.id !== id) {
    return null;
  }
  if (v.ok === false && typeof v.message === 'string') {
    return { id, ok: false, message: v.message, ...(typeof v.code === 'string' ? { code: v.code } : {}) };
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
