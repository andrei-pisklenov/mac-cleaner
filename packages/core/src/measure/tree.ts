// The Large folders view: how much space each folder of the home folder takes, level by level.
// Read only, like measure() in measure.ts (lstat and readdir, never a file opened, links never
// followed, never another disk), but it keeps a size per folder for the first few levels and it
// respects the deny-list (walkAccess): protected trees are not entered, and Photos or Music
// libraries and .git folders are sized without their contents being listed. A folder macOS does not
// answer for (reads.ts) counts as unreadable, and the walk goes on.
import type { Stats } from 'node:fs';
import path from 'node:path';

import { HOME_TREE_DEPTH, nameMayBeDenied, SYNCED_TOP, walkAccess } from '../deny.ts';
import { isStrictlyInside } from '../paths.ts';
import { lstatFast, readdirFast } from '../reads.ts';
import { birthTimeMs, rootStatsOf } from './measure.ts';
import { allocatedBytes } from './size.ts';

/**
 * - `enter`: listed and measured.
 * - `size-only`: measured, contents never listed (a Photos or Music library, a .git folder).
 * - `closed`: protected (Mail, Messages, iCloud Drive, CloudStorage, .ssh, the app's own data):
 *   not entered, size not measured.
 * - `synced`: a cloud service's folder in the home folder (Dropbox, OneDrive...): not entered,
 *   so the walk never makes the service fetch anything.
 */
export type FolderAccess = 'enter' | 'size-only' | 'closed' | 'synced';

export interface FolderNode {
  name: string;
  /** Real path. */
  path: string;
  access: FolderAccess;
  /** Bytes allocated on disk for everything inside; a hard-linked file counts once per walk. */
  bytes: number;
  files: number;
  folders: number;
  /** Files directly in this folder (not in a listed subfolder): their bytes and count. */
  ownBytes: number;
  ownFiles: number;
  /** Entries inside that could not be read; the size is then a lower bound. */
  unreadable: number;
  /** Protected or synced folders deeper inside that were not entered. */
  closedInside: number;
  /** Files with content but no blocks on disk (cloud files not downloaded). */
  notOnDisk: number;
  /** Folders on another disk mounted inside; skipped. */
  otherDisks: number;
  newestChangeMs: number;
  /** When the folder itself was created (its birth time); 0 when unknown or not entered. */
  createdMs: number;
  /**
   * The same counts for this folder without its listed subfolders, so the totals can be worked out
   * again when a subfolder is measured again (retotal).
   */
  own: {
    folders: number;
    unreadable: number;
    closedInside: number;
    notOnDisk: number;
    otherDisks: number;
    newestChangeMs: number;
  };
  /** Subfolders, largest first, when this folder was listed (within the depth); null otherwise. */
  children: FolderNode[] | null;
}

export interface TreeProgress {
  files: number;
  folders: number;
  bytes: number;
}

export interface TreeOptions {
  /** The home folder (real path): decides what is protected and which folders are synced. */
  home: string;
  /** Levels below the root that get their own sizes (1 = the root's subfolders). Default 3. */
  depth?: number;
  concurrency?: number;
  signal?: AbortSignal;
  /** Called now and then while the walk runs. */
  onProgress?: (progress: TreeProgress) => void;
}

const PROGRESS_EVERY_MS = 200;

function newNode(name: string, realPath: string, access: FolderAccess, listed: boolean): FolderNode {
  return {
    name,
    path: realPath,
    access,
    bytes: 0,
    files: 0,
    folders: 0,
    ownBytes: 0,
    ownFiles: 0,
    unreadable: 0,
    closedInside: 0,
    notOnDisk: 0,
    otherDisks: 0,
    newestChangeMs: 0,
    createdMs: 0,
    own: { folders: 0, unreadable: 0, closedInside: 0, notOnDisk: 0, otherDisks: 0, newestChangeMs: 0 },
    children: listed ? [] : null,
  };
}

