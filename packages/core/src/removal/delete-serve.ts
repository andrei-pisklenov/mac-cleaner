// The process side of a purge's deleting process (specs/20261220-225901-purge-never-follows-links/):
// answers each request with the walk of delete-walk.ts, and each move request with the walk of
// move-walk.ts (specs/20261221-121628-checked-moves/). The only part of the deleting code that
// leaves core, as `@mac-cleaner/core/delete-process`, for the app's utility process entry; ESLint
// allows that import only there and in the app's spawner. It takes requests only from the channel
// to the process that started it.
import { deleteEntryHere } from './delete-walk.ts';
import type { DeleteReply, DeleteRequest } from './delete-walk.ts';
import { moveEntryHere } from './move-walk.ts';
import type { MoveReply, MoveRequest } from './move-walk.ts';

export type { DeleteReply, DeleteRequest } from './delete-walk.ts';
export type { MoveReply, MoveRequest } from './move-walk.ts';

/** One deleting process, however it was started. */
export interface DeleteProcess {
  send: (request: DeleteRequest | MoveRequest) => void;
  onMessage: (listener: (reply: unknown) => void) => void;
  /** Called once when the process ends or could not start, with what ended it. */
  onExit: (listener: (detail: string) => void) => void;
  kill: () => void;
}

export type SpawnDeleteProcess = () => DeleteProcess;

/** The process side, for any channel: answers each request with the walk's reply. */
export function serveDeletes(port: {
  onRequest: (listener: (message: unknown) => void) => void;
  reply: (reply: DeleteReply | MoveReply | { ready: true }) => void;
}): void {
  port.onRequest((message) => {
    if (isMoveRequest(message)) {
      port.reply(moveEntryHere(message));
    } else if (isRequest(message)) {
      port.reply(deleteEntryHere(message));
    }
  });
  // Only now does the caller send a request: a process that never gets here acted on none.
  port.reply({ ready: true });
}

function isRequest(value: unknown): value is DeleteRequest {
  const v = value as Partial<Record<keyof DeleteRequest | 'op', unknown>> | null;
  return typeof v === 'object' && v !== null && v.op === undefined
    && typeof v.id === 'number' && typeof v.home === 'string' && typeof v.name === 'string'
    && Array.isArray(v.steps) && v.steps.every((step) => typeof step === 'string')
    && typeof v.homeDevice === 'number' && typeof v.homeInode === 'number'
    && typeof v.device === 'number' && typeof v.inode === 'number';
}

function isEnd(value: unknown, withCreate: boolean): boolean {
  const v = value as Partial<Record<'steps' | 'name' | 'create', unknown>> | null;
  return typeof v === 'object' && v !== null && typeof v.name === 'string'
    && Array.isArray(v.steps) && v.steps.every((step) => typeof step === 'string')
    && (!withCreate || typeof v.create === 'number');
}

function isMoveRequest(value: unknown): value is MoveRequest {
  const v = value as Partial<Record<keyof MoveRequest, unknown>> | null;
  return typeof v === 'object' && v !== null && v.op === 'move'
    && typeof v.id === 'number' && typeof v.home === 'string'
    && typeof v.homeDevice === 'number' && typeof v.homeInode === 'number'
    && isEnd(v.from, false) && isEnd(v.to, true)
    && typeof v.shared === 'number' && typeof v.staging === 'string'
    && typeof v.device === 'number' && typeof v.inode === 'number';
}
