// The walk that moves one item into or out of the quarantine without ever following a folder
// another program swaps for a link (specs/20261221-121628-checked-moves/). Like the delete walk,
// it runs only inside the deleting process (delete-protocol.ts), because it moves with
// process.chdir, which changes the folder of the whole process.
//
// Node has no rename relative to an open folder. Two facts stand in for it (research.md): a name
// is looked up in the current folder, which is tied to a folder, not a path; and `..` leads to the
// real folder above, never through a link. So each rename uses only the current folder, `..` and
// one final name. A move crosses between two folders, so it takes two steps through the deepest
// folder both ends share: the item goes from its confirmed folder to `<..×k>/<staging>`, then,
// from the confirmed destination folder, from `<..×m>/<staging>` to its destination name. Each end
// is reached from the home folder one name at a time: lstat (a plain folder on the same volume),
// chdir, then stat('.') must show what lstat showed. After each step the walk confirms the checked
// object is where it went, and otherwise puts it back. It only ever moves an object it identified
// a moment before by device and inode. Synchronous calls only, so nothing else runs between a check
// and the step it guards.
import { randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync, renameSync, rmdirSync, statSync } from 'node:fs';
import type { Stats } from 'node:fs';
import path from 'node:path';

import { isPlainName } from './delete-walk.ts';

/** One item's move (data-model.md, Checked move). */
export interface MoveRequest {
  id: number;
  op: 'move';
  /** The home folder: absolute, the walk's only path lookup. */
  home: string;
  homeDevice: number;
  homeInode: number;
  /** The names from the home folder down to the item's folder, and the item's name there. */
  from: { steps: string[]; name: string };
  /** The same for the destination; `create` of the last steps may be made when missing (restore). */
  to: { steps: string[]; name: string; create: number };
  /** How many leading steps both ends share: the staging folder lies there. */
  shared: number;
  /** The staging name in the shared folder. */
  staging: string;
  /** The checked object. */
  device: number;
  inode: number;
}

/**
 * The walk's answer (contracts/move-protocol.md). `refused`: nothing moved. `put-back`: it moved and
 * was moved back to its place. `stranded`: it is not at its place; `where` says what the walk knows:
 * the item (`other: false`) or another object (`other: true`) is at the staging name, at the
 * destination, or (another object) at the item's place.
 */
export type MoveReply =
  | { id: number; op: 'move'; kind: 'moved' }
  | { id: number; op: 'move'; kind: 'refused'; code: string }
  | { id: number; op: 'move'; kind: 'put-back'; code: string }
  | { id: number; op: 'move'; kind: 'stranded'; where: 'staging' | 'target' | 'place'; other: boolean; code: string }
  /** Another object that landed where the item belongs was moved out to `name` in the shared folder. */
  | { id: number; op: 'move'; kind: 'stranded'; where: 'shared'; name: string; other: true; code: string };

/** The start of the fresh names another object is moved out to (never the fixed staging name). */
export const OTHER_PREFIX = '.MacCleaner-other-';

/** The phases of a move, for the test hooks. */
export type MovePhase = 'target' | 'source' | 'again' | 'back' | 'clean';

/**
 * For tests only, so each check can be shown to matter; the deleting process never passes any
 * (serveDeletes calls the walk without hooks), and without them the walk behaves as written.
 */
export interface MoveHooks {
  /**
   * Runs at a point of the move: `<phase>.look.<i>` before the look at step i, `<phase>.enter.<i>`
   * between that look and the chdir into it, `source.ready` right before the first step,
   * `step1.done`, `again.ready` right before the second step, `step2.done`, `back.ready` right
   * before a put-back.
   */
  at?: (point: string) => void;
  /** Replaces the device a volume check reads (a step's folder or the item). */
  deviceOf?: (where: 'step' | 'item', name: string, stats: Stats) => number;
  /** Replaces the random part of a fresh name another object is moved out to. */
  freshName?: () => string;
}

/** Why the walk stops: a check failed (`CHANGED` and the other codes of the contract). */
class Stop extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

interface Created {
  /** Its index in `to.steps`. */
  index: number;
  self: Stats;
}

