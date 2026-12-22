import { chmod, lstat, readdir, symlink, utimes } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { removeFindings } from '../../removal/guard.ts';
import { scan } from '../../scanner.ts';
import { fakeSystem } from '../../testing/fake-system.ts';
import { makeTempDir, writeTree } from '../../testing/fixture.ts';
import { newestOwnChange } from '../shared/projects/activity.ts';
import { gitignoreNames } from '../shared/projects/git.ts';
import type { ScanContext } from '../types.ts';
import { staleBuildOutput, staleVenvs } from './project-artifacts.ts';
import { testContext } from '../test-context.ts';

const DAY = 86_400_000;
type Tree = Record<string, string | number | null>;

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

/** Writes the tree below home and makes everything in the top folder `days` old. */
async function old(ctx: ScanContext, tree: Tree, days = 400): Promise<void> {
  await writeTree(ctx.home, tree);
  for (const top of new Set(Object.keys(tree).map((p) => p.split('/')[0]!))) {
    await age(path.join(ctx.home, top), days);
  }
}

function venvProject(dir: string, extra: Tree = {}, omit: string[] = []): Tree {
  const tree: Tree = {
    [`${dir}/pyproject.toml`]: '[project]\nname = "x"\n',
    [`${dir}/uv.lock`]: 'version = 1\n',
    [`${dir}/src/main.py`]: 'print(1)\n',
    [`${dir}/.venv/pyvenv.cfg`]: 'home = /usr/bin\n',
    [`${dir}/.venv/lib/python3.12/site-packages/requests/__init__.py`]: 3000,
    ...extra,
  };
  return Object.fromEntries(Object.entries(tree).filter(([key]) => !omit.includes(key.slice(dir.length + 1))));
}

/** A git repository at `dir` whose index tracks `tracked` and whose .gitignore is `ignore`. */
function repo(dir: string, ignore: string, tracked: string[] = []): Tree {
  return {
    [`${dir}/.git/HEAD`]: 'ref: refs/heads/main\n',
    [`${dir}/.git/index`]: gitIndex('package.json', ...tracked),
    [`${dir}/.gitignore`]: ignore,
  };
}

function jsBuild(dir: string, extra: Tree = {}): Tree {
  return {
    [`${dir}/package.json`]: '{"name":"web","scripts":{"build":"vite build"}}',
    [`${dir}/src/main.js`]: 'x\n',
    [`${dir}/dist/assets/app.js`]: 5000,
    ...extra,
  };
}

const paths = (findings: { displayPath?: string }[]): (string | undefined)[] =>
  findings.map((f) => f.displayPath).sort();

