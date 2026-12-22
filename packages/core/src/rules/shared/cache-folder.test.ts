// Constitution II's negative cases for every rule built with cacheFolderRule, Safe and Needs
// review alike: the owner running (and processes that cannot be listed), a configured location
// outside the home folder or without the tool's entries, and a symbolic link in place of the cache.
import path from 'node:path';
import { mkdir, symlink } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

import { scan } from '../../scanner.ts';
import { proc } from '../../testing/fake-system.ts';
import type { FakeSystemOptions } from '../../testing/fake-system.ts';
import { makeTempDir, writeTree } from '../../testing/fixture.ts';
import { gradleCaches } from '../review/gradle-caches.ts';
import { mavenRepository } from '../review/maven-repository.ts';
import { yarnBerryCache } from '../review/yarn-berry-cache.ts';
import { homebrewDownloads } from '../safe/homebrew-downloads.ts';
import { jsiiCache } from '../safe/jsii-cache.ts';
import { npmCache } from '../safe/npm-cache.ts';
import { pipCache } from '../safe/pip-cache.ts';
import { yarnClassicCache } from '../safe/yarn-classic-cache.ts';
import { testContext } from '../test-context.ts';
import type { Rule, ScanContext } from '../types.ts';

interface Row {
  rule: Rule;
  /** The cache with one entry, relative to the home folder; its first key's folder is offered. */
  file: string;
  /** The folder offered, relative to the home folder. */
  target: string;
  /** A command line of the tool at work; none for npm, which never waits (evidence section 1). */
  running: string | null;
  /** The environment variable that moves the cache, and the folder it names relative to `target`. */
  env?: { name: string; up: number };
}

const ROWS: Row[] = [
  { rule: npmCache, file: '.npm/_cacache/index-v5/a', target: '.npm/_cacache', running: null, env: { name: 'npm_config_cache', up: 1 } },
  {
    rule: pipCache,
    file: 'Library/Caches/pip/http-v2/a',
    target: 'Library/Caches/pip',
    running: '/opt/homebrew/bin/python3 -m pip install requests',
    env: { name: 'PIP_CACHE_DIR', up: 0 },
  },
  {
    rule: yarnClassicCache,
    file: 'Library/Caches/Yarn/v6/npm-x/a',
    target: 'Library/Caches/Yarn',
    running: '/usr/local/bin/node /usr/local/lib/node_modules/yarn/bin/yarn.js install',
    env: { name: 'YARN_CACHE_FOLDER', up: 0 },
  },
  {
    rule: homebrewDownloads,
    file: 'Library/Caches/Homebrew/api/formula.json',
    target: 'Library/Caches/Homebrew',
    running: '/bin/bash /opt/homebrew/Library/Homebrew/brew.sh install wget',
    env: { name: 'HOMEBREW_CACHE', up: 0 },
  },
  {
    rule: jsiiCache,
    file: 'Library/Caches/com.amazonaws.jsii/package-cache/a',
    target: 'Library/Caches/com.amazonaws.jsii',
    running: '/usr/local/bin/node /work/app/node_modules/@jsii/runtime/bin/jsii-runtime.js',
  },
  {
    rule: mavenRepository,
    file: '.m2/repository/org/example/a.jar',
    target: '.m2/repository',
    running: '/usr/bin/java -classpath /opt/maven/boot/plexus-classworlds-2.8.0.jar org.codehaus.classworlds.Launcher package',
  },
  {
    rule: gradleCaches,
    file: '.gradle/caches/modules-2/a',
    target: '.gradle/caches',
    running: '/usr/bin/java -cp /x/gradle-daemon-main.jar org.gradle.launcher.daemon.bootstrap.GradleDaemon 8.10',
    env: { name: 'GRADLE_USER_HOME', up: 1 },
  },
  {
    rule: yarnBerryCache,
    file: '.yarn/berry/cache/lodash-npm-4.17.21.zip',
    target: '.yarn/berry/cache',
    running: '/usr/local/bin/node /work/app/.yarn/releases/yarn-4.5.0.cjs install',
  },
];

