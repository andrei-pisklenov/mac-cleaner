import { chmod, link, lstat, readdir, readFile, symlink, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { removeFindings } from '../../removal/guard.ts';
import { actionLogFile, quarantineRoot, readManifest } from '../../removal/journal.ts';
import { restoreItems } from '../../removal/restore.ts';
import { scan } from '../../scanner.ts';
import { fakeSystem } from '../../testing/fake-system.ts';
import { makeTempDir, writeTree } from '../../testing/fixture.ts';
import { newestOwnChange } from '../shared/projects/activity.ts';
import { tracksModules } from '../shared/projects/git.ts';
import { npmrcRegistries, yarnrcRegistries } from '../shared/projects/project-risks.ts';
import type { ScanContext } from '../types.ts';
import { staleNodeModules } from './stale-node-modules.ts';
import { testContext } from '../test-context.ts';

const DAY = 86_400_000;

/** Sets every file and folder below `root` (and `root`) to `days` days ago. */
async function age(root: string, days: number): Promise<void> {
  const when = new Date(Date.now() - days * DAY);
  const walk = async (p: string): Promise<void> => {
    const stats = await lstat(p);
    if (stats.isSymbolicLink()) {
      return;
    }
    if (stats.isDirectory()) {
      for (const name of await readdir(p)) {
        await walk(path.join(p, name));
      }
    }
    await utimes(p, when, when);
  };
  await walk(root);
}

/** A git index (version 2) whose path table holds the given paths. */
function gitIndex(...paths: string[]): string {
  const header = Buffer.alloc(12);
  header.write('DIRC', 0, 'latin1');
  header.writeUInt32BE(2, 4);
  header.writeUInt32BE(paths.length, 8);
  return Buffer.concat([header, ...paths.map((p) => Buffer.concat([Buffer.alloc(62), Buffer.from(`${p}\0`)]))]).toString('latin1');
}

/** A small Yarn project: package.json, lockfile, sources and an installed node_modules. */
type Tree = Record<string, string | number | null>;

function project(dir: string, extra: Tree = {}): Tree {
  return {
    [`${dir}/package.json`]: JSON.stringify({ name: path.basename(dir), dependencies: { leftpad: '^1.0.0' } }),
    [`${dir}/yarn.lock`]: '# lock\n',
    [`${dir}/src/index.js`]: 'console.log(1)\n',
    [`${dir}/node_modules/leftpad/package.json`]: '{"name":"leftpad"}',
    [`${dir}/node_modules/leftpad/index.js`]: 4000,
    [`${dir}/node_modules/.yarn-state.yml`]: '# state\n',
    ...extra,
  };
}

async function oldProject(ctx: ScanContext, dir: string, extra: Tree = {}, days = 400): Promise<void> {
  await writeTree(ctx.home, project(dir, extra));
  await age(path.join(ctx.home, dir.split('/')[0]!), days);
}

describe('node_modules of inactive projects', () => {
  it('offers node_modules of a project untouched for longer than the threshold', async () => {
    const ctx = await testContext();
    await oldProject(ctx, 'workspace/old-app');
    const report = await scan([staleNodeModules], ctx);
    expect(report.errors).toEqual([]);
    expect(report.findings.map((f) => [f.displayPath, f.title, f.list])).toEqual([
      ['~/workspace/old-app/node_modules', 'node_modules of old-app', 'review'],
    ]);
    const finding = report.findings[0]!;
    expect(finding.blockedBy).toEqual([]);
    expect(finding.facts.join(' ')).toMatch(/Nothing changed for (399|400) days .*inactive after 180 days/);
    expect(finding.facts).toContain('Lockfile: yarn.lock');
    expect(finding.warnings[0]).toMatch(/guess from change dates/);
  });

  it('names the folders the project search could not read on every item it offers', async () => {
    const ctx = await testContext();
    await oldProject(ctx, 'workspace/old-app');
    await writeTree(ctx.home, { 'locked/app/package.json': '{}' });
    await chmod(path.join(ctx.home, 'locked'), 0o000);
    try {
      const report = await scan([staleNodeModules], ctx);
      expect(report.notChecked).toEqual([]);
      expect(report.findings.map((f) => f.displayPath)).toEqual(['~/workspace/old-app/node_modules']);
      expect(report.findings[0]!.warnings).toContain('Some folders could not be read (~/locked); a project in them may still need this');
    } finally {
      await chmod(path.join(ctx.home, 'locked'), 0o755);
    }
  });

  it('leaves projects alone that changed recently, by file, install or git', async () => {
    for (const touch of ['workspace/app/src/index.js', 'workspace/app/node_modules/.yarn-state.yml', 'workspace/app/.git/index']) {
      const ctx = await testContext();
      await oldProject(ctx, 'workspace/app', { 'workspace/app/.git/index': gitIndex('src/index.js'), 'workspace/app/.git/logs/HEAD': 'x' });
      const now = new Date();
      await utimes(path.join(ctx.home, touch), now, now);
      const report = await scan([staleNodeModules], ctx);
      expect(report.findings, touch).toEqual([]);
      expect(report.nothingFound[0]!.message)
        .toMatch(/No project untouched for 180 days, or git worktree for 14 days \(1 in use\)/);
    }
  });

  it('follows the threshold from Settings', async () => {
    const ctx = await testContext({}, { staleProjectDays: 30 });
    await oldProject(ctx, 'workspace/app', {}, 60);
    expect((await scan([staleNodeModules], ctx)).findings).toHaveLength(1);
    const strict = { ...ctx, staleProjectDays: 90 };
    expect((await scan([staleNodeModules], strict)).findings).toEqual([]);
    // Out-of-range values fall back to the default of 180 days.
    expect((await scan([staleNodeModules], { ...ctx, staleProjectDays: 5 })).findings).toEqual([]);
  });

  it('needs a lockfile and a package.json next to node_modules', async () => {
    const ctx2 = await testContext();
    await writeTree(ctx2.home, {
      'workspace/no-lock/package.json': '{"name":"no-lock"}',
      'workspace/no-lock/node_modules/x/index.js': 100,
      'workspace/stray/node_modules/x/index.js': 100,
    });
    await age(path.join(ctx2.home, 'workspace'), 400);
    const report = await scan([staleNodeModules], ctx2);
    expect(report.findings).toEqual([]);
    expect(report.nothingFound[0]!.message).toMatch(/1 without a lockfile left alone/);
  });

  it('offers nested workspace node_modules, judging activity at the lockfile root', async () => {
    const ctx = await testContext();
    await oldProject(ctx, 'workspace/mono', {
      'workspace/mono/package.json': JSON.stringify({ name: 'mono', workspaces: ['packages/*'] }),
      'workspace/mono/packages/a/package.json': '{"name":"a"}',
      'workspace/mono/packages/a/node_modules/b/index.js': 100,
    });
    const report = await scan([staleNodeModules], ctx);
    expect(report.findings.map((f) => f.title)).toEqual(['node_modules of mono', 'node_modules of mono/packages/a']);
    expect(report.findings[1]!.facts).toContain(`Lockfile: yarn.lock in ~/workspace/mono`);
    // One row in the app: both folders install from the same lockfile.
    expect(report.findings.map((f) => f.group)).toEqual([
      { id: 'project-artifacts/node-modules#workspace/mono', title: 'node_modules of mono', displayPath: '~/workspace/mono' },
      { id: 'project-artifacts/node-modules#workspace/mono', title: 'node_modules of mono', displayPath: '~/workspace/mono' },
    ]);

    const now = new Date();
    await utimes(path.join(ctx.home, 'workspace/mono/src/index.js'), now, now);
    expect((await scan([staleNodeModules], { ...ctx })).findings).toEqual([]);
  });

  it('never offers node_modules when its project\'s .git file does not say where git keeps its data', async () => {
    for (const dotGit of ['not a gitdir line\n', null]) {
      const ctx = await testContext();
      await oldProject(ctx, 'workspace/repo', dotGit === null ? {} : { 'workspace/repo/.git': dotGit });
      if (dotGit === null) {
        // A .git file that cannot be read.
        await writeFile(path.join(ctx.home, 'workspace/repo/.git'), 'gitdir: /somewhere\n');
        await chmod(path.join(ctx.home, 'workspace/repo/.git'), 0o000);
      }
      try {
        expect((await scan([staleNodeModules], ctx)).findings, String(dotGit)).toEqual([]);
      } finally {
        await chmod(path.join(ctx.home, 'workspace/repo/.git'), 0o600);
      }
    }
  });

  it('judges a git worktree by its own git folder', async () => {
    const ctx = await testContext();
    await oldProject(ctx, 'workspace/repo', {
      'workspace/repo/.git/worktrees/wt/index': gitIndex('src/index.js'),
      'workspace/repo/.git/index': gitIndex('src/index.js'),
      'workspace/repo/.git/worktrees/wt/logs/HEAD': 'x',
      'workspace/repo/.git/worktrees/wt/commondir': '../..\n',
    });
    await writeTree(ctx.home, project('workspace/repo/.claude/worktrees/wt', {
      'workspace/repo/.claude/worktrees/wt/.git': 'gitdir: ../../../.git/worktrees/wt\n',
    }));
    await age(path.join(ctx.home, 'workspace'), 400);
    let report = await scan([staleNodeModules], ctx);
    expect(report.findings.map((f) => f.displayPath)).toEqual([
      '~/workspace/repo/.claude/worktrees/wt/node_modules',
      '~/workspace/repo/node_modules',
    ]);
    expect(report.findings[0]!.facts).toContain('In a git worktree');
    // A commit in the worktree updates its reflog in the main repository's .git/worktrees/wt.
    const now = new Date();
    await utimes(path.join(ctx.home, 'workspace/repo/.git/worktrees/wt/logs/HEAD'), now, now);
    report = await scan([staleNodeModules], { ...ctx });
    expect(report.findings.map((f) => f.displayPath)).toEqual(['~/workspace/repo/node_modules']);
  });

  it('gives git worktrees their own, shorter threshold (Settings), but not submodules', async () => {
    const ctx = await testContext();
    await writeTree(ctx.home, {
      ...project('workspace/repo', {
        'workspace/repo/.git/index': gitIndex('src/index.js'),
        'workspace/repo/.git/worktrees/wt/index': gitIndex('src/index.js'),
        'workspace/repo/.git/worktrees/wt/commondir': '../..\n',
        'workspace/repo/.git/modules/sub/index': gitIndex('src/index.js'),
      }),
      ...project('workspace/repo/.claude/worktrees/wt', {
        'workspace/repo/.claude/worktrees/wt/.git': 'gitdir: ../../../.git/worktrees/wt\n',
      }),
      ...project('workspace/repo/vendor/sub', { 'workspace/repo/vendor/sub/.git': 'gitdir: ../../.git/modules/sub\n' }),
    });
    await age(path.join(ctx.home, 'workspace'), 40);
    const report = await scan([staleNodeModules], ctx);
    expect(report.findings.map((f) => f.displayPath)).toEqual(['~/workspace/repo/.claude/worktrees/wt/node_modules']);
    expect(report.findings[0]!.facts.join(' '))
      .toMatch(/Nothing changed for (39|40) days .*inactive after 14 days \(the threshold for git worktrees\)/);
    expect((await scan([staleNodeModules], { ...ctx, staleWorktreeDays: 60 })).findings).toEqual([]);
    // Out-of-range values fall back to the default of 14 days.
    expect((await scan([staleNodeModules], { ...ctx, staleWorktreeDays: 3 })).findings).toHaveLength(1);
    // The main checkout and the submodule follow the project threshold.
    const projects = await scan([staleNodeModules], { ...ctx, staleProjectDays: 30, staleWorktreeDays: 60 });
    expect(projects.findings.map((f) => f.displayPath)).toEqual([
      '~/workspace/repo/node_modules',
      '~/workspace/repo/vendor/sub/node_modules',
    ]);
    expect(projects.findings[1]!.facts).toContain('In a git repository');
  });

  it('never offers tool folders, app bundles, symbolic links or node_modules that git tracks', async () => {
    const ctx = await testContext();
    await writeTree(ctx.home, {
      ...project('.cursor/extensions/ext'),
      ...project('Library/Application Support/Tool/app'),
      ...project('Downloads/Tool.app/Contents/Resources/app'),
      ...project('workspace/vendored', { 'workspace/vendored/.git/HEAD': 'ref: refs/heads/main\n' }),
      'workspace/linked/package.json': '{"name":"linked"}',
      'workspace/linked/yarn.lock': '# lock\n',
    });
    const elsewhere = await makeTempDir('mac-cleaner-elsewhere-');
    await writeTree(elsewhere, { 'leftpad/index.js': 100 });
    await symlink(elsewhere, path.join(ctx.home, 'workspace/linked/node_modules'));
    // A git index (version 2) that lists a file inside node_modules.
    const entryPath = Buffer.from('node_modules/leftpad/index.js');
    const header = Buffer.alloc(12);
    header.write('DIRC', 0, 'latin1');
    header.writeUInt32BE(2, 4);
    header.writeUInt32BE(1, 8);
    await writeFile(path.join(ctx.home, 'workspace/vendored/.git/index'), Buffer.concat([header, Buffer.alloc(62), entryPath]));
    for (const top of ['.cursor', 'Library', 'Downloads', 'workspace']) {
      await age(path.join(ctx.home, top), 400);
    }
    const report = await scan([staleNodeModules], ctx);
    expect(report.findings).toEqual([]);
    expect(report.errors).toEqual([]);
  });

  it('waits while a program has a file or its working folder in the project, or when that is unknown', async () => {
    for (const open of [['/WORK/src'], ['/WORK'], null]) {
      const ctx = await testContext();
      const work = path.join(ctx.home, 'workspace/app');
      const system = fakeSystem({ openFiles: open?.map((p) => p.replace('/WORK', work)) ?? null });
      await oldProject(ctx, 'workspace/app');
      const report = await scan([staleNodeModules], { ...ctx, system });
      expect(report.findings[0]!.blockedBy, String(open)).toHaveLength(1);
    }
  });

  it('warns about private registries without reading their tokens', async () => {
    const ctx = await testContext();
    await writeTree(ctx.home, {
      '.npmrc': '@acme:registry=https://npm.acme.example/\n//npm.acme.example/:_authToken=SECRET-TOKEN-123\n',
    });
    await oldProject(ctx, 'workspace/app', {
      'workspace/app/package.json': JSON.stringify({
        name: 'app',
        dependencies: { '@acme/ui': '^2.0.0', 'mylib': 'file:../mylib', 'fork': 'github:me/fork' },
      }),
      'workspace/app/node_modules/sharp/package.json': '{}',
      'workspace/app/node_modules/sharp/binding.gyp': '{}',
    });
    const report = await scan([staleNodeModules], ctx);
    const warnings = report.findings[0]!.warnings.join('\n');
    expect(warnings).toMatch(/private registry \(@acme\/ui\)/);
    expect(warnings).toMatch(/local folders \(mylib\)/);
    expect(warnings).toMatch(/git or URL packages \(fork\)/);
    expect(warnings).toMatch(/native add-ons \(sharp\)/);
    expect(JSON.stringify(report)).not.toContain('SECRET-TOKEN-123');
    expect(JSON.stringify(report)).not.toContain('npm.acme.example');
  });

  it('warns about pnpm hard links and packages changed after the install', async () => {
    const ctx = await testContext();
    await oldProject(ctx, 'workspace/app', {
      'workspace/app/pnpm-lock.yaml': 'lockfileVersion: 9\n',
      'workspace/app/node_modules/.pnpm/leftpad@1.0.0/node_modules/leftpad/index.js': 100,
      'workspace/app/node_modules/.modules.yaml': 'x',
    });
    // A package folder changed two days after the install marker.
    const later = new Date(Date.now() - 398 * DAY);
    await utimes(path.join(ctx.home, 'workspace/app/node_modules/leftpad'), later, later);
    const report = await scan([staleNodeModules], ctx);
    const warnings = report.findings[0]!.warnings.join('\n');
    expect(warnings).toMatch(/pnpm links these files/);
    expect(warnings).toMatch(/changed after the last install \(leftpad\)/);
  });

  it('gives one warning about pnpm\'s store, not the scanner\'s hard-link warning as well', async () => {
    const ctx = await testContext();
    const store = await makeTempDir('mac-cleaner-pnpm-store-');
    await writeTree(store, { 'leftpad.js': 20_000_000 });
    await writeTree(ctx.home, project('workspace/app', {
      'workspace/app/pnpm-lock.yaml': 'lockfileVersion: 9\n',
      'workspace/app/node_modules/.modules.yaml': 'x',
      'workspace/app/node_modules/.pnpm/leftpad@1.0.0/node_modules/leftpad/package.json': '{"name":"leftpad"}',
    }));
    await link(path.join(store, 'leftpad.js'), path.join(ctx.home, 'workspace/app/node_modules/.pnpm/leftpad@1.0.0/node_modules/leftpad/big.js'));
    await age(path.join(ctx.home, 'workspace'), 400);
    const report = await scan([staleNodeModules], ctx);
    const warnings = report.findings[0]!.warnings.join('\n');
    expect(warnings).toMatch(/pnpm links these files/);
    expect(warnings).not.toMatch(/hard-linked from outside/);
  });

  it('never offers a node_modules that a symbolic link elsewhere points into', async () => {
    const ctx = await testContext();
    await oldProject(ctx, 'workspace/shared');
    await writeTree(ctx.home, { 'workspace/user/package.json': '{"name":"user"}' });
    await symlink(path.join(ctx.home, 'workspace/shared/node_modules'), path.join(ctx.home, 'workspace/user/node_modules'));
    expect((await scan([staleNodeModules], ctx)).findings).toEqual([]);
  });

  it('counts a lockfile above the project only when that folder declares workspaces', async () => {
    const ctx = await testContext();
    await oldProject(ctx, 'workspace/repo', {
      'workspace/repo/examples/demo/package.json': '{"name":"demo"}',
      'workspace/repo/examples/demo/node_modules/x/index.js': 100,
    });
    let report = await scan([staleNodeModules], ctx);
    expect(report.findings.map((f) => f.title)).toEqual(['node_modules of repo']);
    await writeTree(ctx.home, {
      'workspace/repo/package.json': JSON.stringify({ name: 'repo', workspaces: ['examples/*'] }),
    });
    await age(path.join(ctx.home, 'workspace'), 400);
    report = await scan([staleNodeModules], { ...ctx });
    expect(report.findings.map((f) => f.title)).toEqual(['node_modules of repo', 'node_modules of repo/examples/demo']);
  });

  it('computes its answer once per scan context, for the removal guard’s re-checks', async () => {
    const ctx = await testContext();
    await oldProject(ctx, 'workspace/app');
    expect(await staleNodeModules.find(ctx)).toBe(await staleNodeModules.find(ctx));
  });

  it('is accepted by the removal guard and moves to quarantine', async () => {
    const ctx = await testContext();
    await oldProject(ctx, 'workspace/app');
    const report = await scan([staleNodeModules], ctx);
    const id = report.findings[0]!.id;
    const fresh = { ...ctx, now: new Date(), system: fakeSystem() };
    const result = await removeFindings(
      { ctx: fresh, rules: [staleNodeModules], report },
      { findingIds: [id], mode: 'quarantine', confirmation: { typed: 'delete', acknowledged: [id] } },
    );
    expect(result.items.map((i) => [i.status, i.reason])).toEqual([['moved', undefined]]);
    await expect(lstat(path.join(ctx.home, 'workspace/app/node_modules'))).rejects.toThrow();
    await expect(lstat(path.join(ctx.home, 'workspace/app/package.json'))).resolves.toBeTruthy();
  });

  it('moves a group\'s folders only when each one is acknowledged, as the app\'s one tick sends them', async () => {
    const ctx = await testContext();
    await oldProject(ctx, 'workspace/mono', {
      'workspace/mono/package.json': JSON.stringify({ name: 'mono', workspaces: ['packages/*'] }),
      'workspace/mono/packages/a/package.json': '{"name":"a"}',
      'workspace/mono/packages/a/node_modules/b/index.js': 100,
    });
    const report = await scan([staleNodeModules], ctx);
    const ids = report.findings.map((f) => f.id);
    expect(ids).toHaveLength(2);
    const remove = async (acknowledged: string[]) => removeFindings(
      { ctx: { ...ctx, now: new Date(), system: fakeSystem() }, rules: [staleNodeModules], report },
      { findingIds: ids, mode: 'quarantine', confirmation: { typed: 'delete', acknowledged } },
    );
    const partly = await remove([ids[0]!]);
    expect(partly.items.find((i) => i.findingId === ids[1])?.status).toBe('skipped');
    await expect(lstat(path.join(ctx.home, 'workspace/mono/packages/a/node_modules'))).resolves.toBeTruthy();
    const all = await remove(ids);
    expect(all.items.filter((i) => ids.includes(i.findingId)).map((i) => i.status)).toContain('moved');
    await expect(lstat(path.join(ctx.home, 'workspace/mono/packages/a/node_modules'))).rejects.toThrow();
  });

  it('records the group in the journal and the log, and restores the group\'s folders together', async () => {
    const ctx = await testContext();
    await oldProject(ctx, 'workspace/mono', {
      'workspace/mono/package.json': JSON.stringify({ name: 'mono', workspaces: ['packages/*'] }),
      'workspace/mono/packages/a/package.json': '{"name":"a"}',
      'workspace/mono/packages/a/node_modules/b/index.js': 100,
    });
    const report = await scan([staleNodeModules], ctx);
    const ids = report.findings.map((f) => f.id);
    const result = await removeFindings(
      { ctx: { ...ctx, now: new Date(), system: fakeSystem() }, rules: [staleNodeModules], report },
      { findingIds: ids, mode: 'quarantine', confirmation: { typed: 'delete', acknowledged: ids } },
    );
    const runId = result.runId!;
    const group = { id: 'project-artifacts/node-modules#workspace/mono', title: 'node_modules of mono', displayPath: '~/workspace/mono' };
    const manifest = await readManifest(ctx.home, runId);
    expect(manifest?.items.map((i) => i.group)).toEqual([group, group]);
    const log = (await readFile(actionLogFile(ctx.home), 'utf8')).trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(log.filter((e) => e['event'] === 'quarantine').map((e) => [e['groupId'], e['groupTitle']]))
      .toEqual([[group.id, group.title], [group.id, group.title]]);

    // A damaged group in the journal is dropped; the item itself stays readable.
    const file = path.join(quarantineRoot(ctx.home), runId, 'manifest.json');
    const stored = JSON.parse(await readFile(file, 'utf8')) as { items: { group?: unknown }[] };
    stored.items[1]!.group = { id: 5 };
    await writeFile(file, JSON.stringify(stored));
    const damaged = await readManifest(ctx.home, runId);
    expect(damaged?.items.map((i) => i.group?.id ?? null)).toEqual([group.id, null]);

    const restored = await restoreItems(ctx.home, runId, { items: [1, 2] });
    expect(restored.restored).toHaveLength(2);
    await expect(lstat(path.join(ctx.home, 'workspace/mono/packages/a/node_modules'))).resolves.toBeTruthy();
    const after = (await readFile(actionLogFile(ctx.home), 'utf8')).trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(after.filter((e) => e['event'] === 'restore').map((e) => e['groupId'])).toEqual([group.id, undefined]);
  });
});

describe('registry config parsing', () => {
  it('reads scope names only, ignoring the public registry', () => {
    const config = { privateScopes: new Set<string>(), customDefault: false };
    npmrcRegistries('registry=https://registry.npmjs.org/\n@Acme:registry=https://npm.acme.example\n', config);
    yarnrcRegistries([
      'npmRegistryServer: "https://registry.yarnpkg.com"',
      'npmScopes:',
      '  k15:',
      '    npmRegistryServer: "https://x.example"',
      '    npmAuthToken: abc',
      '  "other":',
      '    npmAlwaysAuth: true',
      'nodeLinker: node-modules',
    ].join('\n'), config);
    expect([...config.privateScopes].sort()).toEqual(['@acme', '@k15', '@other']);
    expect(config.customDefault).toBe(false);
  });
});

describe('newestOwnChange', () => {
  it('counts a project with an unreadable subfolder as not checked completely', async () => {
    const root = await makeTempDir('mac-cleaner-project-');
    await writeTree(root, { 'package.json': '{}', 'src/recent.ts': 'x' });
    await chmod(path.join(root, 'src'), 0o000);
    try {
      const activity = await newestOwnChange(root, Date.now() + DAY);
      expect(activity.incomplete).toBe(true);
    } finally {
      await chmod(path.join(root, 'src'), 0o700);
    }
  });
});

describe('tracksModules', () => {
  const repo = (dir: string): { root: string; gitDir: string; worktree: boolean } => (
    { root: dir, gitDir: path.join(dir, '.git'), worktree: false });

  it('is false only when git has no index yet, and unknown when the index cannot be read', async () => {
    const dir = await makeTempDir();
    await writeTree(dir, { '.git/HEAD': 'ref: refs/heads/main\n' });
    expect(await tracksModules(null, path.join(dir, 'node_modules'))).toBe(false);
    expect(await tracksModules(repo(dir), path.join(dir, 'node_modules'))).toBe(false);
    await writeFile(path.join(dir, '.git/index'), gitIndex('src/index.js'));
    await chmod(path.join(dir, '.git/index'), 0o000);
    try {
      expect(await tracksModules(repo(dir), path.join(dir, 'node_modules'))).toBeNull();
    } finally {
      await chmod(path.join(dir, '.git/index'), 0o600);
    }
  });

  it('is unknown for a .git file whose git folder cannot be told', async () => {
    const dir = await makeTempDir();
    expect(await tracksModules({ root: dir, gitDir: null, worktree: false }, path.join(dir, 'node_modules'))).toBeNull();
  });

  it('cannot tell for index version 4 and treats it as unknown', async () => {
    const dir = await makeTempDir();
    const header = Buffer.alloc(12);
    header.write('DIRC', 0, 'latin1');
    header.writeUInt32BE(4, 4);
    await writeTree(dir, { '.git/x': 'x' });
    await writeFile(path.join(dir, '.git/index'), header);
    expect(await tracksModules({ root: dir, gitDir: path.join(dir, '.git'), worktree: false }, path.join(dir, 'node_modules'))).toBeNull();
  });
});