describe('Python environments of inactive projects', () => {
  it('offers a .venv with pyvenv.cfg next to a pinned Python project, one row per project', async () => {
    const ctx = await testContext();
    await old(ctx, venvProject('work/tool'));
    const report = await scan([staleVenvs], ctx);
    expect(report.errors).toEqual([]);
    expect(report.findings.map((f) => [f.displayPath, f.title, f.list, f.group?.title])).toEqual([
      ['~/work/tool/.venv', '.venv of tool', 'review', 'Python environment of tool'],
    ]);
    const [finding] = report.findings;
    expect(finding!.facts.join(' ')).toMatch(/Nothing changed for \d+ days .*inactive after 180 days/);
    expect(finding!.facts.join(' ')).toMatch(/Made by Python \(venv\), next to pyproject\.toml, uv\.lock/);
    expect(finding!.warnings.join(' ')).toMatch(/installed into it by hand/);
  });

  it('needs pyvenv.cfg, a manifest or requirements file, and a lock or requirements file to install the same packages again', async () => {
    const ctx = await testContext();
    await old(ctx, {
      ...venvProject('work/nolock', {}, ['uv.lock']),
      ...venvProject('work/nocfg', {}, ['.venv/pyvenv.cfg']),
      ...venvProject('work/reqs', { 'work/reqs/requirements-dev.txt': 'requests==2\n' }, ['uv.lock']),
      ...venvProject('work/lockonly', {}, ['pyproject.toml']), // a lockfile is not a manifest
      'work/plain/requirements.txt': 'requests==2\n',
      'work/plain/.venv/pyvenv.cfg': 'home = /usr/bin\n',
    });
    const report = await scan([staleVenvs], ctx);
    expect(paths(report.findings)).toEqual(['~/work/plain/.venv', '~/work/reqs/.venv']);
  });

  it('leaves projects alone that changed recently, by file, package install or git', async () => {
    const ctx = await testContext();
    await old(ctx, {
      ...venvProject('work/edited'),
      ...venvProject('work/installed'),
      ...venvProject('work/committed', { 'work/committed/.git/HEAD': 'ref\n', 'work/committed/.git/index': gitIndex('src/main.py') }),
    });
    await writeTree(ctx.home, { 'work/edited/src/new.py': 'x\n' });
    const sitePackages = path.join(ctx.home, 'work/installed/.venv/lib/python3.12/site-packages');
    await utimes(sitePackages, new Date(), new Date());
    await utimes(path.join(ctx.home, 'work/committed/.git/index'), new Date(), new Date());
    const report = await scan([staleVenvs], ctx);
    expect(report.findings).toEqual([]);
    expect(report.nothingFound[0]?.message).toMatch(/3 in use/);
  });

  it('never offers a .venv that is a symbolic link, one a link points into, or one git tracks', async () => {
    const ctx = await testContext();
    await old(ctx, {
      ...venvProject('work/real'),
      ...venvProject('work/tracked', {
        'work/tracked/.git/HEAD': 'ref\n',
        'work/tracked/.git/index': gitIndex('.venv/pyvenv.cfg'),
      }),
      'work/linked/pyproject.toml': '[project]\n',
      'work/linked/uv.lock': '\n',
    });
    await symlink(path.join(ctx.home, 'work/real/.venv'), path.join(ctx.home, 'work/linked/.venv'));
    const report = await scan([staleVenvs], ctx);
    expect(report.findings).toEqual([]);
  });

  it('never offers a .venv, a target or a dist when git\'s index cannot be read, so what git tracks is unknown', async () => {
    const ctx = await testContext();
    const git = (dir: string): Tree => ({ [`${dir}/.git/HEAD`]: 'ref\n', [`${dir}/.git/index`]: gitIndex('src/main.py') });
    await old(ctx, {
      ...venvProject('work/py', git('work/py')),
      ...git('work/rust'),
      'work/rust/Cargo.toml': '[package]\n',
      'work/rust/target/CACHEDIR.TAG': 'Signature: 8a477f597d28d172789f06886806bc55\n',
      ...jsBuild('work/web', repo('work/web', 'dist\n')),
    });
    // With a readable index all three are offered.
    expect(paths((await scan([staleVenvs, staleBuildOutput], ctx)).findings))
      .toEqual(['~/work/py/.venv', '~/work/rust/target', '~/work/web/dist']);
    const indexes = ['work/py/.git/index', 'work/rust/.git/index', 'work/web/.git/index'].map((p) => path.join(ctx.home, p));
    for (const index of indexes) {
      await chmod(index, 0o000);
    }
    try {
      expect((await scan([staleVenvs, staleBuildOutput], { ...ctx })).findings).toEqual([]);
    } finally {
      for (const index of indexes) {
        await chmod(index, 0o600);
      }
    }
  });

  it('waits while a program has a file or its working folder in the project', async () => {
    const probe = await testContext();
    const ctx = { ...probe, system: fakeSystem({ openFiles: [path.join(probe.home, 'work/tool/src')] }) };
    await old(ctx, venvProject('work/tool'));
    const report = await scan([staleVenvs], ctx);
    expect(report.findings[0]?.blockedBy).toEqual(['A program has files or its working folder in this project; quit it first']);
  });

  it('follows the thresholds, the shorter one in a git worktree', async () => {
    const ctx = await testContext({}, { staleProjectDays: 30, staleWorktreeDays: 7 });
    await old(ctx, {
      ...venvProject('work/month'),
      ...venvProject('work/tree', { 'work/tree/.git': 'gitdir: ../main/.git/worktrees/tree\n' }),
      'work/main/.git/worktrees/tree/commondir': '../..\n',
      'work/main/.git/worktrees/tree/HEAD': 'ref\n',
    }, 40);
    await age(path.join(ctx.home, 'work/tree'), 10);
    const report = await scan([staleVenvs], ctx);
    expect(paths(report.findings)).toEqual(['~/work/month/.venv', '~/work/tree/.venv']);
    expect(report.findings.find((f) => f.displayPath === '~/work/tree/.venv')!.facts[0]).toMatch(/threshold for git worktrees/);
  });

  it('is accepted by the removal guard and moves to quarantine', async () => {
    const ctx = await testContext();
    await old(ctx, venvProject('work/tool'));
    const report = await scan([staleVenvs], ctx);
    const id = report.findings[0]!.id;
    const fresh = { ...ctx, now: new Date() };
    const result = await removeFindings(
      { ctx: fresh, rules: [staleVenvs], report },
      { findingIds: [id], mode: 'quarantine', confirmation: { typed: 'delete', acknowledged: [id] } },
    );
    expect(result.items.map((i) => [i.status, i.reason])).toEqual([['moved', undefined]]);
    await expect(lstat(path.join(ctx.home, 'work/tool/.venv'))).rejects.toThrow();
    await expect(lstat(path.join(ctx.home, 'work/tool/uv.lock'))).resolves.toBeTruthy();
  });
});