async function home(row: Row, system: FakeSystemOptions = {}, env: Record<string, string> = {}): Promise<ScanContext> {
  const ctx = await testContext(system, { env });
  await writeTree(ctx.home, { [row.file]: 'x' });
  return ctx;
}

describe.each(ROWS.map((row) => [row.rule.id, row] as const))('%s', (_id, row) => {
  const shown = `~/${row.target}`;

  it('offers the cache, and waits while its tool runs or when processes cannot be listed', async () => {
    const idle = await scan([row.rule], await home(row));
    expect(idle.findings.map((f) => [f.displayPath, f.blockedBy])).toEqual([[shown, []]]);
    if (row.running === null) {
      return;
    }
    const running = await scan([row.rule], await home(row, { processes: [proc(row.running)] }));
    expect(running.findings[0]?.blockedBy.join(' ')).toMatch(/is running/);
    const unknown = await scan([row.rule], await home(row, { processes: null }));
    expect(unknown.findings[0]?.blockedBy.join(' ')).toMatch(/Could not check/);
  });

  it('never offers a symbolic link in place of the cache', async () => {
    const ctx = await testContext();
    const elsewhere = await makeTempDir('mac-cleaner-link-target-');
    await writeTree(elsewhere, { [path.relative(row.target, row.file)]: 'x' });
    await mkdir(path.join(ctx.home, path.dirname(row.target)), { recursive: true });
    await symlink(elsewhere, path.join(ctx.home, row.target));
    const report = await scan([row.rule], ctx);
    expect(report.findings).toEqual([]);
  });

  const env = row.env;
  if (env === undefined) {
    return; // No variable moves this cache.
  }

  it('ignores a configured location outside the home folder or without the tool\'s entries', async () => {
    const { name } = env;
    for (const value of ['/tmp/elsewhere-cache', '~/projects']) {
      const ctx = await home(row, {}, { [name]: value });
      await writeTree(ctx.home, { 'projects/app/src/index.ts': 'x' });
      const report = await scan([row.rule], ctx);
      expect(report.findings.map((f) => f.displayPath), value).toEqual([shown]);
      expect(report.findings[0]?.facts.join(' '), value).toMatch(new RegExp(`Ignored the location set in ${name}`));
    }
  });

  it('follows a configured location inside the home folder that holds the tool\'s entries', async () => {
    const { name, up } = env;
    const ctx = await testContext({}, {});
    // The same layout below ~/elsewhere: the variable names the cache, or the folder `up` levels above it.
    const below = row.file.split('/').slice(row.target.split('/').length - up).join('/');
    await writeTree(ctx.home, { [`elsewhere/${below}`]: 'x' });
    const configured = { ...ctx, env: { [name]: path.join(ctx.home, 'elsewhere') } };
    const report = await scan([row.rule], configured);
    const expected = path.join('~/elsewhere', ...row.target.split('/').slice(row.target.split('/').length - up));
    expect(report.findings.map((f) => f.displayPath)).toEqual([expected]);
  });
});

describe('pip cache', () => {
  it('reads cache-dir from pip.conf, and ignores one outside the home folder', async () => {
    const ctx = await testContext();
    await writeTree(ctx.home, {
      'Library/Application Support/pip/pip.conf': '[global]\ncache-dir = ~/pip-cache\n',
      'pip-cache/http-v2/a': 'x',
    });
    expect((await scan([pipCache], ctx)).findings.map((f) => f.displayPath)).toEqual(['~/pip-cache']);
    const outside = await testContext();
    await writeTree(outside.home, {
      'Library/Application Support/pip/pip.conf': '[global]\ncache-dir = /tmp/pip-cache\n',
      'Library/Caches/pip/http-v2/a': 'x',
    });
    const report = await scan([pipCache], outside);
    expect(report.findings.map((f) => f.displayPath)).toEqual(['~/Library/Caches/pip']);
    expect(report.findings[0]?.facts.join(' ')).toMatch(/Ignored the location set in .*pip\.conf: outside your home folder/);
  });
});