function same(a: Stats, b: { dev: number; ino: number }): boolean {
  return a.dev === b.dev && a.ino === b.ino;
}

function codeOf(error: unknown): string {
  if (error instanceof Stop) {
    return error.code;
  }
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return typeof code === 'string' ? code : 'ERROR';
}

/** `count` steps up, then `name` when given: only `..` and one final name, never a name below. */
function up(count: number, name?: string): string {
  const parts: string[] = Array.from({ length: count }, () => '..');
  if (name !== undefined) {
    parts.push(name);
  }
  return parts.length === 0 ? '.' : parts.join('/');
}

/** True when nothing at all stands at `name`, not even a link that points nowhere. */
function absent(name: string): boolean {
  try {
    lstatSync(name);
    return false;
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return true;
    }
    throw error;
  }
}

function plainList(names: unknown): names is string[] {
  return Array.isArray(names) && names.every((n) => typeof n === 'string' && isPlainName(n));
}

/** The request's shape: plain names, a shared prefix both ends really share, `create` below it. */
function wellFormed(r: MoveRequest): boolean {
  const { from, to, shared } = r;
  if (!path.isAbsolute(r.home) || !plainList(from.steps) || !plainList(to.steps)
    || !isPlainName(from.name) || !isPlainName(to.name) || !isPlainName(r.staging)) {
    return false;
  }
  if (!Number.isInteger(shared) || shared < 0 || shared > from.steps.length || shared > to.steps.length) {
    return false;
  }
  if (from.steps.slice(0, shared).some((step, i) => step !== to.steps[i])) {
    return false;
  }
  return Number.isInteger(to.create) && to.create >= 0 && to.create <= to.steps.length - shared;
}

interface WalkOptions {
  /** Identities an earlier walk saw, by depth (0 is the home folder): each must match again. */
  expected?: readonly Stats[];
  /** How many of the last steps may be made when missing, and where to note what was made. */
  create?: { count: number; made: Created[] };
}

/**
 * From the home folder down `steps`, one name at a time, each a plain folder on the volume of the
 * folder above, confirmed by device and inode after entering it. Returns the identities by depth.
 */
function walk(
  r: MoveRequest,
  steps: readonly string[],
  phase: MovePhase,
  hooks: MoveHooks,
  options: WalkOptions = {},
): Stats[] {
  process.chdir(r.home);
  let here = statSync('.');
  if (!same(here, { dev: r.homeDevice, ino: r.homeInode })) {
    throw new Stop('CHANGED');
  }
  const ids = [here];
  for (const [index, step] of steps.entries()) {
    hooks.at?.(`${phase}.look.${index}`);
    let next: Stats;
    let made = false;
    try {
      next = lstatSync(step);
    } catch (error: unknown) {
      const create = options.create;
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || create === undefined || index < steps.length - create.count) {
        throw error;
      }
      // Made by name inside the confirmed folder, so a swap above cannot send it elsewhere.
      try {
        mkdirSync(step);
        made = true;
      } catch (mkdirError: unknown) {
        // Made by someone else in the meantime: checked below like any other, never removed.
        if ((mkdirError as NodeJS.ErrnoException).code !== 'EEXIST') {
          throw mkdirError;
        }
      }
      next = lstatSync(step);
      if (made && next.isDirectory() && !next.isSymbolicLink()) {
        create.made.push({ index, self: next });
      }
    }
    const device = hooks.deviceOf === undefined ? next.dev : hooks.deviceOf('step', step, next);
    if (next.isSymbolicLink() || !next.isDirectory() || device !== here.dev) {
      throw new Stop('CHANGED');
    }
    const want = options.expected?.[index + 1];
    if (want !== undefined && !same(next, want)) {
      throw new Stop('CHANGED');
    }
    hooks.at?.(`${phase}.enter.${index}`);
    process.chdir(step);
    if (!same(statSync('.'), next)) {
      throw new Stop('CHANGED');
    }
    here = next;
    ids.push(next);
  }
  return ids;
}

