import { chmod, mkdir, symlink } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { scan } from '../../scanner.ts';
import { fakeSystem, proc } from '../../testing/fake-system.ts';
import type { FakeSystemOptions } from '../../testing/fake-system.ts';
import { makeTempDir, writeTree } from '../../testing/fixture.ts';
import type { ScanContext } from '../types.ts';
import { pnpmCandidates } from '../shared/tool-paths.ts';
import { pnpmStore } from './pnpm-store.ts';
import { uvCache } from './uv-cache.ts';

async function home(tree: Record<string, string | number | null> = {}): Promise<string> {
  const dir = await makeTempDir('mac-cleaner-home-');
  await writeTree(dir, tree);
  return dir;
}

/** A scan context on `homeDir` (the fake homes above), built synchronously for the table tests. */
function ctx(homeDir: string, system: FakeSystemOptions, env: Record<string, string> = {}): ScanContext {
  return { home: homeDir, env, uid: process.getuid?.() ?? 0, system: fakeSystem(system), now: new Date() };
}

/** A tool that answers `<args>` with `stdout` and records what it was asked. */
type Tool = NonNullable<FakeSystemOptions['tool']>;

function tool(answers: Record<string, string | null>, seen: string[][] = []): Tool {
  return (_candidates, args) => {
    seen.push([...args]);
    const answer = answers[args.join(' ')];
    return answer === undefined || answer === null ? { exitCode: 1, stdout: '' } : { exitCode: 0, stdout: answer };
  };
}