describe('Build output of inactive projects', () => {
  it('offers Cargo and Maven target folders with the tool\'s files, a Maven reactor as one row', async () => {
    const ctx = await testContext();
    await old(ctx, {
      'work/rust/Cargo.toml': '[package]\n',
      'work/rust/src/main.rs': 'fn main() {}\n',
      'work/rust/target/CACHEDIR.TAG': 'Signature: 8a477f597d28d172789f06886806bc55\n',
      'work/rust/target/debug/app': 9000,
      'work/nomark/Cargo.toml': '[package]\n',
      'work/nomark/target/notes.txt': 'mine\n',
      'work/mvn/pom.xml': '<project/>',
      'work/mvn/core/pom.xml': '<project/>',
      'work/mvn/core/target/classes/A.class': 2000,
      'work/mvn/web/pom.xml': '<project/>',
      'work/mvn/web/target/maven-status/x': 'x',
      'work/mvn/web/target/web.war': 4000,
    });
    const report = await scan([staleBuildOutput], ctx);
    expect(report.errors).toEqual([]);
    expect(report.findings.map((f) => [f.displayPath, f.title, f.group?.title]).sort()).toEqual([
      ['~/work/mvn/core/target', 'target of mvn/core', 'Build output of mvn'],
      ['~/work/mvn/web/target', 'target of mvn/web', 'Build output of mvn'],
      ['~/work/rust/target', 'target of rust', 'Build output of rust'],
    ]);
    expect(new Set(report.findings.filter((f) => f.displayPath?.includes('mvn')).map((f) => f.group?.id)).size).toBe(1);
  });

  it('offers dist and build only when git tracks nothing in them and the .gitignore names them', async () => {
    const ctx = await testContext();
    await old(ctx, {
      ...jsBuild('work/ok'),
      ...repo('work/ok', 'node_modules\n/dist/\n'),
      ...jsBuild('work/noignore'),
      ...repo('work/noignore', 'node_modules\n'),
      ...jsBuild('work/tracked'),
      ...repo('work/tracked', 'dist\n', ['dist/assets/app.js']),
      ...jsBuild('work/nogit'),
      ...jsBuild('work/negated'),
      ...repo('work/negated', 'dist\n!dist/keep.txt\n'),
      ...jsBuild('work/wild'),
      ...repo('work/wild', 'dist*\n'),
      ...jsBuild('work/split'),
      ...repo('work/split', 'dist\n'),
      'work/split/.git/sharedindex.abc': 'x',
      'work/mono/package.json': '{"name":"mono","workspaces":["packages/*"]}',
      'work/mono/yarn.lock': '\n',
      ...jsBuild('work/mono/packages/a'),
      ...jsBuild('work/mono/packages/b'),
      ...repo('work/mono', '/dist\npackages/b/dist\n'),
      'work/gradle/build.gradle.kts': 'plugins {}\n',
      'work/gradle/build/libs/app.jar': 3000,
      ...repo('work/gradle', '.gradle\nbuild/\n'),
      'work/py/pyproject.toml': '[project]\n',
      'work/py/dist/pkg-1.0.whl': 3000,
      ...repo('work/py', '**/dist\n'),
    });
    const report = await scan([staleBuildOutput], ctx);
    expect(report.errors).toEqual([]);
    expect(paths(report.findings)).toEqual([
      '~/work/gradle/build',
      '~/work/mono/packages/b/dist',
      '~/work/ok/dist',
      '~/work/py/dist',
    ]);
    const mono = report.findings.find((f) => f.displayPath === '~/work/mono/packages/b/dist')!;
    expect(mono.group?.title).toBe('Build output of mono');
    expect(mono.facts.join(' ')).toMatch(/the project’s \.gitignore names it/);
    expect(report.findings.find((f) => f.displayPath === '~/work/gradle/build')!.facts.join(' ')).toMatch(/Made by Gradle/);
  });

  it('counts a build as activity, and is accepted by the removal guard', async () => {
    const ctx = await testContext();
    await old(ctx, { ...jsBuild('work/web'), ...repo('work/web', 'dist\n'), ...jsBuild('work/built'), ...repo('work/built', 'dist\n') });
    await writeTree(ctx.home, { 'work/built/dist/assets/new.js': 10 });
    const report = await scan([staleBuildOutput], ctx);
    expect(paths(report.findings)).toEqual(['~/work/web/dist']);
    const id = report.findings[0]!.id;
    const result = await removeFindings(
      { ctx: { ...ctx, now: new Date() }, rules: [staleBuildOutput], report },
      { findingIds: [id], mode: 'quarantine', confirmation: { typed: 'delete', acknowledged: [id] } },
    );
    expect(result.items.map((i) => i.status)).toEqual(['moved']);
    await expect(lstat(path.join(ctx.home, 'work/web/dist'))).rejects.toThrow();
  });
});

