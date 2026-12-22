import { lstat, readdir, utimes } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { scan } from '../../scanner.ts';
import { fakeSystem } from '../../testing/fake-system.ts';
import { makeTempDir, writeTree } from '../../testing/fixture.ts';
import { projectWalkCounts } from '../shared/projects/walk.ts';
import type { ScanContext } from '../types.ts';
import { nvmOldVersions } from './nvm-old-versions.ts';

const DAY = 86_400_000;

async function age(root: string, days: number): Promise<void> {
  const when = new Date(Date.now() - days * DAY);
  const walk = async (p: string): Promise<void> => {
    const stats = await lstat(p);
    if (stats.isDirectory()) {
      for (const name of await readdir(p)) {
        await walk(path.join(p, name));
      }
    }
    await utimes(p, when, when);
  };
  await walk(root);
}

async function nvmHome(extra: Partial<ScanContext> = {}): Promise<ScanContext> {
  const home = await makeTempDir('mac-cleaner-home-');
  await writeTree(home, {
    '.nvm/nvm.sh': '#',
    '.nvm/alias/default': '24',
    '.nvm/alias/lts/iron': 'v20.19.1',
    '.nvm/alias/lts/*': 'lts/jod\n',
    '.nvm/alias/lts/jod': 'v22.15.0\n',
    '.nvm/versions/node/v16.20.2/bin/node': 'x',
    '.nvm/versions/node/v18.20.8/bin/node': 'x',
    '.nvm/versions/node/v20.19.1/bin/node': 'x',
    '.nvm/versions/node/v22.15.0/bin/node': 'x',
    '.nvm/versions/node/v22.23.2/bin/node': 'x',
    '.nvm/versions/node/v24.22.2/bin/node': 'x',
  });
  return { home, env: {}, uid: process.getuid?.() ?? 0, system: fakeSystem({}), now: new Date(), ...extra };
}

const titles = (findings: { title: string }[]): string[] => findings.map((f) => f.title).sort();

