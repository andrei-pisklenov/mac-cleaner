// What git knows about a project folder, read from the files in .git (the index, .gitignore files);
// git itself never runs.
import path from 'node:path';

import { isStrictlyInside } from '../../../paths.ts';
import { lstat, readdir, readFile } from '../../../reads.ts';

export interface GitInfo {
  /** The working tree's top folder (holding .git). */
  root: string;
  /**
   * The git folder: `.git`, or for a worktree or submodule the folder its `.git` file points to.
   * Null when that `.git` file cannot be read or names no folder: what git tracks is then unknown.
   */
  gitDir: string | null;
  /** A linked worktree (`git worktree add`): its git folder has a `commondir` file. Submodules do not. */
  worktree: boolean;
}

/** The git working tree that contains `folder`, looking up to (not above) `stop`. */
export async function gitInfoOf(folder: string, stop: string): Promise<GitInfo | null> {
  let current = folder;
  while (current === stop || isStrictlyInside(current, stop)) {
    const dotGit = path.join(current, '.git');
    const stats = await lstat(dotGit).catch(() => null);
    if (stats?.isDirectory() === true) {
      return { root: current, gitDir: dotGit, worktree: false };
    }
    if (stats?.isFile() === true) {
      // A worktree or submodule: ".git" is a file with "gitdir: <path>". Only stat()ed below.
      const text = await readFile(dotGit, 'utf8').catch(() => '');
      const match = /^gitdir:\s*(.+)$/m.exec(text);
      const gitDir = match?.[1] === undefined ? null : path.resolve(current, match[1].trim());
      const linked = gitDir !== null && await lstat(path.join(gitDir, 'commondir')).then(() => true, () => false);
      return { root: current, gitDir, worktree: linked };
    }
    if (current === stop) {
      return null;
    }
    current = path.dirname(current);
  }
  return null;
}

/**
 * Whether git tracks anything below `modules`. Reads the git index and looks for the folder's
 * path in it. False outside git and in a repository without an index (nothing tracked yet). Null
 * ("unknown") when the git folder or its index cannot be read, and for index version 4, which
 * compresses paths so they cannot be checked.
 */
export async function tracksModules(git: GitInfo | null, modules: string): Promise<boolean | null> {
  if (git === null) {
    return false;
  }
  if (git.gitDir === null) {
    return null;
  }
  let index: Buffer;
  try {
    index = await readFile(path.join(git.gitDir, 'index'));
  } catch (error: unknown) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? false : null;
  }
  if (index.length < 12 || index.toString('latin1', 0, 4) !== 'DIRC') {
    return null;
  }
  if (index.readUInt32BE(4) >= 4) {
    return null;
  }
  const relative = path.relative(git.root, modules).split(path.sep).join('/');
  return index.includes(Buffer.from(`${relative}/`, 'utf8'));
}

/**
 * Strict form of tracksModules for folders without a tool's marker (dist, build): true or false
 * only when the folder is in a git repository whose index could be read completely. Null
 * ("unknown") outside git, without an index, for index version 4 and for a split index.
 */
export async function tracksFolderStrict(git: GitInfo | null, folder: string): Promise<boolean | null> {
  if (git?.gitDir == null) {
    return null;
  }
  try {
    // A split index keeps most paths in a shared index file: the main index alone is not complete.
    if ((await readdir(git.gitDir)).some((name) => name.startsWith('sharedindex.'))) {
      return null;
    }
    await lstat(path.join(git.gitDir, 'index'));
  } catch {
    return null;
  }
  return tracksModules(git, folder);
}

/** A .gitignore line reduced to what this check understands, or null for a pattern it does not. */
function literalPattern(line: string): { negated: boolean; anchored: boolean; text: string } | null {
  let text = line.replace(/\s+$/, '');
  if (text === '' || text.startsWith('#')) {
    return null;
  }
  const negated = text.startsWith('!');
  if (negated) {
    text = text.slice(1);
  }
  if (text.startsWith('**/')) {
    text = text.slice(3);
  } else if (text.startsWith('/') || text.slice(0, -1).includes('/')) {
    return { negated, anchored: true, text: text.replace(/^\//, '').replace(/\/$/, '') };
  }
  return { negated, anchored: false, text: text.replace(/\/$/, '') };
}

/**
 * Whether a .gitignore in `folder`'s parent or above it, up to the repository's top folder, names
 * `folder` with a literal pattern: `dist`, `dist/`, `/dist`, `**\/dist`, or the path from that
 * .gitignore (`packages/app/dist`). Wildcards, git's other exclude files and global excludes are
 * not read, so anything else counts as not ignored. A negation (`!`) that mentions the folder's
 * name anywhere makes it not ignored too.
 */
export async function gitignoreNames(gitRoot: string, folder: string): Promise<boolean> {
  const name = path.basename(folder);
  let ignored = false;
  let dir = path.dirname(folder);
  while (dir === gitRoot || isStrictlyInside(dir, gitRoot)) {
    let text = '';
    try {
      text = await readFile(path.join(dir, '.gitignore'), 'utf8');
    } catch {
      // No .gitignore here.
    }
    const relative = path.relative(dir, folder).split(path.sep).join('/');
    for (const line of text.split('\n')) {
      const pattern = literalPattern(line);
      if (pattern === null) {
        continue;
      }
      if (pattern.negated && line.includes(name)) {
        return false;
      }
      if (!pattern.negated && (pattern.anchored ? pattern.text === relative : pattern.text === name)) {
        ignored = true;
      }
    }
    if (dir === gitRoot) {
      break;
    }
    dir = path.dirname(dir);
  }
  return ignored;
}
