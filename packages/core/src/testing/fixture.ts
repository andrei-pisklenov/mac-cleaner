// Test helpers. Every fixture lives in a fresh temporary folder, never in the real home, and is
// deleted again after the tests of its file.
// eslint-disable-next-line no-restricted-imports -- deletes only the temporary folders makeTempDir created
import { chmod, lstat, mkdir, mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll } from 'vitest';

import { isStrictlyInside } from '../paths.ts';
import { realPath } from '../realpath.ts';

/** The folders makeTempDir created in this test file, deleted after its last test. */
const created = new Set<string>();

/**
 * Makes every folder below `folder` writable and readable again, so a test that took the
 * permissions away (to test an unreadable folder) does not keep its fixture from being deleted.
 * Links are never followed.
 */
async function restorePermissions(folder: string): Promise<void> {
  const stats = await lstat(folder).catch(() => null);
  if (stats?.isDirectory() !== true) {
    return;
  }
  await chmod(folder, 0o700).catch(() => undefined);
  for (const name of await readdir(folder).catch(() => [] as string[])) {
    await restorePermissions(path.join(folder, name));
  }
}

/** Deletes a folder makeTempDir created: only a direct child of the temporary folder. */
async function removeTempDir(folder: string): Promise<void> {
  if (path.dirname(folder) !== await realPath(tmpdir())) {
    throw new Error(`Not a temporary folder of the tests: ${folder}`);
  }
  try {
    await rm(folder, { recursive: true, force: true, maxRetries: 3 });
  } catch {
    await restorePermissions(folder);
    await rm(folder, { recursive: true, force: true, maxRetries: 3 });
  }
}

// Registered while the test file is collected (it imports this module), so it runs once per file.
afterAll(async () => {
  for (const folder of created) {
    await removeTempDir(folder);
  }
  created.clear();
});

/** A fresh, empty, fully resolved temporary folder (the system temp folder is behind a symlink). */
export async function makeTempDir(prefix = 'mac-cleaner-test-'): Promise<string> {
  const folder = await realPath(await mkdtemp(path.join(tmpdir(), prefix)));
  created.add(folder);
  return folder;
}

/**
 * Creates files and folders below `root`. Keys are relative paths; a string value is file
 * content, `null` creates an empty folder, a number creates a file of that many bytes. A key that
 * leads outside `root` (`../x`) throws: a test writes only inside its fixture.
 */
export async function writeTree(root: string, tree: Record<string, string | number | null>): Promise<void> {
  for (const [relative, content] of Object.entries(tree)) {
    const target = path.join(root, relative);
    if (!isStrictlyInside(target, root)) {
      throw new Error(`Outside the fixture: ${relative}`);
    }
    if (content === null) {
      await mkdir(target, { recursive: true });
    } else {
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, typeof content === 'number' ? Buffer.alloc(content, 1) : content);
    }
  }
}

/**
 * Gives an entry of a fixture a creation and a change time. macOS moves the birth time back when
 * a modification time older than it is set, so the older time goes first. Set times bottom-up
 * after every write: creating an entry changes its parent folder's modification time.
 */
export async function setTimes(target: string, createdAt: Date, modified: Date): Promise<void> {
  await utimes(target, createdAt, createdAt);
  await utimes(target, modified, modified);
}
