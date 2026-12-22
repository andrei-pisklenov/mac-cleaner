import { symlink } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { scan } from '../../scanner.ts';
import { proc } from '../../testing/fake-system.ts';
import type { FakeSystemOptions } from '../../testing/fake-system.ts';
import { makeTempDir, writeTree } from '../../testing/fixture.ts';
import { testContext } from '../test-context.ts';
import type { ScanContext } from '../types.ts';
import { denoCache } from './deno-cache.ts';
import { pipxRunCache } from './pipx-run-cache.ts';
import { poetryCache } from './poetry-cache.ts';

async function context(system: FakeSystemOptions = {}, env: Record<string, string> = {}): Promise<ScanContext> {
  return testContext(system, { env });
}

const POETRY = {
  'Library/Caches/pypoetry/cache/repositories/PyPI/_http/a': 1000,
  'Library/Caches/pypoetry/artifacts/ab/cd/ef/0123/requests-2.32.0-py3-none-any.whl': 1000,
  'Library/Caches/pypoetry/virtualenvs/app-AbCdEf12-py3.12/pyvenv.cfg': 'home = /usr/bin',
  'Library/Caches/pypoetry/virtualenvs/envs.toml': '[app-AbCdEf12]',
};

const DENO = {
  'Library/Caches/deno/remote/https/deno.land/abc': 1000,
  'Library/Caches/deno/npm/registry.npmjs.org/chalk/5.3.0/index.js': 1000,
  'Library/Caches/deno/gen/file/x.js': 1000,
  'Library/Caches/deno/registries/x': 'x',
  'Library/Caches/deno/dl/release/deno.zip': 1000,
  'Library/Caches/deno/location_data/0123abcd/local_storage': 'my-local-storage',
  'Library/Caches/deno/location_data/0123abcd/kv.sqlite3': 'my-kv-data',
  'Library/Caches/deno/deno_history.txt': 'my-repl-history',
  'Library/Caches/deno/check_cache_v2': 'x',
  'Library/Caches/deno/latest.txt': '2.5.0',
};

const PIPX = {
  'Library/Caches/pipx/0123456789abcde/pyvenv.cfg': 'home = /usr/bin',
  'Library/Caches/pipx/0123456789abcde/bin/black': 'x',
  'Library/Caches/pipx/fedcba987654321/pyvenv.cfg': 'home = /usr/bin',
  'Library/Caches/pipx/.fedcba987654321.run-0011223344556677.lock': '',
  'Library/Caches/pipx/.0123456789abcde.lock': '',
  'Library/Caches/pipx/.run-key': 'SECRET-RUN-KEY-BYTES',
  'Library/Caches/pipx/.run-key.lock': '',
  'Library/Caches/pipx/not-a-run-env/pyvenv.cfg': 'x',
};

