// The messages between the process that asks for a scan and the scan process, for any channel: Node's
// fork (fork.ts) or Electron's utilityProcess (the app). Both sides look at each message's shape
// before they use it. specs/20261228-144920-home-disk-map/contracts/scan-process.md
import type { MeasureRequest } from '../measure/protocol.ts';
import { isRequest } from '../measure/protocol.ts';
import type { ReadLimits } from '../reads.ts';
import type { JobProgress, JobResult, ScanJob } from './job.ts';

/** UV_THREADPOOL_SIZE of a scan process: room for reads macOS never answers (research, section 2). */
export const SCAN_UV_THREADPOOL_SIZE = '16';

export interface StartMessage {
  type: 'start';
  job: ScanJob;
  /** The caller's locale, for numbers and dates in the text the scan writes (format.ts). */
  locale: string;
  /** A fake home: the probe asks nothing outside it (MacSystemProbeOptions). */
  isolated: boolean;
  homeTools: boolean;
  /** Measuring processes are started by the parent (Electron), or by the scan process itself. */
  relayWorkers: boolean;
  /** The last project walk (exportProjectWalk), or null. */
  walk: string | null;
  /** Shorter in tests. */
  limits: ReadLimits | null;
}

export type ToScanProcess =
  | StartMessage
  | { type: 'worker-message'; worker: number; message: unknown }
  | { type: 'worker-exit'; worker: number };

export type FromScanProcess =
  | { type: 'progress'; progress: JobProgress }
  | { type: 'waiting'; path: string | null }
  | { type: 'worker-start'; worker: number }
  | { type: 'worker-send'; worker: number; request: MeasureRequest }
  | { type: 'worker-kill'; worker: number }
  | { type: 'done'; result: JobResult; walk: string | null }
  | { type: 'failed'; message: string };

/** One scan process, however it was started. */
export interface ScanProcess {
  send: (message: ToScanProcess) => void;
  onMessage: (listener: (message: unknown) => void) => void;
  /** Called when the process ends or could not start. */
  onExit: (listener: () => void) => void;
  /** Ends it at once; never waits for it to be gone. */
  kill: () => void;
}

export type SpawnScanProcess = () => ScanProcess;

type Fields = Record<string, unknown>;

function isObject(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null;
}

function isStrings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isOptional(value: unknown, type: 'string' | 'number'): boolean {
  return value === undefined || typeof value === type;
}

function isProgress(value: unknown): value is JobProgress {
  if (!isObject(value)) {
    return false;
  }
  if (value['phase'] === 'tree') {
    return isCount(value['files']) && isCount(value['folders']) && isCount(value['bytes']);
  }
  return isCount(value['done']) && isCount(value['total']) && (value['phase'] === 'apps'
    ? typeof value['app'] === 'string'
    : value['phase'] === 'rules' && (value['ruleId'] === null || typeof value['ruleId'] === 'string'));
}

function isFinding(value: unknown): boolean {
  return isObject(value) && typeof value['id'] === 'string' && typeof value['ruleId'] === 'string'
    && isCount(value['ruleVersion']) && ['safe', 'review', 'system'].includes(String(value['list']))
    && isCount(value['bytes']) && isStrings(value['facts']) && isStrings(value['blockedBy'])
    && isStrings(value['warnings']) && isObject(value['action']) && isOptional(value['path'], 'string')
    && isOptional(value['device'], 'number') && isOptional(value['inode'], 'number')
    && isOptional(value['cleanupNote'], 'string')
    && (value['cleanup'] === undefined || (Array.isArray(value['cleanup']) && value['cleanup'].every(isCleanupOption)));
}

function isCleanupOption(value: unknown): boolean {
  return isObject(value) && ['id', 'group', 'title', 'command'].every((key) => typeof value[key] === 'string')
    && (value['effect'] === 'lists' || value['effect'] === 'deletes');
}

function isProblems(value: unknown): boolean {
  return Array.isArray(value) && value.every((v) => isObject(v) && typeof v['ruleId'] === 'string' && typeof v['message'] === 'string');
}

