// The walk that deletes a stored quarantine entry for good without ever following a link, even one
// another program swaps in while it runs (specs/20261220-225901-purge-never-follows-links/). It
// runs only inside a deleting process of its own (delete-protocol.ts), because it moves with
// process.chdir, which changes the folder of the whole process.
//
// Every name is resolved by the kernel against the current folder, which is a reference to a
// folder, not a path: renaming or swapping a folder above cannot redirect it. chdir itself follows
// a link, so after every step into a folder and every step back up, stat('.') must show the device
// and inode the walk looked at a moment before; nothing is listed or deleted before that. On a
// mismatch the walk stops at once. The walk reaches the entry the same way, one name at a time
// down from the home folder, so no path lookup decides where it deletes. It stays on the entry's
// volume and keeps its own stack, so depth has no limit. Synchronous calls only, so nothing else
// runs between a check and the step it guards.
import { lstatSync, readdirSync, rmdirSync, statSync, unlinkSync } from 'node:fs';
import type { Dirent, Stats } from 'node:fs';
import path from 'node:path';

/** What the purge asks for: one stored entry, reached by name from the home folder. */
export interface DeleteRequest {
  id: number;
  /** The home folder: absolute, the walk's only path lookup. */
  home: string;
  homeDevice: number;
  homeInode: number;
  /** The names from the home folder down to the stored entry's folder (a run's `items` folder), one component each. */
  steps: string[];
  /** The stored entry's name in that folder: one component. */
  name: string;
  /** The stored entry as the purge saw it. */
  device: number;
  inode: number;
}

/**
 * The walk's answer: done, stopped because a folder changed, or done with parts left. `deleted`
 * counts the files, links and folders it removed, so a stop before the first one is known to have
 * deleted nothing (specs/20261221-125240-restore-protected-places/ FR-006).
 */
export type DeleteReply =
  | { id: number; ok: true }
  | { id: number; ok: false; kind: 'changed'; deleted: number }
  | { id: number; ok: false; kind: 'problems'; path: string; code: string; more: number; deleted: number };

/**
 * For tests only, so each check can be shown to matter; the deleting process never passes any
 * (serveDeletes calls the walk without hooks), and without them the walk behaves as written.
 */
export interface WalkHooks {
  /** Runs right before the walk enters a folder (its path inside the entry, '' for the entry). */
  beforeEnter?: (relativePath: string) => void;
  /** Runs right before the walk looks at one of the folders above the entry (its index in `steps`). */
  beforeStep?: (index: number) => void;
  /** Runs between the walk's look at a folder above the entry and its chdir into it. */
  afterLook?: (index: number) => void;
  /** Replaces the device a volume check reads (where: 'step', 'entry' or 'inside'; the name or path). */
  deviceOf?: (where: 'step' | 'entry' | 'inside', name: string, stats: Stats) => number;
  /** Replaces the chdir into a folder inside the entry. */
  chdir?: (name: string) => void;
}

/** The device a volume check compares: the real one, unless a test replaces it. */
function deviceOf(hooks: WalkHooks, where: 'step' | 'entry' | 'inside', name: string, stats: Stats): number {
  return hooks.deviceOf === undefined ? stats.dev : hooks.deviceOf(where, name, stats);
}

/** A failed identity check: the walk no longer knows where it stands, so it stops the entry. */
class Changed extends Error {}

interface Problems {
  /** What was removed so far. */
  deleted: number;
  first: { path: string; code: string } | null;
  count: number;
}

/** A folder the walk stands in or below: its name in its parent, its path inside the entry, its children. */
interface Frame {
  name: string;
  relativePath: string;
  self: Stats;
  parent: Stats;
  children: Dirent[];
  next: number;
}

function sameObject(a: Stats, b: { dev: number; ino: number }): boolean {
  return a.dev === b.dev && a.ino === b.ino;
}

function errorCode(error: unknown): string {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return typeof code === 'string' ? code : error instanceof Error ? error.message : String(error);
}

/** Counts a part that stays; the first one names the reason, by its path inside the entry. */
function note(problems: Problems, relativePath: string, code: string): void {
  problems.count += 1;
  problems.first ??= { path: relativePath === '' ? '.' : relativePath, code };
}

/** A single path component: no separator, not empty, `.` or `..`. */
export function isPlainName(name: string): boolean {
  return name !== '' && name !== '.' && name !== '..' && !name.includes('/') && !name.includes('\0');
}

/** False for a listing entry whose type the file system did not report (DT_UNKNOWN). */
function hasKnownType(entry: Dirent): boolean {
  return entry.isFile() || entry.isSymbolicLink() || entry.isDirectory() || entry.isFIFO() || entry.isSocket()
    || entry.isBlockDevice() || entry.isCharacterDevice();
}

/** `chdir` into `name` and confirm by device and inode that the walk stands in `expected`. */
function enter(name: string, expected: Stats): void {
  process.chdir(name);
  if (!sameObject(statSync('.'), expected)) {
    throw new Changed();
  }
}

/**
 * Tries to enter the folder `name` (identity `self`) from the confirmed folder `parent`. Returns
 * false when it cannot be entered (it stays, with everything in it); after such a failure the walk
 * confirms it still stands in `parent`.
 */
function tryEnter(
  name: string,
  relativePath: string,
  self: Stats,
  parent: Stats,
  problems: Problems,
  hooks: WalkHooks,
): boolean {
  hooks.beforeEnter?.(relativePath);
  try {
    if (hooks.chdir === undefined) {
      process.chdir(name);
    } else {
      hooks.chdir(name);
    }
  } catch (error: unknown) {
    if (!sameObject(statSync('.'), parent)) {
      throw new Changed();
    }
    note(problems, relativePath, errorCode(error));
    return false;
  }
  if (!sameObject(statSync('.'), self)) {
    throw new Changed();
  }
  return true;
}

