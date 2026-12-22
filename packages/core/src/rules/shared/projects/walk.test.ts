// Tests may not delete or rename files (the repo's lint), so removals and renames are not exercised
// here; they change the folder's ctime as additions do (see the ctime test at the end).
import { chmod, lstat, mkdir, symlink, utimes } from 'node:fs/promises';
import path from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { testContext } from '../../test-context.ts';
import { makeTempDir, writeTree } from '../../../testing/fixture.ts';
import type { ScanContext } from '../../types.ts';
import { discoverProjects, forgetProjectWalk, projectWalkCounts } from './walk.ts';

/**
 * A context whose scan starts a little in the future, so folders made by the test are not "just
 * changed" (those are always listed again; see RACY_NS in walk.ts).
 */
async function projectHome(): Promise<ScanContext> {
  const home = await makeTempDir('mac-cleaner-home-');
  await writeTree(home, {
    'work/a/package.json': '{}',
    'work/a/src/index.js': 'x',
    'work/b/package.json': '{}',
    'work/b/node_modules/x/index.js': 'x',
    'work/b/.nvmrc': '20',
    'work/c/pyproject.toml': '',
    'work/c/uv.lock': '',
    'work/c/.venv/pyvenv.cfg': '',
    'work/c/deep/er/still/file.txt': 'x',
    'code/d/Cargo.toml': '',
    'code/d/target/CACHEDIR.TAG': '',
  });
  return testContext({}, { home, now: new Date(Date.now() + 10_000) });
}

/** A fresh walk of the same home, with nothing reused. */
async function freshWalk(ctx: ScanContext): Promise<Awaited<ReturnType<typeof discoverProjects>>> {
  forgetProjectWalk();
  return discoverProjects(ctx);
}

beforeEach(() => {
  forgetProjectWalk();
});

describe('walking the same home again', () => {
  it('reuses every unchanged folder and finds the same', async () => {
    const ctx = await projectHome();
    const first = await discoverProjects(ctx);
    expect(projectWalkCounts().reused).toBe(0);
    const listed = projectWalkCounts().listed;
    const second = await discoverProjects({ ...ctx });
    expect(second).toEqual(first);
    expect(projectWalkCounts()).toEqual({ listed: 0, reused: listed });
    expect(first.nvmrcFiles).toEqual([path.join(ctx.home, 'work/b/.nvmrc')]);
    expect(first.found.map((f) => f.project)).toEqual([path.join(ctx.home, 'work/b')]);
  });

  it('finds every change a fresh walk finds, listing only the changed folders', async () => {
    const ctx = await projectHome();
    await discoverProjects(ctx);
    const elsewhere = await makeTempDir();
    await writeTree(ctx.home, {
      // A new .nvmrc in a folder that was there, and one in a new nested folder.
      'work/a/.nvmrc': '18',
      'work/new/deep/project/.nvmrc': '16',
      'work/new/deep/project/package.json': '{}',
      'work/new/deep/project/node_modules/y/index.js': 'x',
      // node_modules installed in a project that had none.
      'work/a/node_modules/z/index.js': 'x',
    });
    // A new folder whose times are set back to before the scan, as an archive tool or rsync would.
    await writeTree(ctx.home, { 'work/c/deep/er/.nvmrc': '22' });
    const long = new Date('2020-01-01');
    await utimes(path.join(ctx.home, 'work/c/deep/er'), long, long);
    await utimes(path.join(ctx.home, 'work/c/deep'), long, long);
    // A symbolic link named node_modules, which keeps its target from being offered.
    await mkdir(path.join(ctx.home, 'work/new'), { recursive: true });
    await symlink(elsewhere, path.join(ctx.home, 'work/new/node_modules'));

    const again = await discoverProjects({ ...ctx });
    const counts = projectWalkCounts();
    expect(again).toEqual(await freshWalk(ctx));
    expect(counts.reused).toBeGreaterThan(0);
    expect(counts.listed).toBeGreaterThan(0);
    expect(again.nvmrcFiles).toEqual([
      path.join(ctx.home, 'work/a/.nvmrc'),
      path.join(ctx.home, 'work/b/.nvmrc'),
      path.join(ctx.home, 'work/c/deep/er/.nvmrc'),
      path.join(ctx.home, 'work/new/deep/project/.nvmrc'),
    ]);
    expect(again.found.map((f) => path.relative(ctx.home, f.project))).toEqual(['work/a', 'work/b', 'work/new/deep/project']);
    expect(again.linkTargets).toEqual([elsewhere]);
  });

  it('lists again what changed shortly before the scan started', async () => {
    const ctx = await projectHome();
    const now = { ...ctx, now: new Date() };
    await discoverProjects(now);
    await discoverProjects({ ...now });
    expect(projectWalkCounts().reused).toBe(0);
  });

  it('keeps nothing from a cancelled walk', async () => {
    const ctx = await projectHome();
    const controller = new AbortController();
    controller.abort();
    expect((await discoverProjects({ ...ctx, signal: controller.signal })).truncated).toBe(true);
    await discoverProjects(ctx);
    expect(projectWalkCounts().reused).toBe(0);
  });

  it('never reuses the walk of another home', async () => {
    const one = await projectHome();
    const two = await projectHome();
    await discoverProjects(one);
    await discoverProjects(two);
    expect(projectWalkCounts().reused).toBe(0);
  });

  it('relies on what the file system guarantees: a folder’s ctime changes with its entries and cannot be set back', async () => {
    const folder = await makeTempDir();
    const before = (await lstat(folder, { bigint: true })).ctimeNs;
    await new Promise((resolve) => setTimeout(resolve, 5));
    await mkdir(path.join(folder, 'new'));
    const after = await lstat(folder, { bigint: true });
    expect(after.ctimeNs).not.toBe(before);
    // Setting the times back changes mtime only; ctime moves on again.
    await utimes(folder, new Date('2020-01-01'), new Date('2020-01-01'));
    expect((await lstat(folder, { bigint: true })).ctimeNs).not.toBe(before);
    expect((await lstat(folder, { bigint: true })).ctimeNs).not.toBe(after.ctimeNs);
  });
});

describe('folders the walk cannot enter', () => {
  it('names a folder it cannot list or look into, and lists it again next time', async () => {
    const ctx = await projectHome();
    await writeTree(ctx.home, { 'work/locked/proj/.nvmrc': '18', 'work/closed/proj/.nvmrc': '16' });
    const locked = path.join(ctx.home, 'work/locked');
    const closed = path.join(ctx.home, 'work/closed');
    await chmod(locked, 0o000); // cannot be listed
    await chmod(closed, 0o644); // can be listed, but nothing in it can be looked at
    try {
      const walk = await freshWalk(ctx);
      expect(walk.truncated).toBe(false);
      expect(walk.unreadable).toEqual([path.join(closed, 'proj'), locked]);
      expect(walk.nvmrcFiles).toEqual([path.join(ctx.home, 'work/b/.nvmrc')]);
      // Never reused: the next walk lists the folder again and still reports it.
      expect((await discoverProjects({ ...ctx })).unreadable).toContain(locked);
    } finally {
      await chmod(locked, 0o755);
      await chmod(closed, 0o755);
    }
    expect((await discoverProjects({ ...ctx })).unreadable).toEqual([]);
  });
});
