import { mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { makeTempDir } from '@mac-cleaner/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { fixtureTrash } from './trash.ts';

// trash.ts imports Electron's shell for Finder's Trash, which these tests never use.
vi.mock('electron', () => ({ shell: {} }));

describe('fixtureTrash (the fake home\'s own Trash)', () => {
  it('keeps two items with the same name, moved at once, apart', async () => {
    const home = await makeTempDir('mac-cleaner-trash-');
    const first = path.join(home, 'workspace/app/node_modules');
    const second = path.join(home, 'workspace/app/packages/lib/node_modules');
    for (const folder of [first, second]) {
      await mkdir(folder, { recursive: true });
      await writeFile(path.join(folder, 'index.js'), 'x');
    }
    const trash = fixtureTrash(home);
    await Promise.all([trash(first), trash(second)]);
    const names = await readdir(path.join(home, '.Trash'));
    expect(names).toHaveLength(2);
    expect(names.every((name) => name.startsWith('node_modules-'))).toBe(true);
  });

  it('takes nothing from outside the fake home', async () => {
    const home = await makeTempDir('mac-cleaner-trash-');
    await expect(fixtureTrash(home)('/tmp/elsewhere')).rejects.toThrow('only items from the fixture home');
  });
});