describe('uv cache', () => {
  it('offers the folder uv reports, with its size, run by "uv cache clean"', async () => {
    const h = await home({ '.cache/uv/wheels-v5/a.whl': 50_000, '.cache/uv/CACHEDIR.TAG': 'x' });
    const seen: string[][] = [];
    const report = await scan([uvCache], ctx(h, { tool: tool({ 'cache dir': `${h}/.cache/uv\n` }, seen) }));
    expect(report.findings).toHaveLength(1);
    const finding = report.findings[0]!;
    expect(finding.bytes).toBeGreaterThanOrEqual(50_000);
    expect(finding.action).toEqual(expect.objectContaining({ kind: 'command', tool: ['uv'], args: ['cache', 'clean'] }));
    expect(finding.facts[0]).toBe('Cache folder from "uv cache dir": ~/.cache/uv');
    expect(seen).toEqual([['cache', 'dir']]);
  });

  it('never offers a cache outside the home folder, a symbolic link or a protected folder', async () => {
    const outside = await home({ 'uv/a.whl': 1000 });
    const h = await home({ 'real-uv/a.whl': 1000, '.ssh/uv/a.whl': 1000 });
    await mkdir(path.join(h, '.cache'), { recursive: true });
    await symlink(path.join(h, 'real-uv'), path.join(h, '.cache', 'uv-link'));
    for (const [reported, reason] of [
      [path.join(outside, 'uv'), /outside your home folder/],
      [path.join(h, '.cache', 'uv-link'), /symbolic link/],
      [path.join(h, '.ssh', 'uv'), /protected/],
      ['relative/uv', /did not say/],
    ] as const) {
      const report = await scan([uvCache], ctx(h, { tool: tool({ 'cache dir': reported }) }));
      expect(report.findings).toEqual([]);
      expect(report.notChecked[0]?.message).toMatch(reason);
    }
  });

  it('is not checked when the cache exists but uv cannot be found, and none without either', async () => {
    const withCache = await home({ '.cache/uv/a.whl': 1000 });
    const report = await scan([uvCache], ctx(withCache, {}));
    expect(report.notChecked[0]?.message).toMatch(/not found where Mac Cleaner looks/);
    const without = await home();
    expect((await scan([uvCache], ctx(without, {}))).nothingFound[0]?.message).toMatch(/not installed/);
  });

  it('is not offered when uv links environments to its cache', async () => {
    const h = await home({ '.cache/uv/a.whl': 1000, '.config/uv/uv.toml': 'link-mode = "symlink"\n' });
    const answers = { tool: tool({ 'cache dir': `${h}/.cache/uv` }) };
    const fromConfig = await scan([uvCache], ctx(h, answers));
    expect(fromConfig.nothingFound[0]?.message).toMatch(/link-mode = symlink in ~\/.config\/uv\/uv.toml/);
    const h2 = await home({ '.cache/uv/a.whl': 1000 });
    const report = await scan([uvCache], ctx(h2, { tool: tool({ 'cache dir': `${h2}/.cache/uv` }) }, { UV_LINK_MODE: 'symlink' }));
    expect(report.findings).toEqual([]);
  });

  it('sees link-mode = "symlink" with a comment, single quotes or in a table', async () => {
    for (const text of [
      'link-mode = "symlink"  # keep environments small\n',
      'link-mode=\'symlink\'\n',
      '[pip]\nlink-mode = "symlink"\n',
      'pip = { link-mode = "symlink" }\n',
    ]) {
      const h = await home({ '.cache/uv/a.whl': 1000, '.config/uv/uv.toml': text });
      const report = await scan([uvCache], ctx(h, { tool: tool({ 'cache dir': `${h}/.cache/uv` }) }));
      expect(report.findings, text).toEqual([]);
      expect(report.nothingFound[0]?.message, text).toMatch(/link-mode = symlink/);
    }
  });

  it('keeps the cache when a link-mode line mentions symlink at all, offers it for another mode, and is not checked when uv.toml cannot be read', async () => {
    const h = await home({ '.cache/uv/a.whl': 1000, '.config/uv/uv.toml': 'link-mode = "clone" # symlinks were slow\n# link-mode = "symlink"\n' });
    const answers = { tool: tool({ 'cache dir': `${h}/.cache/uv` }) };
    // A comment that mentions symlink is enough to keep the cache: a false match only offers less.
    expect((await scan([uvCache], ctx(h, answers))).findings).toEqual([]);
    const h2 = await home({ '.cache/uv/a.whl': 1000, '.config/uv/uv.toml': 'link-mode = "copy"\n' });
    const answers2 = { tool: tool({ 'cache dir': `${h2}/.cache/uv` }) };
    expect((await scan([uvCache], ctx(h2, answers2))).findings).toHaveLength(1);
    await chmod(path.join(h2, '.config/uv/uv.toml'), 0o000);
    try {
      const report = await scan([uvCache], ctx(h2, answers2));
      expect(report.findings).toEqual([]);
      expect(report.notChecked[0]?.message).toMatch(/~\/.config\/uv\/uv.toml could not be read/);
    } finally {
      await chmod(path.join(h2, '.config/uv/uv.toml'), 0o644);
    }
  });

  it('reports a cache folder uv names but that cannot be looked at as not checked', async () => {
    const h = await home({ '.cache/uv/a.whl': 1000 });
    await chmod(path.join(h, '.cache'), 0o000);
    try {
      const report = await scan([uvCache], ctx(h, { tool: tool({ 'cache dir': `${h}/.cache/uv` }) }));
      expect(report.notChecked[0]?.message).toMatch(/could not be read/);
    } finally {
      await chmod(path.join(h, '.cache'), 0o755);
    }
  });

  it('reads the system-wide uv.toml below the system root, never this Mac\'s /etc', async () => {
    const h = await home({ '.cache/uv/a.whl': 1000 });
    const systemRoot = await home({ 'etc/uv/uv.toml': 'link-mode = "symlink"\n' });
    const report = await scan([uvCache], { ...ctx(h, { tool: tool({ 'cache dir': `${h}/.cache/uv` }) }), systemRoot });
    expect(report.findings).toEqual([]);
    expect(report.nothingFound[0]?.message).toMatch(/link-mode = symlink in \/etc\/uv\/uv.toml/);
  });

  it('waits while uv or a tool started with uvx runs', async () => {
    const h = await home({ '.cache/uv/a.whl': 1000 });
    const answers = tool({ 'cache dir': `${h}/.cache/uv` });
    const fromCache = proc(`${h}/.cache/uv/archive-v0/abc/bin/python ${h}/.cache/uv/archive-v0/abc/bin/mcp-server`);
    for (const running of [proc('/Users/x/.local/bin/uv sync'), fromCache]) {
      const report = await scan([uvCache], ctx(h, { tool: answers, processes: [running] }));
      expect(report.findings[0]?.blockedBy[0]).toMatch(/uv is running/);
    }
  });
});

