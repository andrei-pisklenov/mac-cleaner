import { mkdir, symlink } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { realPath, realPathOrNull, realPathSync } from './realpath.ts';
import { makeTempDir } from './testing/fixture.ts';

// The temporary folder is on the start-up disk, which ignores letter case (APFS default).
describe('realPath', () => {
  it('gives every name in its on-disk case, with links resolved, also synchronously', async () => {
    const base = await makeTempDir();
    await mkdir(path.join(base, 'MixedCase', 'Inner'), { recursive: true });
    await symlink(path.join(base, 'MixedCase'), path.join(base, 'link'));
    const expected = path.join(base, 'MixedCase', 'Inner');
    expect(await realPath(path.join(base, 'mixedcase', 'INNER'))).toBe(expected);
    expect(realPathSync(path.join(base, 'mixedcase', 'INNER'))).toBe(expected);
    expect(await realPath(path.join(base, 'link', 'inner'))).toBe(expected);
  });

  it('gives null for a path that does not exist', async () => {
    const base = await makeTempDir();
    expect(await realPathOrNull(path.join(base, 'missing'))).toBeNull();
  });
});