/** How the walk treats a folder; cheap below the depth of the protected trees. */
function accessOf(folder: string, name: string, parent: string, home: string): FolderAccess {
  if (parent === home && SYNCED_TOP.test(name)) {
    return 'synced';
  }
  const depth = path.relative(home, folder).split(path.sep).length;
  if (depth > HOME_TREE_DEPTH && !nameMayBeDenied(name)) {
    return 'enter';
  }
  return walkAccess(folder, home);
}

/**
 * Works out a folder's totals from its own counts and its subfolders' totals (which must be
 * right already), and sorts the subfolders, largest first. Exported for the app, which uses it when
 * a subfolder was measured again.
 */
export function retotal(node: FolderNode): void {
  const { own } = node;
  node.bytes = node.ownBytes;
  node.files = node.ownFiles;
  node.folders = own.folders;
  node.unreadable = own.unreadable;
  node.closedInside = own.closedInside;
  node.notOnDisk = own.notOnDisk;
  node.otherDisks = own.otherDisks;
  node.newestChangeMs = own.newestChangeMs;
  for (const child of node.children ?? []) {
    node.bytes += child.bytes;
    node.files += child.files;
    node.folders += child.folders + 1;
    node.unreadable += child.unreadable;
    node.closedInside += child.closedInside + (child.access === 'closed' || child.access === 'synced' ? 1 : 0);
    node.notOnDisk += child.notOnDisk;
    node.otherDisks += child.otherDisks;
    node.newestChangeMs = Math.max(node.newestChangeMs, child.newestChangeMs);
  }
  node.children?.sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
}

/** retotal() for a whole tree, deepest folders first. */
function total(node: FolderNode): void {
  for (const child of node.children ?? []) {
    total(child);
  }
  retotal(node);
}

/**
 * Measures `root` (a real path inside or equal to `home`, which the walk may enter) and returns
 * its folder tree down to `depth` levels. Throws when the root cannot be read, is a symbolic link
 * or is protected.
 */