describe('nvm versions named in .nvmrc', () => {
  it('keeps a version an active project asks for, and warns about one only inactive projects ask for', async () => {
    const ctx = await nvmHome();
    await writeTree(ctx.home, {
      'work/active/.nvmrc': '22\n',
      'work/active/src/a.js': 'x',
      'work/lts/.nvmrc': 'lts/iron',
      'work/lts/src/a.js': 'x',
      'old/one/.nvmrc': 'v16.20.2',
      'old/one/src/a.js': 'x',
      'old/two/.nvmrc': '16\n',
      'old/three/.nvmrc': 'lts/unknown\n',
    });
    await age(path.join(ctx.home, 'old'), 400);
    const report = await scan([nvmOldVersions], ctx);
    // 22 resolves to v22.23.2, so v22.15.0 is not asked for; lts/iron is v20.19.1.
    expect(titles(report.findings)).toEqual(['Node v16.20.2 (nvm)', 'Node v18.20.8 (nvm)', 'Node v22.15.0 (nvm)']);
    const facts = report.findings[0]!.facts.join(' ');
    expect(facts).toMatch(/v22\.23\.2 \(named in ~\/work\/active\/\.nvmrc\)/);
    expect(facts).toMatch(/v20\.19\.1 \(named in ~\/work\/lts\/\.nvmrc\)/);
    const v16 = report.findings.find((f) => f.title === 'Node v16.20.2 (nvm)')!;
    expect(v16.warnings.join(' ')).toMatch(/\.nvmrc of inactive projects asks for it \(~\/old\/one, ~\/old\/two\)/);
    expect(report.findings.find((f) => f.title === 'Node v18.20.8 (nvm)')!.warnings.join(' ')).not.toMatch(/asks for it/);
  });

  it('follows the project threshold, keeps the home folder\'s .nvmrc, and ignores tool folders', async () => {
    const ctx = await nvmHome({ staleProjectDays: 30 });
    await writeTree(ctx.home, {
      '.nvmrc': '18',
      'work/recent/.nvmrc': '16',
      '.cursor/extensions/x/.nvmrc': '22.15',
    });
    await age(path.join(ctx.home, 'work'), 60);
    const report = await scan([nvmOldVersions], ctx);
    // The .nvmrc in ~/.cursor asks for v22.15.0, but tool folders are never searched.
    expect(titles(report.findings)).toEqual(['Node v16.20.2 (nvm)', 'Node v20.19.1 (nvm)', 'Node v22.15.0 (nvm)', 'Node v22.23.2 (nvm)']);
    expect(report.findings[0]!.facts.join(' ')).toMatch(/v18\.20\.8 \(named in ~\/\.nvmrc\)/);

    const longer = { ...ctx, staleProjectDays: 90 };
    const kept = await scan([nvmOldVersions], longer);
    expect(titles(kept.findings)).toEqual(['Node v20.19.1 (nvm)', 'Node v22.15.0 (nvm)', 'Node v22.23.2 (nvm)']);
  });

  it('follows lts/* to the newest LTS line, and uses the project threshold in a git worktree too', async () => {
    const ctx = await nvmHome();
    await writeTree(ctx.home, {
      'work/lts/.nvmrc': 'lts/*\n',
      'work/tree/.git': 'gitdir: ../main/.git/worktrees/tree\n',
      'work/tree/.nvmrc': '16',
      'work/main/.git/worktrees/tree/commondir': '../..\n',
      'work/main/.git/worktrees/tree/HEAD': 'ref\n',
    });
    await age(path.join(ctx.home, 'work/tree'), 30);
    await age(path.join(ctx.home, 'work/main'), 30);
    const report = await scan([nvmOldVersions], ctx);
    // lts/* → lts/jod → v22.15.0; the worktree is 30 days old, within the 180-day project threshold.
    expect(titles(report.findings)).toEqual(['Node v18.20.8 (nvm)', 'Node v20.19.1 (nvm)', 'Node v22.23.2 (nvm)']);
    const facts = report.findings[0]!.facts.join(' ');
    expect(facts).toMatch(/v22\.15\.0 \(named in ~\/work\/lts\/\.nvmrc\)/);
    expect(facts).toMatch(/v16\.20\.2 \(named in ~\/work\/tree\/\.nvmrc\)/);
  });

  it('keeps a version when the git data of the project asking for it cannot be read', async () => {
    const ctx = await nvmHome();
    await writeTree(ctx.home, {
      // A worktree whose .git file names no git folder: when git last changed it is unknown.
      'old/tree/.git': 'not a gitdir line\n',
      'old/tree/.nvmrc': '16',
      'old/tree/src/a.js': 'x',
    });
    await age(path.join(ctx.home, 'old'), 400);
    const report = await scan([nvmOldVersions], ctx);
    expect(titles(report.findings)).not.toContain('Node v16.20.2 (nvm)');
    expect(report.findings[0]!.facts.join(' '))
      .toMatch(/v16\.20\.2 \(named in ~\/old\/tree\/\.nvmrc; its git data could not be read\)/);
  });

  it('does not guess when the project search stopped early', async () => {
    const ctx = await nvmHome();
    await writeTree(ctx.home, { 'work/a/.nvmrc': '16' });
    const controller = new AbortController();
    controller.abort();
    const outcome = await nvmOldVersions.find({ ...ctx, signal: controller.signal });
    expect(outcome).toEqual({ status: 'not-checked', reason: 'The search for projects and their .nvmrc files stopped early' });
  });

  it('sees a new or edited .nvmrc at the removal re-check, also when the walk is reused', async () => {
    // The scan starts a little in the future, so the folders made here count as settled and are reused.
    const scanCtx = await nvmHome({ now: new Date(Date.now() + 10_000) });
    await writeTree(scanCtx.home, { 'work/one/src/a.js': 'x', 'work/two/.nvmrc': '20', 'work/two/src/a.js': 'x' });
    const offered = async (ctx: ScanContext): Promise<string[]> => {
      const outcome = await nvmOldVersions.find(ctx);
      return outcome.status === 'found' ? outcome.candidates.map((c) => c.title ?? '').sort() : [];
    };
    expect(await offered(scanCtx)).toContain('Node v16.20.2 (nvm)');
    expect(await offered(scanCtx)).toContain('Node v18.20.8 (nvm)');
    // After the scan: an active project asks for 16 in a folder that was there, and one edits its .nvmrc to 18.
    await writeTree(scanCtx.home, { 'work/one/.nvmrc': '16', 'work/two/.nvmrc': '18' });
    const recheck = { ...scanCtx, now: new Date(Date.now() + 10_000) };
    const after = await offered(recheck);
    expect(projectWalkCounts().reused).toBeGreaterThan(0);
    expect(after).not.toContain('Node v16.20.2 (nvm)');
    expect(after).not.toContain('Node v18.20.8 (nvm)');
    expect(after).toContain('Node v20.19.1 (nvm)');
  });

  it('answers once per context, however many of its versions are re-checked', async () => {
    const ctx = await nvmHome();
    expect(nvmOldVersions.find(ctx)).toBe(nvmOldVersions.find(ctx));
  });
});