describe('folders the project search could not read', () => {
  it('are named on every .venv and build folder offered', async () => {
    const ctx = await testContext();
    await old(ctx, {
      ...venvProject('work/tool'),
      'work/rust/Cargo.toml': '[package]\n',
      'work/rust/target/CACHEDIR.TAG': 'Signature: 8a477f597d28d172789f06886806bc55\n',
      'locked/app/Cargo.toml': '[package]\n',
    });
    await chmod(path.join(ctx.home, 'locked'), 0o000);
    try {
      const report = await scan([staleVenvs, staleBuildOutput], ctx);
      expect(report.notChecked).toEqual([]);
      expect(paths(report.findings)).toEqual(['~/work/rust/target', '~/work/tool/.venv']);
      for (const finding of report.findings) {
        expect(finding.warnings).toContain('Some folders could not be read (~/locked); a project in them may still need this');
      }
    } finally {
      await chmod(path.join(ctx.home, 'locked'), 0o755);
    }
  });
});

describe('project walk helpers', () => {
  it('leaves big tool output out of the activity walk when asked, so the project stays checkable', async () => {
    const root = await makeTempDir();
    await writeTree(root, { 'pyproject.toml': '', 'src/a.py': '', '.venv/pyvenv.cfg': '', '.venv/lib/x.py': '' });
    const skip = (name: string): boolean => name === '.venv';
    const all = await newestOwnChange(root, Date.now() + DAY);
    const without = await newestOwnChange(root, Date.now() + DAY, undefined, skip);
    expect(all.incomplete).toBe(false);
    expect(without.incomplete).toBe(false);
    await age(path.join(root, 'src'), 400);
    await age(path.join(root, 'pyproject.toml'), 400);
    const cutoff = Date.now() - 100 * DAY;
    expect((await newestOwnChange(root, cutoff)).newestMs).toBeGreaterThan(cutoff);
    expect((await newestOwnChange(root, cutoff, undefined, skip)).newestMs).toBeLessThan(cutoff);
  });

  it('reads literal .gitignore patterns only', async () => {
    const root = await makeTempDir();
    await writeTree(root, {
      '.gitignore': '# c\n/top\nnested/path/out\n**/deep\n',
      'a/.gitignore': 'build/\n',
      'top/x': '',
    });
    expect(await gitignoreNames(root, path.join(root, 'top'))).toBe(true);
    expect(await gitignoreNames(root, path.join(root, 'a/top'))).toBe(false);
    expect(await gitignoreNames(root, path.join(root, 'nested/path/out'))).toBe(true);
    expect(await gitignoreNames(root, path.join(root, 'x/nested/path/out'))).toBe(false);
    expect(await gitignoreNames(root, path.join(root, 'any/where/deep'))).toBe(true);
    expect(await gitignoreNames(root, path.join(root, 'a/b/build'))).toBe(true);
    expect(await gitignoreNames(root, path.join(root, 'build'))).toBe(false);
  });
});
