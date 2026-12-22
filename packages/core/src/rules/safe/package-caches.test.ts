import { chmod } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { scan } from '../../scanner.ts';
import { proc } from '../../testing/fake-system.ts';
import type { FakeSystemOptions } from '../../testing/fake-system.ts';
import { writeTree } from '../../testing/fixture.ts';
import type { ScanContext } from '../types.ts';
import { homebrewDownloads } from './homebrew-downloads.ts';
import { npmCache } from './npm-cache.ts';
import { npxCache } from './npx-cache.ts';
import { pipCache } from './pip-cache.ts';
import { yarnClassicCache } from './yarn-classic-cache.ts';
import { testContext } from '../test-context.ts';

async function context(system: FakeSystemOptions = {}, env: Record<string, string> = {}): Promise<ScanContext> {
  return testContext(system, { env });
}

describe('npm cache', () => {
  it('finds ~/.npm/_cacache with its index', async () => {
    const ctx = await context();
    await writeTree(ctx.home, { '.npm/_cacache/index-v5/a': 'x', '.npm/_cacache/content-v2/b': 1000, '.npm/_logs/l': 'x' });
    const report = await scan([npmCache], ctx);
    expect(report.findings.map((f) => f.displayPath)).toEqual(['~/.npm/_cacache']);
    expect(report.findings[0]!.facts.join(' ')).toMatch(/index-v5/);
  });

  it('leaves a _cacache folder without npm markers alone', async () => {
    const ctx = await context();
    await writeTree(ctx.home, { '.npm/_cacache/my-files/a': 'x' });
    const report = await scan([npmCache], ctx);
    expect(report.findings).toEqual([]);
    expect(report.nothingFound).toHaveLength(1);
  });

  it('uses a cache location from ~/.npmrc, and reads nothing else from it', async () => {
    const ctx = await context();
    await writeTree(ctx.home, {
      '.npmrc': '//registry.example.com/:_authToken=SECRET-TOKEN\ncache=~/custom-npm\n',
      'custom-npm/_cacache/index-v5/a': 'x',
    });
    const report = await scan([npmCache], ctx);
    expect(report.findings.map((f) => f.displayPath)).toEqual(['~/custom-npm/_cacache']);
    expect(JSON.stringify(report)).not.toContain('SECRET-TOKEN');
  });

  it('ignores a configured location that is the home folder or outside it', async () => {
    for (const value of ['~', '/tmp/npm', '~/Documents']) {
      const ctx = await context({}, { npm_config_cache: value });
      await writeTree(ctx.home, { '.npm/_cacache/index-v5/a': 'x', 'Documents/_cacache/index-v5/a': 'x' });
      const report = await scan([npmCache], ctx);
      expect(report.findings.map((f) => f.displayPath), value).toEqual(['~/.npm/_cacache']);
      expect(report.findings[0]!.facts.join(' '), value).toMatch(/Ignored the location set in npm_config_cache/);
    }
  });

  it('reports nothing when npm was never used', async () => {
    const ctx = await context();
    const report = await scan([npmCache], ctx);
    expect(report.findings).toEqual([]);
  });
});

describe('npx cache', () => {
  it('finds ~/.npm/_npx and blocks it while npx runs', async () => {
    const ctx = await context({ processes: [proc('npm exec mcp-remote https://example.com')] });
    await writeTree(ctx.home, { '.npm/_npx/0989021c/package.json': '{}', '.npm/_npx/110f701c/package.json': '{}' });
    const report = await scan([npxCache], ctx);
    expect(report.findings).toHaveLength(1);
    expect(report.findings[0]!.facts.join(' ')).toMatch(/2 package sets/);
    expect(report.findings[0]!.blockedBy.join(' ')).toMatch(/npx is running/);
    // The command line (which may hold secrets) never reaches the report.
    expect(JSON.stringify(report)).not.toContain('mcp-remote');
  });

  it('is not blocked when no npx process runs', async () => {
    const ctx = await context({ processes: [proc('/usr/bin/node server.js')] });
    await writeTree(ctx.home, { '.npm/_npx/abc/package.json': '{}' });
    const report = await scan([npxCache], ctx);
    expect(report.findings[0]!.blockedBy).toEqual([]);
  });

  it('blocks when running processes cannot be listed', async () => {
    const ctx = await context({ processes: null });
    await writeTree(ctx.home, { '.npm/_npx/abc/package.json': '{}' });
    const report = await scan([npxCache], ctx);
    expect(report.findings[0]!.blockedBy.join(' ')).toMatch(/Could not check/);
  });
});

describe('pip, Yarn and Homebrew caches', () => {
  it('finds each cache by its markers', async () => {
    const ctx = await context();
    await writeTree(ctx.home, {
      'Library/Caches/pip/http-v2/a': 'x',
      'Library/Caches/Yarn/v6/npm-x/a': 'x',
      'Library/Caches/Homebrew/api/formula.json': '{}',
    });
    const report = await scan([pipCache, yarnClassicCache, homebrewDownloads], ctx);
    expect(report.findings.map((f) => f.displayPath).sort()).toEqual([
      '~/Library/Caches/Homebrew',
      '~/Library/Caches/Yarn',
      '~/Library/Caches/pip',
    ]);
  });

  it('blocks Homebrew while brew runs, its shell part or its Ruby part', async () => {
    for (const commandLine of [
      '/bin/bash /opt/homebrew/Library/Homebrew/brew.sh upgrade',
      '/opt/homebrew/Library/Homebrew/vendor/portable-ruby/current/bin/ruby -W1 --disable=gems,rubyopt /opt/homebrew/Library/Homebrew/brew.rb upgrade',
    ]) {
      const ctx = await context({ processes: [proc(commandLine)] });
      await writeTree(ctx.home, { 'Library/Caches/Homebrew/api/formula.json': '{}' });
      const report = await scan([homebrewDownloads], ctx);
      expect(report.findings[0]!.blockedBy.join(' '), commandLine).toMatch(/Homebrew is running/);
    }
  });

  it('does not treat other names containing "brew" as Homebrew', async () => {
    const ctx = await context({ processes: [proc('/Applications/Homebrewing.app/Contents/MacOS/Homebrewing')] });
    await writeTree(ctx.home, { 'Library/Caches/Homebrew/api/formula.json': '{}' });
    const report = await scan([homebrewDownloads], ctx);
    expect(report.findings[0]!.blockedBy).toEqual([]);
  });

  it('reports a cache folder it cannot read as not checked, never as missing', async () => {
    for (const locked of ['Library/Caches/pip', 'Library/Caches']) {
      const ctx = await context();
      await writeTree(ctx.home, { 'Library/Caches/pip/http-v2/a': 'x' });
      await chmod(path.join(ctx.home, locked), 0o000);
      try {
        const report = await scan([pipCache], ctx);
        expect(report.findings, locked).toEqual([]);
        expect(report.notChecked.map((n) => n.message), locked).toEqual(['The pip cache folder could not be read']);
      } finally {
        await chmod(path.join(ctx.home, locked), 0o755);
      }
    }
  });

  it('ignores a Yarn cache folder set to a non-cache folder', async () => {
    const ctx = await context({}, { YARN_CACHE_FOLDER: path.join('~', 'projects') });
    await writeTree(ctx.home, { 'projects/app/src/index.ts': 'x', 'Library/Caches/Yarn/v6/a': 'x' });
    const report = await scan([yarnClassicCache], ctx);
    expect(report.findings.map((f) => f.displayPath)).toEqual(['~/Library/Caches/Yarn']);
  });
});