describe('Poetry cache', () => {
  it('offers the repository cache and the artifacts as one row, never the environments', async () => {
    const ctx = await context();
    await writeTree(ctx.home, POETRY);
    const report = await scan([poetryCache], ctx);
    expect(report.errors).toEqual([]);
    expect(report.findings.map((f) => [f.title, f.displayPath, f.list])).toEqual([
      ['Poetry package index cache', '~/Library/Caches/pypoetry/cache/repositories', 'review'],
      ['Poetry downloaded packages', '~/Library/Caches/pypoetry/artifacts', 'review'],
    ]);
    expect(new Set(report.findings.map((f) => f.group?.displayPath))).toEqual(new Set(['~/Library/Caches/pypoetry']));
    expect(report.findings[0]!.blockedBy).toEqual([]);
    expect(report.findings[0]!.facts.join(' ')).toMatch(/virtualenvs\) in the same folder are never offered/);
  });

  it('offers nothing when the folder holds only environments', async () => {
    const ctx = await context();
    await writeTree(ctx.home, {
      'Library/Caches/pypoetry/virtualenvs/app-AbCdEf12-py3.12/pyvenv.cfg': 'x',
      'Library/Caches/pypoetry/cache/repositories': null,
    });
    const report = await scan([poetryCache], ctx);
    expect(report.findings).toEqual([]);
    expect(report.nothingFound[0]?.message).toMatch(/no cache parts/);
  });

  it('waits while Poetry runs, and when processes cannot be listed', async () => {
    for (const processes of [[proc('/usr/bin/python3 /Users/x/.local/bin/poetry install')], [proc('/usr/bin/python3 -m poetry lock')], null]) {
      const ctx = await context({ processes });
      await writeTree(ctx.home, POETRY);
      const report = await scan([poetryCache], ctx);
      expect(report.findings[0]!.blockedBy).toHaveLength(1);
    }
  });

  it('follows POETRY_CACHE_DIR inside the home folder and still claims the default folder', async () => {
    const ctx = await context({}, {});
    await writeTree(ctx.home, {
      ...POETRY,
      'dev/poetry-cache/artifacts/aa/bb/cc/dd/x.whl': 1000,
      'dev/poetry-cache/virtualenvs/x/pyvenv.cfg': 'x',
    });
    const moved = { ...ctx, env: { POETRY_CACHE_DIR: path.join(ctx.home, 'dev/poetry-cache') } };
    const report = await scan([poetryCache], moved);
    expect(report.findings.map((f) => f.displayPath)).toEqual(['~/dev/poetry-cache/artifacts']);
    expect(report.findings[0]!.facts[0]).toMatch(/Location from POETRY_CACHE_DIR/);
    const claims = await poetryCache.claims!(moved);
    expect(claims).toEqual([path.join(ctx.home, 'Library/Caches/pypoetry'), path.join(ctx.home, 'dev/poetry-cache')]);
  });

  it('reads cache-dir from Poetry’s config.toml, and ignores one outside the home folder', async () => {
    const ctx = await context();
    await writeTree(ctx.home, {
      ...POETRY,
      'Library/Application Support/pypoetry/config.toml': 'cache-dir = "~/pc"\n[repositories.x]\nurl = "https://x"\n',
      'pc/artifacts/aa/x.whl': 1000,
    });
    const report = await scan([poetryCache], ctx);
    expect(report.findings.map((f) => f.displayPath)).toEqual(['~/pc/artifacts']);

    const outside = await context({}, { POETRY_CACHE_DIR: '/tmp/pypoetry' });
    await writeTree(outside.home, POETRY);
    const ignored = await scan([poetryCache], outside);
    expect(ignored.findings.map((f) => f.displayPath)).toHaveLength(2);
    expect(ignored.findings[0]!.facts.join(' ')).toMatch(/Ignored the location set in POETRY_CACHE_DIR: outside your home folder/);
  });

  it('reads cache-dir as TOML: quoted either way, with a comment after it, never from a table', async () => {
    for (const [config, expected] of [
      ['cache-dir = "~/pc" # moved off the system disk\n', ['~/pc/artifacts']],
      ['cache-dir = \'~/pc\'\n', ['~/pc/artifacts']],
      ['[repositories.x]\ncache-dir = "~/pc"\n', ['~/Library/Caches/pypoetry/artifacts', '~/Library/Caches/pypoetry/cache/repositories']],
    ] as const) {
      const ctx = await context();
      await writeTree(ctx.home, { ...POETRY, 'Library/Application Support/pypoetry/config.toml': config, 'pc/artifacts/aa/x.whl': 1000 });
      const report = await scan([poetryCache], ctx);
      expect(report.findings.map((f) => f.displayPath).sort(), config).toEqual(expected);
    }
  });

  it('never follows a symbolic link, for the folder or a folder on the way', async () => {
    const ctx = await context();
    const elsewhere = await makeTempDir('mac-cleaner-elsewhere-');
    await writeTree(elsewhere, { 'repositories/PyPI/a': 'x', 'artifacts/a/x.whl': 'x' });
    await writeTree(ctx.home, { 'Library/Caches/pypoetry/virtualenvs/x/pyvenv.cfg': 'x' });
    await symlink(elsewhere, path.join(ctx.home, 'Library/Caches/pypoetry/cache'));
    await symlink(path.join(elsewhere, 'artifacts'), path.join(ctx.home, 'Library/Caches/pypoetry/artifacts'));
    const report = await scan([poetryCache], ctx);
    expect(report.errors).toEqual([]);
    expect(report.findings).toEqual([]);

    const linked = await context();
    await writeTree(linked.home, { 'Library/Caches': null });
    await symlink(elsewhere, path.join(linked.home, 'Library/Caches/pypoetry'));
    expect((await scan([poetryCache], linked)).findings).toEqual([]);
  });

  it('leaves a folder of the same name without Poetry’s entries alone', async () => {
    const ctx = await context();
    await writeTree(ctx.home, { 'Library/Caches/pypoetry/notes.txt': 'x' });
    const report = await scan([poetryCache], ctx);
    expect(report.findings).toEqual([]);
  });
});

