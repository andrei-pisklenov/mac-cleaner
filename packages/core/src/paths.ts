import path from 'node:path';

import { lsofCaretForm } from './system/parse.ts';

/**
 * Expands a leading `~` or `~/` to the given home folder. Other paths are returned resolved.
 * `~user` forms are rejected: rules only ever refer to the current user's home.
 */
export function expandHome(input: string, home: string): string {
  if (!path.isAbsolute(home)) {
    throw new Error(`Home folder must be an absolute path: ${home}`);
  }
  if (input === '~') {
    return path.resolve(home);
  }
  if (input.startsWith('~/')) {
    return path.resolve(home, input.slice(2));
  }
  if (input.startsWith('~')) {
    throw new Error(`Only the current user's home is supported: ${input}`);
  }
  if (!path.isAbsolute(input)) {
    throw new Error(`Path must be absolute or start with ~/: ${input}`);
  }
  return path.resolve(input);
}

/**
 * True when `candidate` lies strictly inside `root` (the root itself does not count).
 *
 * Purely lexical: both paths are normalised, but symbolic links are NOT resolved here.
 * Callers must pass real paths (realPath() from realpath.ts, not plain fs.realpath, which keeps
 * the typed case) when the answer is used to allow an action.
 */
export function isStrictlyInside(candidate: string, root: string): boolean {
  if (!path.isAbsolute(candidate) || !path.isAbsolute(root)) {
    return false;
  }
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative !== ''
    && relative !== '..'
    && !relative.startsWith(`..${path.sep}`)
    && !path.isAbsolute(relative);
}

/**
 * True when `a` and `b` are the same path or one lies inside the other. Purely lexical and
 * case-sensitive, like isStrictlyInside: pass real paths.
 */
export function isSameOrNested(a: string, b: string): boolean {
  return path.resolve(a) === path.resolve(b) || isStrictlyInside(a, b) || isStrictlyInside(b, a);
}

/**
 * True when a program has `folder` itself or anything inside it open (a file, or its working
 * folder), going by the paths `lsof` listed (SystemProbe.openFiles). `folder` must be a real path.
 * lsof writes most control characters in caret form, so `folder` is compared in that form too.
 */
export function isInUse(folder: string, openFiles: readonly string[]): boolean {
  const listed = lsofCaretForm(folder);
  const prefix = `${listed}/`;
  return openFiles.some((p) => p === listed || p.startsWith(prefix));
}

/** Replaces the home folder prefix with `~` for display. */
export function tildify(input: string, home: string): string {
  const resolvedHome = path.resolve(home);
  const resolved = path.resolve(input);
  if (resolved === resolvedHome) {
    return '~';
  }
  return isStrictlyInside(resolved, resolvedHome)
    ? `~/${path.relative(resolvedHome, resolved)}`
    : resolved;
}

/**
 * Replaces the home folder with ~ wherever it appears as a whole path: followed by "/", the end,
 * or a character that cannot continue a folder name in text (quote, space, colon...). With the
 * home /Users/al, /Users/alice stays as it is.
 */
export function scrubHome(text: string, home: string): string {
  if (home.length <= 1) {
    return text;
  }
  const escaped = home.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(`${escaped}(?=$|[/\\s"'\`:;,)\\]}]|\\.(?:\\s|$))`, 'g'), '~');
}
