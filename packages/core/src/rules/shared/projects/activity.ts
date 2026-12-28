// When a project was last worked on: its own files, its last install, its git index.
import type { Dirent } from 'node:fs';
import path from 'node:path';

import { createLimiter } from '../../../limit.ts';
import { lstat, readdir } from '../../../reads.ts';
import type { GitInfo } from './git.ts';

/** Files package managers write into node_modules at the end of an install. */
const INSTALL_MARKERS = ['.package-lock.json', '.yarn-state.yml', '.modules.yaml', '.yarn-integrity'] as const;

/** A project with more own files than this is not checked completely, so it is never offered. */
const MAX_PROJECT_FILES = 300_000;

/** A file's modification time, or 0 when it cannot be read. */
export async function mtimeOf(file: string): Promise<number> {
  try {
    return (await lstat(file)).mtimeMs;
  } catch {
    return 0;
  }
}

export interface Activity {
  /** Newest change found, in ms since the epoch (0 when nothing was found). */
  newestMs: number;
  /** The walk stopped at MAX_PROJECT_FILES or met an unreadable folder: not checked completely. */
  incomplete: boolean;
}

/**
 * Newest change of the project's own files: everything under `root` except node_modules,
 * .git, nested git repositories or worktrees, symbolic links and Finder's .DS_Store. Build
 * output counts: a build that ran is activity. Stops early once a change after `cutoffMs` is seen.
 */
export async function newestOwnChange(
  root: string,
  cutoffMs: number,
  signal?: AbortSignal,
  /** Also skip these subfolders (tool output with its own activity markers). */
  skip?: (name: string, siblings: ReadonlySet<string>) => boolean,
): Promise<Activity> {
  const limit = createLimiter(16);
  let newest = 0;
  let files = 0;
  let incomplete = false;
  let done = false;

  const visit = async (folder: string, top: boolean): Promise<void> => {
    if (done || signal?.aborted === true) {
      return;
    }
    let entries: Dirent[];
    try {
      entries = await limit(() => readdir(folder, { withFileTypes: true }));
    } catch {
      // Unreadable (permissions, privacy protection): recent work may sit in there.
      incomplete = true;
      return;
    }
    if (!top && entries.some((e) => e.name === '.git')) {
      return; // Another repository or a worktree: it has its own activity.
    }
    const children: string[] = [];
    const siblings = skip === undefined ? null : new Set(entries.map((e) => e.name));
    await Promise.all(entries.map(async (entry) => {
      const name = entry.name;
      if (done || entry.isSymbolicLink() || name === 'node_modules' || name === '.git' || name === '.DS_Store') {
        return;
      }
      const child = path.join(folder, name);
      if (entry.isDirectory()) {
        if (siblings !== null && skip?.(name, siblings) === true) {
          return;
        }
        children.push(child);
        return;
      }
      files += 1;
      if (files > MAX_PROJECT_FILES) {
        incomplete = true;
        done = true;
        return;
      }
      const mtime = await limit(() => mtimeOf(child));
      newest = Math.max(newest, mtime);
      if (newest > cutoffMs) {
        done = true;
      }
    }));
    // Subfolders in parallel; the limiter above bounds the file system calls.
    await Promise.all(children.map(async (child) => visit(child, false)));
  };

  await visit(root, true);
  return { newestMs: newest, incomplete };
}

/** Newest install marker inside node_modules, or 0. */
export async function newestInstall(modules: string): Promise<number> {
  let newest = 0;
  for (const marker of INSTALL_MARKERS) {
    newest = Math.max(newest, await mtimeOf(path.join(modules, marker)));
  }
  return newest;
}

/** Newest change of the git index or the HEAD reflog (commits, checkouts, pulls, status). */
export async function newestGitChange(git: GitInfo | null): Promise<number> {
  if (git?.gitDir == null) {
    return 0;
  }
  return Math.max(await mtimeOf(path.join(git.gitDir, 'index')), await mtimeOf(path.join(git.gitDir, 'logs', 'HEAD')));
}
