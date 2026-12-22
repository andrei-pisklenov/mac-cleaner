import { realpath, realpathSync } from 'node:fs';
import { promisify } from 'node:util';

const realpathNative = promisify(realpath.native);

/**
 * Real path with every symbolic link resolved and every name in its on-disk case.
 *
 * Plain `fs.realpath` keeps the case the caller typed (`~/library/mail` stays lower case on a
 * case-insensitive APFS volume), which would let a path slip past the deny-list. The native
 * version asks macOS and returns `~/Library/Mail`.
 */
export async function realPath(input: string): Promise<string> {
  return realpathNative(input);
}

/** realPath, synchronously: for the app's start, which must decide some paths before Electron is ready. */
export function realPathSync(input: string): string {
  return realpathSync.native(input);
}

/** Like realPath, but returns null when the path does not exist or cannot be resolved. */
export async function realPathOrNull(input: string): Promise<string | null> {
  try {
    return await realPath(input);
  } catch {
    return null;
  }
}