function list(relativePath: string, problems: Problems): Dirent[] {
  try {
    return readdirSync('.', { withFileTypes: true });
  } catch (error: unknown) {
    note(problems, relativePath, errorCode(error));
    return [];
  }
}

/**
 * Deletes the folder `name` (identity `root`) inside the confirmed current folder (identity
 * `parent`), with a stack of its own. Throws Changed when it stands anywhere it did not look at.
 */
function deleteTree(name: string, root: Stats, parent: Stats, problems: Problems, hooks: WalkHooks): void {
  if (!tryEnter(name, '', root, parent, problems, hooks)) {
    return;
  }
  const stack: Frame[] = [{ name, relativePath: '', self: root, parent, children: list('', problems), next: 0 }];
  for (let top = stack.at(-1); top !== undefined; top = stack.at(-1)) {
    const child = top.children[top.next];
    if (child === undefined) {
      // Every child is done: back up, confirm the parent, then remove the folder by name.
      stack.pop();
      process.chdir('..');
      if (!sameObject(statSync('.'), top.parent)) {
        // The folder was moved elsewhere while the walk was inside: '..' is now someone else's.
        throw new Changed();
      }
      try {
        // rmdir by name in the confirmed parent: only an empty folder, never a link (ENOTDIR).
        rmdirSync(top.name);
        problems.deleted += 1;
      } catch (error: unknown) {
        note(problems, top.relativePath, errorCode(error));
      }
      continue;
    }
    top.next += 1;
    const childPath = top.relativePath === '' ? child.name : path.join(top.relativePath, child.name);
    // The listing's type saves an lstat per file. Only a folder needs one, for the identity its
    // entering is checked against; a type the file system does not report gets one too.
    let folder: Stats | null = null;
    if (child.isDirectory() || !hasKnownType(child)) {
      try {
        const stats = lstatSync(child.name);
        folder = stats.isDirectory() ? stats : null;
      } catch (error: unknown) {
        note(problems, childPath, errorCode(error));
        continue;
      }
    }
    if (folder === null) {
      // Files and links alike: unlink removes a link itself. A name swapped for a folder since the
      // listing fails here (EPERM) and stays.
      try {
        unlinkSync(child.name);
        problems.deleted += 1;
      } catch (error: unknown) {
        note(problems, childPath, errorCode(error));
      }
    } else if (deviceOf(hooks, 'inside', childPath, folder) !== root.dev) {
      // Another volume mounted inside the entry: never entered, never emptied (like rm -x).
      note(problems, childPath, 'EXDEV');
    } else if (tryEnter(child.name, childPath, folder, top.self, problems, hooks)) {
      const children = list(childPath, problems);
      stack.push({ name: child.name, relativePath: childPath, self: folder, parent: top.self, children, next: 0 });
    }
  }
}

/**
 * Walks down from the home folder to the stored entry's folder, one name at a time, each a plain
 * folder confirmed by device and inode after entering it. Returns the identity of that folder.
 */
function descend(request: DeleteRequest, hooks: WalkHooks): Stats {
  process.chdir(request.home);
  let here = statSync('.');
  if (!sameObject(here, { dev: request.homeDevice, ino: request.homeInode })) {
    throw new Changed();
  }
  for (const [index, step] of request.steps.entries()) {
    hooks.beforeStep?.(index);
    const next = lstatSync(step);
    if (next.isSymbolicLink() || !next.isDirectory() || deviceOf(hooks, 'step', step, next) !== here.dev) {
      throw new Changed();
    }
    hooks.afterLook?.(index);
    enter(step, next);
    here = next;
  }
  return here;
}

/**
 * Deletes one stored entry. Only for the deleting process: it changes the process's current
 * folder and leaves it wherever the walk stopped.
 */
export function deleteEntryHere(request: DeleteRequest, hooks: WalkHooks = {}): DeleteReply {
  const { id, name } = request;
  const problems: Problems = { deleted: 0, first: null, count: 0 };
  try {
    const plain = request.steps.length > 0 && request.steps.every(isPlainName) && isPlainName(name);
    if (!path.isAbsolute(request.home) || !plain) {
      throw new Changed();
    }
    const parent = descend(request, hooks);
    const entry = lstatSync(name);
    const expected = { dev: request.device, ino: request.inode };
    if (entry.isSymbolicLink() || !sameObject(entry, expected) || deviceOf(hooks, 'entry', name, entry) !== parent.dev) {
      throw new Changed();
    }
    if (entry.isDirectory()) {
      deleteTree(name, entry, parent, problems, hooks);
    } else {
      try {
        // One file: either deleted (the walk is done) or not (nothing deleted), so no count.
        unlinkSync(name);
      } catch (error: unknown) {
        note(problems, '', errorCode(error));
      }
    }
  } catch (error: unknown) {
    if (error instanceof Changed) {
      return { id, ok: false, kind: 'changed', deleted: problems.deleted };
    }
    // Anything else (a folder on the way vanished or cannot be entered, an error without a code):
    // the walk stopped where it was, and the purge reports what is left.
    note(problems, '', errorCode(error));
  }
  if (problems.first !== null) {
    const { path: first, code } = problems.first;
    return { id, ok: false, kind: 'problems', path: first, code, more: problems.count - 1, deleted: problems.deleted };
  }
  return { id, ok: true };
}