function isReport(value: unknown): boolean {
  return isObject(value) && value['version'] === 1 && typeof value['startedAt'] === 'string'
    && typeof value['finishedAt'] === 'string' && Array.isArray(value['findings']) && value['findings'].every(isFinding)
    && isProblems(value['notChecked']) && isProblems(value['nothingFound']) && isProblems(value['errors']);
}

function isApp(value: unknown): boolean {
  return isObject(value) && typeof value['id'] === 'string' && typeof value['path'] === 'string'
    && isCount(value['totalBytes']) && Array.isArray(value['parts'])
    && value['parts'].every((p) => isObject(p) && typeof p['path'] === 'string' && isCount(p['bytes']));
}

function isAgain(value: unknown): boolean {
  if (!isObject(value)) {
    return false;
  }
  if (typeof value['error'] === 'string') {
    return true;
  }
  const outcome = value['outcome'];
  if (!isStrings(value['roots']) || !isObject(outcome)) {
    return false;
  }
  if (outcome['status'] !== 'found') {
    return (outcome['status'] === 'none' || outcome['status'] === 'not-checked') && typeof outcome['reason'] === 'string';
  }
  return Array.isArray(outcome['candidates']) && outcome['candidates'].every((c) => isObject(c)
    && typeof c['key'] === 'string' && isStrings(c['facts']) && isStrings(c['blockedBy'])
    && isOptional(c['path'], 'string') && isOptional(c['measuredPath'], 'string') && isOptional(c['dockerHost'], 'string'));
}

function isTree(value: unknown): boolean {
  return isObject(value) && typeof value['path'] === 'string' && typeof value['name'] === 'string'
    && isCount(value['bytes']) && isCount(value['files']) && isCount(value['folders']) && isObject(value['own'])
    && (value['children'] === null || (Array.isArray(value['children']) && value['children'].every(isTree)));
}

/** Whether a result is a complete answer to a job of this kind. */
export function isResultOf(kind: ScanJob['kind'], value: unknown): value is JobResult {
  if (!isObject(value) || value['kind'] !== kind) {
    return false;
  }
  switch (kind) {
    case 'scan':
      return isReport(value['report'])
        && (value['apps'] === null || (Array.isArray(value['apps']) && value['apps'].every(isApp)));
    case 'find-again':
      return isObject(value['rules']) && Object.values(value['rules']).every(isAgain);
    case 'app-again': {
      const app = value['app'];
      return isObject(app) && isApp(app['entry']) && typeof app['runningKnown'] === 'boolean' && isStrings(app['caskBundles']);
    }
    case 'tree':
      return isTree(value['tree']) && isStrings(value['skipped']);
  }
}

/** A message of the scan process, or null when it is none. The result of `done` is checked by isResultOf. */
export function parseFromScanProcess(value: unknown): FromScanProcess | null {
  if (!isObject(value)) {
    return null;
  }
  const ok = ((): boolean => {
    switch (value['type']) {
      case 'progress':
        return isProgress(value['progress']);
      case 'waiting':
        return value['path'] === null || typeof value['path'] === 'string';
      case 'worker-start':
      case 'worker-kill':
        return isCount(value['worker']);
      case 'worker-send':
        return isCount(value['worker']) && isRequest(value['request']);
      case 'done':
        return isObject(value['result']) && (value['walk'] === null || typeof value['walk'] === 'string');
      case 'failed':
        return typeof value['message'] === 'string';
      default:
        return false;
    }
  })();
  return ok ? value as FromScanProcess : null;
}

/** A message to the scan process, or null when it is none. */
export function parseToScanProcess(value: unknown): ToScanProcess | null {
  if (!isObject(value)) {
    return null;
  }
  const { type, job } = value;
  const ok = type === 'start'
    ? isObject(job) && ['scan', 'find-again', 'app-again', 'tree'].includes(String(job['kind']))
    : (type === 'worker-message' || type === 'worker-exit') && isCount(value['worker']);
  return ok ? value as ToScanProcess : null;
}
