import { link, open, symlink } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeTempDir, setTimes, writeTree } from '../testing/fixture.ts';
import { measure } from './measure.ts';

describe('measure', () => {
  it('counts files, folders and allocated bytes', async () => {
    const root = await makeTempDir();
    await writeTree(root, { 'a/one.bin': 100_000, 'a/b/two.bin': 50_000, 'empty': null });
    const result = await measure(root);
    expect(result.files).toBe(2);
    expect(result.folders).toBe(4);
    // Allocated size is at least the content, rounded up to whole blocks.
    expect(result.bytes).toBeGreaterThanOrEqual(150_000);
    expect(result.unreadable).toBe(0);
    expect(result.newestChangeMs).toBeGreaterThan(0);
  });

  it('gives the creation time of the root and the newest change inside', async () => {
    const root = await makeTempDir();
    await writeTree(root, { 'a/one.bin': 1_000 });
    const created = new Date('2024-03-02T10:00:00Z');
    const changed = new Date('2026-07-01T08:00:00Z');
    await setTimes(path.join(root, 'a/one.bin'), created, changed);
    await setTimes(path.join(root, 'a'), created, created);
    await setTimes(root, created, created);
    const result = await measure(root);
    expect(result.createdMs).toBe(created.getTime());
    expect(result.newestChangeMs).toBe(changed.getTime());
  });

  it('counts a hard-linked file once', async () => {
    const root = await makeTempDir();
    await writeTree(root, { 'one.bin': 1_000_000 });
    const single = await measure(root);
    await link(path.join(root, 'one.bin'), path.join(root, 'two.bin'));
    const linked = await measure(root);
    expect(linked.files).toBe(2);
    expect(linked.bytes).toBe(single.bytes);
    expect(linked.sharedBytes).toBe(0);
  });

  it('reports bytes hard-linked from outside, which removing the folder would not free', async () => {
    const root = await makeTempDir();
    const store = await makeTempDir();
    await writeTree(store, { 'pkg.bin': 2_000_000 });
    await writeTree(root, { 'own.bin': 1_000 });
    await link(path.join(store, 'pkg.bin'), path.join(root, 'pkg.bin'));
    const result = await measure(root);
    expect(result.sharedBytes).toBeGreaterThanOrEqual(2_000_000);
    expect(result.bytes).toBeGreaterThan(result.sharedBytes);
  });

  it('does not follow symbolic links', async () => {
    const outside = await makeTempDir();
    await writeTree(outside, { 'big.bin': 5_000_000 });
    const root = await makeTempDir();
    await writeTree(root, { 'small.bin': 10 });
    await symlink(outside, path.join(root, 'link-to-outside'));
    const result = await measure(root);
    expect(result.symlinks).toBe(1);
    expect(result.bytes).toBeLessThan(1_000_000);
  });

  it('refuses to start at a symbolic link', async () => {
    const outside = await makeTempDir();
    const root = await makeTempDir();
    await symlink(outside, path.join(root, 'link'));
    await expect(measure(path.join(root, 'link'))).rejects.toThrow(/symbolic link/);
  });

  it('measures allocated, not logical, size of sparse files', async () => {
    const root = await makeTempDir();
    const handle = await open(path.join(root, 'sparse.bin'), 'w');
    // eslint-disable-next-line no-restricted-syntax -- grows a fixture file in a temporary folder
    await handle.truncate(50_000_000);
    await handle.close();
    const result = await measure(root);
    expect(result.bytes).toBeLessThan(1_000_000);
    expect(result.notOnDisk).toBe(1);
  });

  it('can be cancelled', async () => {
    const root = await makeTempDir();
    await writeTree(root, { 'a.bin': 10 });
    const controller = new AbortController();
    controller.abort();
    await expect(measure(root, { signal: controller.signal })).rejects.toThrow();
  });

  it('can be cancelled while it walks', async () => {
    const root = await makeTempDir();
    const tree: Record<string, number> = {};
    for (let i = 0; i < 400; i += 1) {
      tree[`d${String(i % 20)}/f${String(i)}.bin`] = 10;
    }
    await writeTree(root, tree);
    const controller = new AbortController();
    const walking = measure(root, { signal: controller.signal, concurrency: 1 });
    await new Promise((resolve) => setImmediate(resolve));
    controller.abort();
    await expect(walking).rejects.toThrow();
  });

  it('throws when the root does not exist', async () => {
    const root = await makeTempDir();
    await expect(measure(path.join(root, 'missing'))).rejects.toThrow();
  });
});