describe('Deno cache', () => {
  it('offers the module, package and compiled-code caches, never web storage or REPL history', async () => {
    const ctx = await context();
    await writeTree(ctx.home, { ...DENO, 'Library/Caches/deno/deps/https/x': 1000 });
    const report = await scan([denoCache], ctx);
    expect(report.errors).toEqual([]);
    expect(report.findings.map((f) => f.displayPath)).toEqual([
      '~/Library/Caches/deno/remote',
      '~/Library/Caches/deno/deps',
      '~/Library/Caches/deno/npm',
      '~/Library/Caches/deno/gen',
      '~/Library/Caches/deno/registries',
    ]);
    expect(report.findings.every((f) => f.list === 'review' && f.group?.title === 'Deno cache')).toBe(true);
    expect(report.findings.filter((f) => /location_data|deno_history/.test(f.path ?? ''))).toEqual([]);
    expect(JSON.stringify(report)).not.toMatch(/my-repl-history|my-local-storage|my-kv-data/);
  });

  it('offers nothing when the folder holds only web storage and REPL history', async () => {
    const ctx = await context();
    await writeTree(ctx.home, {
      'Library/Caches/deno/location_data/0123abcd/local_storage': 'x',
      'Library/Caches/deno/deno_history.txt': 'x',
    });
    const report = await scan([denoCache], ctx);
    expect(report.findings).toEqual([]);
  });

  it('waits while Deno runs (an editor’s language server too), and when processes cannot be listed', async () => {
    for (const processes of [[proc('/opt/homebrew/bin/deno lsp')], [proc('/Users/x/.deno/bin/deno')], null]) {
      const ctx = await context({ processes });
      await writeTree(ctx.home, DENO);
      const report = await scan([denoCache], ctx);
      expect(report.findings[0]!.blockedBy).toHaveLength(1);
    }
  });

  it('follows DENO_DIR inside the home folder, ignores it outside, and still claims the default folder', async () => {
    const ctx = await context();
    await writeTree(ctx.home, { ...DENO, 'deno-dir/npm/x/y.js': 1000, 'deno-dir/location_data/a/b': 'x' });
    const moved = { ...ctx, env: { DENO_DIR: '~/deno-dir' } };
    const report = await scan([denoCache], moved);
    expect(report.findings.map((f) => f.displayPath)).toEqual(['~/deno-dir/npm']);
    expect(await denoCache.claims!(moved)).toContain(path.join(ctx.home, 'Library/Caches/deno'));

    const outside = { ...ctx, env: { DENO_DIR: '/tmp/deno' } };
    const ignored = await scan([denoCache], outside);
    expect(ignored.findings[0]!.displayPath).toBe('~/Library/Caches/deno/remote');
    expect(ignored.findings[0]!.facts.join(' ')).toMatch(/Ignored the location set in DENO_DIR: outside your home folder/);
  });

  it('never follows a symbolic link in place of a cache folder', async () => {
    const ctx = await context();
    const elsewhere = await makeTempDir('mac-cleaner-elsewhere-');
    await writeTree(elsewhere, { 'x/y': 'x' });
    await writeTree(ctx.home, { 'Library/Caches/deno/location_data/a/b': 'x' });
    await symlink(elsewhere, path.join(ctx.home, 'Library/Caches/deno/npm'));
    const report = await scan([denoCache], ctx);
    expect(report.errors).toEqual([]);
    expect(report.findings).toEqual([]);
  });
});

describe('pipx run environments', () => {
  it('offers each run environment not in use as one row, never the key file or locks', async () => {
    const ctx = await context();
    await writeTree(ctx.home, PIPX);
    const report = await scan([pipxRunCache], ctx);
    expect(report.errors).toEqual([]);
    expect(report.findings.map((f) => [f.displayPath, f.list, f.group?.title])).toEqual([
      ['~/Library/Caches/pipx/0123456789abcde', 'review', 'pipx run environments'],
    ]);
    expect(report.findings[0]!.blockedBy).toEqual([]);
    expect(JSON.stringify(report)).not.toContain('SECRET-RUN-KEY-BYTES');
  });

  it('offers nothing when the folder holds only the key file and locks', async () => {
    const ctx = await context();
    await writeTree(ctx.home, { 'Library/Caches/pipx/.run-key': 'SECRET', 'Library/Caches/pipx/.run-key.lock': '' });
    const report = await scan([pipxRunCache], ctx);
    expect(report.findings).toEqual([]);
  });

  it('waits while pipx or a tool it started runs, and when processes cannot be listed', async () => {
    const home = await makeTempDir('mac-cleaner-home-');
    const tool = `${home}/Library/Caches/pipx/0123456789abcde/bin/python ${home}/Library/Caches/pipx/0123456789abcde/bin/black .`;
    for (const processes of [[proc('/usr/bin/python3 /Users/x/.local/bin/pipx run black')], [proc(tool)], null]) {
      const ctx = { ...(await context({ processes })), home };
      await writeTree(home, PIPX);
      const report = await scan([pipxRunCache], ctx);
      expect(report.findings[0]!.blockedBy).toHaveLength(1);
    }
  });

  it('never follows a symbolic link', async () => {
    const ctx = await context();
    const elsewhere = await makeTempDir('mac-cleaner-elsewhere-');
    await writeTree(elsewhere, { 'pyvenv.cfg': 'x' });
    await writeTree(ctx.home, { 'Library/Caches/pipx/.run-key': 'x' });
    await symlink(elsewhere, path.join(ctx.home, 'Library/Caches/pipx/0123456789abcde'));
    const report = await scan([pipxRunCache], ctx);
    expect(report.findings).toEqual([]);
  });
});