export async function measureTree(root: string, options: TreeOptions): Promise<FolderNode> {
  const { home, signal } = options;
  const depth = options.depth ?? 3;
  const concurrency = options.concurrency ?? 32;
  if (!Number.isInteger(depth) || depth < 1 || !Number.isInteger(concurrency) || concurrency < 1) {
    throw new RangeError('Invalid depth or concurrency');
  }
  if (root !== home && !isStrictlyInside(root, home)) {
    throw new Error('Only folders in the home folder are measured');
  }
  signal?.throwIfAborted();
  const rootStats = await rootStatsOf(root);
  if (rootStats.isSymbolicLink() || !rootStats.isDirectory()) {
    throw new Error('Not a folder');
  }
  if (walkAccess(root, home) !== 'enter') {
    throw new Error('This folder is protected');
  }
  const rootDevice = rootStats.dev;
  const tree = newNode(path.basename(root), root, 'enter', true);
  tree.ownBytes += allocatedBytes(rootStats);
  tree.own.newestChangeMs = rootStats.mtimeMs;
  tree.createdMs = birthTimeMs(rootStats);
  const progress: TreeProgress = { files: 0, folders: 0, bytes: 0 };
  let lastProgress = Date.now();
  const seenLinked = new Set<string>();

  /** A folder to list: its path, the deepest folder node it belongs to, and its level below the root. */
  interface DirJob {
    dir: string;
    owner: FolderNode;
    level: number;
    /** Inside a size-only folder (a library, .git): everything below is measured, nothing listed. */
    sizeOnly: boolean;
  }
  /** An entry to lstat, with the folder it is in. */
  interface EntryJob { entry: string; name: string; parent: DirJob }
  const work: (DirJob | EntryJob)[] = [{ dir: root, owner: tree, level: 0, sizeOnly: false }];

  const account = (job: EntryJob, stats: Stats): void => {
    const { owner } = job.parent;
    const listedParent = job.parent.owner.path === job.parent.dir && owner.children !== null;
    if (stats.isSymbolicLink()) {
      owner.ownBytes += allocatedBytes(stats);
      progress.bytes += allocatedBytes(stats);
      return;
    }
    if (stats.dev !== rootDevice) {
      owner.own.otherDisks += 1;
      return;
    }
    if (stats.isDirectory()) {
      progress.folders += 1;
      const access = job.parent.sizeOnly ? 'enter' : accessOf(job.entry, job.name, job.parent.dir, home);
      const sizeOnly = job.parent.sizeOnly || access === 'size-only';
      const level = job.parent.level + 1;
      if (listedParent) {
        // A subfolder of a listed folder gets its own node, also when it is not entered.
        const child = newNode(job.name, job.entry, access, access === 'enter' && level < depth);
        owner.children?.push(child);
        if (access === 'enter' || access === 'size-only') {
          child.ownBytes += allocatedBytes(stats);
          child.own.newestChangeMs = stats.mtimeMs;
          child.createdMs = birthTimeMs(stats);
          progress.bytes += allocatedBytes(stats);
          work.push({ dir: job.entry, owner: child, level, sizeOnly });
        }
        return;
      }
      if (access === 'closed' || access === 'synced') {
        owner.own.closedInside += 1;
        return;
      }
      owner.own.folders += 1;
      owner.ownBytes += allocatedBytes(stats);
      progress.bytes += allocatedBytes(stats);
      owner.own.newestChangeMs = Math.max(owner.own.newestChangeMs, stats.mtimeMs);
      work.push({ dir: job.entry, owner, level, sizeOnly });
      return;
    }
    owner.ownFiles += 1;
    progress.files += 1;
    owner.own.newestChangeMs = Math.max(owner.own.newestChangeMs, stats.mtimeMs);
    if (stats.nlink > 1 && stats.isFile()) {
      const key = `${String(stats.dev)}:${String(stats.ino)}`;
      if (seenLinked.has(key)) {
        return;
      }
      seenLinked.add(key);
    }
    if (stats.isFile() && stats.size > 0 && stats.blocks === 0) {
      owner.own.notOnDisk += 1;
    }
    owner.ownBytes += allocatedBytes(stats);
    progress.bytes += allocatedBytes(stats);
  };

  await new Promise<void>((resolve, reject) => {
    let active = 0;
    let finished = false;
    const fail = (error: unknown): void => {
      finished = true;
      reject(error instanceof Error ? error : new Error(String(error)));
    };
    const pump = (): void => {
      if (finished) {
        return;
      }
      if (signal?.aborted === true) {
        fail(signal.reason);
        return;
      }
      if (options.onProgress !== undefined && Date.now() - lastProgress >= PROGRESS_EVERY_MS) {
        lastProgress = Date.now();
        options.onProgress({ ...progress });
      }
      while (active < concurrency && work.length > 0) {
        const job = work.pop();
        if (job === undefined) {
          break;
        }
        active += 1;
        if ('dir' in job) {
          readdirFast(job.dir, (error, names) => {
            active -= 1;
            if (error === null) {
              const prefix = job.dir.endsWith('/') ? job.dir : `${job.dir}/`;
              for (const name of names) {
                work.push({ entry: prefix + name, name, parent: job });
              }
            } else {
              job.owner.own.unreadable += 1;
            }
            pump();
          });
        } else {
          lstatFast(job.entry, (error, stats) => {
            active -= 1;
            if (error === null) {
              account(job, stats);
            } else {
              job.parent.owner.own.unreadable += 1;
            }
            pump();
          });
        }
      }
      if (active === 0 && work.length === 0) {
        finished = true;
        resolve();
      }
    };
    pump();
  });
  total(tree);
  options.onProgress?.({ ...progress });
  return tree;
}
