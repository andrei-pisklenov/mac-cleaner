// Which lockfile installs a project: its own, or a workspace root's above it.
import path from 'node:path';

import { isStrictlyInside } from '../../../paths.ts';
import { lstat, readFile } from '../../../reads.ts';

/** Lockfiles of npm, Yarn, pnpm and Bun, in the order they are reported. */
const LOCKFILES = [
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lock',
  'bun.lockb',
] as const;

/** True when `folder` has an entry called `name` (a link counts; it is not followed). */
export async function hasEntry(folder: string, name: string): Promise<boolean> {
  try {
    await lstat(path.join(folder, name));
    return true;
  } catch {
    return false;
  }
}

/** True when the folder's package.json declares workspaces, or it has a pnpm-workspace.yaml. */
async function declaresWorkspaces(folder: string): Promise<boolean> {
  if (await hasEntry(folder, 'pnpm-workspace.yaml')) {
    return true;
  }
  try {
    const json = JSON.parse(await readFile(path.join(folder, 'package.json'), 'utf8')) as unknown;
    return typeof json === 'object' && json !== null && 'workspaces' in json;
  } catch {
    return false;
  }
}

/**
 * The folder whose lockfile installs `project`: the project itself, or the nearest folder above
 * it (not above its git root or `stop`) that has a lockfile and declares workspaces. A lockfile
 * above a project that is not a workspace member (an example installed on its own, a build copy)
 * does not describe that project's node_modules, so it counts as no lockfile.
 */
export async function lockRootOf(project: string, stop: string): Promise<{ root: string; lockfiles: string[] } | null> {
  let folder = project;
  while (folder === stop || isStrictlyInside(folder, stop)) {
    const lockfiles: string[] = [];
    for (const name of LOCKFILES) {
      if (await hasEntry(folder, name)) {
        lockfiles.push(name);
      }
    }
    if (lockfiles.length > 0) {
      return folder === project || await declaresWorkspaces(folder) ? { root: folder, lockfiles } : null;
    }
    if (await hasEntry(folder, '.git') || folder === stop) {
      return null;
    }
    folder = path.dirname(folder);
  }
  return null;
}
