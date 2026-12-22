import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeTempDir, writeTree } from './fixture.ts';

describe('writeTree', () => {
  it('writes inside its root and refuses a key that leads outside it', async () => {
    const root = await makeTempDir();
    await writeTree(root, { 'a/b.txt': 'b' });
    expect(await readFile(path.join(root, 'a/b.txt'), 'utf8')).toBe('b');
    await expect(writeTree(root, { '../outside.txt': 'x' })).rejects.toThrow(/Outside the fixture/);
    await expect(writeTree(root, { 'a/../..': null })).rejects.toThrow(/Outside the fixture/);
  });
});