describe('pnpm store', () => {
  it('offers "pnpm store prune" with an unknown size and the store size as a fact', async () => {
    const h = await home({ 'Library/pnpm/store/v10/files/00/a': 40_000 });
    const seen: string[][] = [];
    const report = await scan([pnpmStore], ctx(h, { tool: tool({ 'store path': `${h}/Library/pnpm/store/v10\n` }, seen) }));
    const finding = report.findings[0]!;
    expect(finding).toMatchObject({ bytes: 0, sizeUnknown: true });
    expect(finding.action).toEqual(expect.objectContaining({ kind: 'command', tool: ['pnpm'], args: ['store', 'prune'] }));
    expect(finding.facts[0]).toMatch(/^Store from "pnpm store path": ~\/Library\/pnpm\/store\/v10, \d/);
    expect(seen).toEqual([['store', 'path']]);
  });

  it('never offers a store outside the home folder', async () => {
    const outside = await home({ 'store/v10/a': 1000 });
    const h = await home();
    const report = await scan([pnpmStore], ctx(h, { tool: tool({ 'store path': `${outside}/store/v10` }) }));
    expect(report.findings).toEqual([]);
    expect(report.notChecked[0]?.message).toMatch(/outside your home folder/);
  });

  it('never offers a store that is a symbolic link or a protected folder', async () => {
    const h = await home({ 'real-store/v10/a': 1000, '.ssh/store/v10/a': 1000 });
    await mkdir(path.join(h, 'Library/pnpm/store'), { recursive: true });
    await symlink(path.join(h, 'real-store/v10'), path.join(h, 'Library/pnpm/store/v10'));
    for (const [reported, reason] of [
      [path.join(h, 'Library/pnpm/store/v10'), /symbolic link/],
      [path.join(h, '.ssh/store/v10'), /protected/],
    ] as const) {
      const report = await scan([pnpmStore], ctx(h, { tool: tool({ 'store path': reported }) }));
      expect(report.findings).toEqual([]);
      expect(report.notChecked[0]?.message).toMatch(reason);
    }
  });

  it('waits while pnpm runs, also as a Node script', async () => {
    const h = await home({ 'Library/pnpm/store/v10/a': 1000 });
    const running = proc('/Users/x/.nvm/versions/node/v22.1.0/bin/node /Users/x/.nvm/versions/node/v22.1.0/bin/pnpm install');
    const report = await scan([pnpmStore], ctx(h, { tool: tool({ 'store path': `${h}/Library/pnpm/store/v10` }), processes: [running] }));
    expect(report.findings[0]?.blockedBy[0]).toMatch(/pnpm is running/);
  });

  it('looks for pnpm in fixed places and in nvm\'s Node versions, newest first', async () => {
    const h = await home({ '.nvm/versions/node/v22.9.0/bin/pnpm': 'x', '.nvm/versions/node/v22.23.2/bin/pnpm': 'x', '.nvm/versions/node/v18.20.0/bin/pnpm': 'x' });
    const candidates = (await pnpmCandidates(h)).map((c) => c.replace(h, '~'));
    expect(candidates).toEqual([
      '~/Library/pnpm/pnpm',
      '/opt/homebrew/bin/pnpm',
      '/usr/local/bin/pnpm',
      '~/.nvm/versions/node/v22.23.2/bin/pnpm',
      '~/.nvm/versions/node/v22.9.0/bin/pnpm',
      '~/.nvm/versions/node/v18.20.0/bin/pnpm',
    ]);
  });
});
