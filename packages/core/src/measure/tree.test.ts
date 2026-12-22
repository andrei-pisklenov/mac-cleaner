import { chmod, link, symlink } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeTempDir, setTimes, writeTree } from '../testing/fixture.ts';
import { measureTree } from './tree.ts';
import type { FolderNode } from './tree.ts';

function child(node: FolderNode | undefined, name: string): FolderNode {
  const found = node?.children?.find((c) => c.name === name);
  if (found === undefined) {
    throw new Error(`No ${name} in ${node?.name ?? 'nothing'}`);
  }
  return found;
}

async function fakeHome(): Promise<string> {
  const home = await makeTempDir();
  await writeTree(home, {
    'Projects/app/src/index.js': 20_000,
    'Projects/app/node_modules/pkg/lib/deep/file.js': 300_000,
    'Projects/app/.git/objects/pack.bin': 500_000,
    'Pictures/Photos Library.photoslibrary/originals/a.heic': 400_000,
    'Library/Mail/V10/mail.emlx': 700_000,
    'Library/Caches/com.example/cache.bin': 200_000,
    'Library/Application Support/MacCleaner/Quarantine/1/x.bin': 100_000,
    'Dropbox/doc.txt': 50_000,
    '.ssh/id_ed25519': 1_000,
    'loose.bin': 10_000,
  });
  return home;
}

describe('measureTree', () => {
  it('sizes each folder level by level, largest first, and adds them up', async () => {
    const home = await fakeHome();
    const tree = await measureTree(home, { home });
    expect(tree.access).toBe('enter');
    const projects = child(tree, 'Projects');
    const app = child(projects, 'app');
    expect(app.bytes).toBeGreaterThanOrEqual(820_000);
    expect(projects.bytes).toBe(app.bytes + projects.ownBytes);
    expect(tree.ownFiles).toBe(1);
    expect(tree.ownBytes).toBeGreaterThanOrEqual(10_000);
    const sizes = (tree.children ?? []).map((c) => c.bytes);
    expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
  });

  it('gives each entered folder its own creation time; protected folders get none', async () => {
    const home = await fakeHome();
    const created = new Date('2024-03-02T10:00:00Z');
    await setTimes(path.join(home, 'Projects/app/src'), created, created);
    await setTimes(path.join(home, 'Projects/app'), created, new Date('2025-01-01T00:00:00Z'));
    const tree = await measureTree(home, { home });
    const app = child(child(tree, 'Projects'), 'app');
    expect(app.createdMs).toBe(created.getTime());
    expect(child(app, 'src').createdMs).toBe(created.getTime());
    expect(tree.createdMs).toBeGreaterThan(0);
    expect(child(child(tree, 'Library'), 'Mail').createdMs).toBe(0);
  });

  it('lists only down to the given depth; deeper folders count in their ancestor', async () => {
    const home = await fakeHome();
    const tree = await measureTree(home, { home, depth: 2 });
    const app = child(child(tree, 'Projects'), 'app');
    expect(app.children).toBeNull();
    expect(app.bytes).toBeGreaterThanOrEqual(820_000);
    expect(app.files).toBe(3);
  });

  it('sizes a Photos library and a .git folder without listing them', async () => {
    const home = await fakeHome();
    const tree = await measureTree(home, { home, depth: 4 });
    const library = child(child(tree, 'Pictures'), 'Photos Library.photoslibrary');
    expect(library.access).toBe('size-only');
    expect(library.children).toBeNull();
    expect(library.bytes).toBeGreaterThanOrEqual(400_000);
    const git = child(child(child(tree, 'Projects'), 'app'), '.git');
    expect(git.access).toBe('size-only');
    expect(git.bytes).toBeGreaterThanOrEqual(500_000);
  });

  it('measures everything inside a .git folder deeper than the listed levels', async () => {
    const home = await makeTempDir();
    await writeTree(home, { 'x/repo/.git/objects/pack.bin': 300_000, 'x/repo/.git/.ssh/odd': 1000 });
    const tree = await measureTree(home, { home, depth: 1 });
    expect(child(tree, 'x').bytes).toBeGreaterThanOrEqual(301_000);
    expect(child(tree, 'x').closedInside).toBe(0);
  });

  it('never enters protected trees or synced folders', async () => {
    const home = await fakeHome();
    const tree = await measureTree(home, { home, depth: 4 });
    const mail = child(child(tree, 'Library'), 'Mail');
    expect(mail).toMatchObject({ access: 'closed', bytes: 0, files: 0, children: null });
    expect(child(tree, '.ssh')).toMatchObject({ access: 'closed', bytes: 0 });
    expect(child(tree, 'Dropbox')).toMatchObject({ access: 'synced', bytes: 0 });
    const own = child(child(child(tree, 'Library'), 'Application Support'), 'MacCleaner');
    expect(own).toMatchObject({ access: 'closed', bytes: 0 });
    expect(tree.closedInside).toBe(4);
    expect(tree.bytes).toBeLessThan(1_900_000);
  });

  it('does not count a protected folder deeper than the listed levels', async () => {
    const home = await fakeHome();
    const tree = await measureTree(home, { home, depth: 1 });
    const library = child(tree, 'Library');
    expect(library.children).toBeNull();
    expect(library.closedInside).toBe(2);
    expect(library.bytes).toBeLessThan(700_000);
  });

  it('does not follow symbolic links and counts hard links once', async () => {
    const home = await makeTempDir();
    const outside = await makeTempDir();
    await writeTree(outside, { 'big.bin': 3_000_000 });
    await writeTree(home, { 'a/one.bin': 1_000_000, 'b/.keep': '' });
    await symlink(outside, path.join(home, 'a/link'));
    await link(path.join(home, 'a/one.bin'), path.join(home, 'b/same.bin'));
    const tree = await measureTree(home, { home });
    expect(tree.bytes).toBeLessThan(2_000_000);
    expect(tree.bytes).toBeGreaterThanOrEqual(1_000_000);
  });

  it('measures a subfolder as its own root', async () => {
    const home = await fakeHome();
    const tree = await measureTree(path.join(home, 'Projects'), { home });
    expect(tree.name).toBe('Projects');
    expect(child(child(tree, 'app'), 'node_modules').children).not.toBeNull();
  });

  it('refuses protected roots, links and folders outside the home folder', async () => {
    const home = await fakeHome();
    await expect(measureTree(path.join(home, 'Library/Mail'), { home })).rejects.toThrow(/protected/);
    await expect(measureTree(path.join(home, 'Pictures/Photos Library.photoslibrary'), { home })).rejects.toThrow(/protected/);
    await expect(measureTree(await makeTempDir(), { home })).rejects.toThrow(/home folder/);
    await symlink(path.join(home, 'Projects'), path.join(home, 'link'));
    await expect(measureTree(path.join(home, 'link'), { home })).rejects.toThrow(/Not a folder/);
  });

  it('counts unreadable folders and goes on', async () => {
    const home = await fakeHome();
    const locked = path.join(home, 'Projects/app/src');
    await chmod(locked, 0o000);
    try {
      const tree = await measureTree(home, { home });
      expect(child(child(child(tree, 'Projects'), 'app'), 'src').unreadable).toBe(1);
      expect(tree.unreadable).toBe(1);
    } finally {
      await chmod(locked, 0o755);
    }
  });

  it('stops when cancelled', async () => {
    const home = await fakeHome();
    const controller = new AbortController();
    controller.abort();
    await expect(measureTree(home, { home, signal: controller.signal })).rejects.toThrow();
  });
});