/**
 * Removes the folders the destination walk made, deepest first, each by name in its confirmed
 * parent and only while it is still the folder that was made; rmdir takes only an empty folder,
 * never a link. Never throws.
 */
function removeCreated(r: MoveRequest, target: readonly Stats[], made: readonly Created[], hooks: MoveHooks): void {
  for (const folder of [...made].reverse()) {
    try {
      walk(r, r.to.steps.slice(0, folder.index), 'clean', hooks, { expected: target });
      const name = r.to.steps[folder.index] ?? '';
      if (same(lstatSync(name), folder.self)) {
        rmdirSync(name);
      }
    } catch {
      // Left where it is: an empty folder at most.
    }
  }
}

/** Moves one item; only for the deleting process, whose current folder it changes. */
export function moveEntryHere(request: MoveRequest, hooks: MoveHooks = {}): MoveReply {
  const { id } = request;
  const refused = (code: string): MoveReply => ({ id, op: 'move', kind: 'refused', code });
  const stranded = (where: 'staging' | 'target' | 'place', other: boolean, code: string): MoveReply => ({
    id,
    op: 'move',
    kind: 'stranded',
    where,
    other,
    code,
  });
  if (!wellFormed(request)) {
    return refused('REQUEST');
  }
  const { from, to, staging } = request;
  const checked = { dev: request.device, ino: request.inode };
  const isItem = (stats: Stats): boolean => !stats.isSymbolicLink() && same(stats, checked);
  const k = from.steps.length - request.shared;
  const m = to.steps.length - request.shared;
  const stagingFromSource = up(k, staging);
  const stagingFromTarget = up(m, staging);
  const made: Created[] = [];
  let target: Stats[] = [];
  let source: Stats[] = [];
  let shared: Stats | undefined;

  // Both ends confirmed, nothing moved yet: the destination first, then the item, then step one.
  try {
    target = walk(request, to.steps, 'target', hooks, { create: { count: to.create, made } });
    shared = target[request.shared];
    if (shared === undefined) {
      throw new Stop('CHANGED');
    }
    if (!absent(to.name)) {
      throw new Stop('EXISTS');
    }
    // The shared folder must be the one the destination walk passed: the staging name lies there.
    source = walk(request, from.steps, 'source', hooks, { expected: target.slice(0, request.shared + 1) });
    const item = lstatSync(from.name);
    if (item.isSymbolicLink()) {
      throw new Stop('LINK');
    }
    const device = hooks.deviceOf === undefined ? item.dev : hooks.deviceOf('item', from.name, item);
    if (!same(item, checked)) {
      throw new Stop('NOT_ITEM');
    }
    if (device !== source.at(-1)?.dev) {
      throw new Stop('CHANGED');
    }
    if (!absent(stagingFromSource)) {
      throw new Stop('STAGING');
    }
    hooks.at?.('source.ready');
    renameSync(from.name, stagingFromSource);
  } catch (error: unknown) {
    // A rename moves all or nothing: nothing moved.
    removeCreated(request, target, made, hooks);
    return refused(codeOf(error));
  }
  const sharedFolder = shared;
  hooks.at?.('step1.done');

  /**
   * Another object landed at `name` in the current, confirmed folder, where the item belongs (the
   * staging name was swapped in the instant between its look and the rename): move it straight out
   * to a fresh, unpredictable name in the shared folder (`levels` steps up), never the fixed
   * staging name, which another program can hold. Its reply, or null when it could not be moved.
   */
  const moveOut = (name: string, levels: number, code: string, other: Stats): MoveReply | 'item' | null => {
    for (let tries = 0; tries < 5; tries++) {
      const fresh = `${OTHER_PREFIX}${hooks.freshName === undefined ? randomBytes(8).toString('hex') : hooks.freshName()}`;
      try {
        if (absent(up(levels, fresh))) {
          // Right before the rename: still the object looked at, never the user's own item, which
          // another program may have swapped back in the meantime (re-review RR-3).
          const now = lstatSync(name);
          if (isItem(now)) {
            return 'item';
          }
          if (!same(now, other)) {
            return null;
          }
          renameSync(name, up(levels, fresh));
          return { id, op: 'move', kind: 'stranded', where: 'shared', name: fresh, other: true, code };
        }
      } catch {
        return null;
      }
    }
    return null;
  };

  /**
   * Moves the item from the staging name back to its place, from the item's confirmed folder (the
   * current one, or reached again by the same walk, every folder as the source walk saw it). Only
   * the checked object is ever moved back, and never onto anything at its place; another object
   * that lands there in the instant after the look is moved straight out again.
   */
  const backFromHere = (code: string): MoveReply => {
    if (!absent(from.name)) {
      return stranded('staging', false, code);
    }
    if (!isItem(lstatSync(stagingFromSource))) {
      return stranded('staging', true, code);
    }
    hooks.at?.('back.ready');
    renameSync(stagingFromSource, from.name);
    let landed: Stats | null = null;
    try {
      landed = lstatSync(from.name);
    } catch {
      // Gone in the instant since the rename: nothing stands at the item's place.
    }
    if (landed !== null && isItem(landed)) {
      return { id, op: 'move', kind: 'put-back', code };
    }
    if (landed === null) {
      return stranded('staging', false, code);
    }
    const out = moveOut(from.name, k, code, landed);
    return out === 'item' ? { id, op: 'move', kind: 'put-back', code } : out ?? stranded('place', true, code);
  };
  const putBack = (code: string): MoveReply => {
    try {
      walk(request, from.steps, 'back', hooks, { expected: source });
      return backFromHere(code);
    } catch {
      // The walk back failed, or the staging name cannot be read: the item should still be there.
      return stranded('staging', false, code);
    }
  };

  // Step one landed at `<..×k>/<staging>`: that must be the shared folder (a folder above the
  // item's that moved since the walk sends `..` elsewhere). Whether the checked object is what
  // stands at the staging name is checked right before each rename that takes it from there.
  let inShared: boolean;
  try {
    inShared = same(statSync(up(k)), sharedFolder);
  } catch {
    // The folder above cannot be looked at (its search permission was taken away): put it back.
    inShared = false;
  }
  if (!inShared) {
    // Still standing in the item's folder: put it back from here, both ends pinned.
    let reply: MoveReply;
    try {
      reply = backFromHere('CHANGED');
    } catch {
      reply = stranded('staging', false, 'CHANGED');
    }
    removeCreated(request, target, made, hooks);
    return reply;
  }

  // The destination again, every folder as the first walk saw it, then step two.
  try {
    walk(request, to.steps, 'again', hooks, { expected: target });
    if (!absent(to.name)) {
      throw new Stop('EXISTS');
    }
    if (!isItem(lstatSync(stagingFromTarget))) {
      // Another program swapped the item's name or the staging name: whatever stands there is not
      // moved again (it could be planted anywhere it is put); the item may be elsewhere.
      removeCreated(request, target, made, hooks);
      return stranded('staging', true, 'NOT_ITEM');
    }
    hooks.at?.('again.ready');
    renameSync(stagingFromTarget, to.name);
  } catch (error: unknown) {
    const reply = putBack(codeOf(error));
    removeCreated(request, target, made, hooks);
    return reply;
  }
  hooks.at?.('step2.done');

  // Step two landed in the destination folder: the checked object must be there.
  let arrived: Stats | null = null;
  try {
    arrived = lstatSync(to.name);
  } catch {
    // Gone in the instant since the rename.
  }
  if (arrived !== null && isItem(arrived)) {
    return { id, op: 'move', kind: 'moved' };
  }
  if (arrived === null) {
    return stranded('target', false, 'GONE');
  }
  // Another object reached the destination in the item's place: move it straight out to a fresh
  // name in the shared folder, so it is never left where the item belongs.
  const out = moveOut(to.name, m, 'NOT_ITEM', arrived);
  if (out === 'item') {
    return { id, op: 'move', kind: 'moved' };
  }
  if (out !== null) {
    removeCreated(request, target, made, hooks);
    return out;
  }
  // Left at the destination: the caller records it as not moved.
  return stranded('target', true, 'NOT_ITEM');
}
