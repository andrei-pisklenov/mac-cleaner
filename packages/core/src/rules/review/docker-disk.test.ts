import { mkdir, symlink } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { scan } from '../../scanner.ts';
import type { FakeSystemOptions } from '../../testing/fake-system.ts';
import { makeTempDir, writeTree } from '../../testing/fixture.ts';
import { testContext } from '../test-context.ts';
import type { ScanContext } from '../types.ts';
import { leftoverContainers } from './app-leftovers.ts';
import { dockerDisk } from './docker-disk.ts';

const FOLDER = 'Library/Containers/com.docker.docker';
const RAW = `${FOLDER}/Data/vms/0/data/Docker.raw`;
const DF = [
  '{"Active":"8","Reclaimable":"14.06GB (34%)","Size":"40.45GB","TotalCount":"13","Type":"Images"}',
  '{"Active":"7","Reclaimable":"854.8MB (94%)","Size":"908.6MB","TotalCount":"10","Type":"Containers"}',
  '{"Active":"8","Reclaimable":"4.516GB (40%)","Size":"11.15GB","TotalCount":"13","Type":"Local Volumes"}',
  '{"Active":"0","Reclaimable":"0B","Size":"0B","TotalCount":"0","Type":"Build Cache"}',
];

/** A fake home; `host` and `df` (null: Docker does not answer) are what the docker command says. */
async function context(options: {
  host?: (home: string) => string;
  df?: string | null;
  installed?: boolean;
  system?: FakeSystemOptions;
} = {}): Promise<ScanContext> {
  const home = await makeTempDir('mac-cleaner-home-');
  const host = options.host?.(home) ?? `unix://${home}/.docker/run/docker.sock`;
  const df = options.df ?? null;
  if (options.installed !== false) {
    await writeTree(home, { 'Applications/Docker.app/Contents/Info.plist': 'x' });
  }
  return testContext({
    tool: (_candidates, args) => (args[0] === 'context'
      ? { exitCode: 0, stdout: host }
      : df === null ? { exitCode: 1, stdout: '' } : { exitCode: 0, stdout: df }),
    ...options.system,
  }, { home, appFolders: [path.join(home, 'Applications')] });
}

describe('Docker Desktop\'s disk', () => {
  it('shows its size while Docker is closed, with the next step, report only and in no total', async () => {
    const ctx = await context();
    await writeTree(ctx.home, { [RAW]: 50_000 });
    const report = await scan([dockerDisk], ctx);
    expect(report.findings).toHaveLength(1);
    const item = report.findings[0]!;
    expect(item.displayPath).toBe(`~/${FOLDER}`);
    expect(item.bytes).toBeGreaterThanOrEqual(50_000);
    expect(item.countedElsewhere).toBe(true);
    expect(item.list).toBe('review');
    expect(item.action).toEqual({ kind: 'report', command: 'docker system df -v' });
    expect(item.facts.join(' ')).toMatch(/not running.*open Docker and scan again/);
    expect(item.warnings.join(' ')).toMatch(/only copy of a database.*Docker\.raw/);
  });

  it('lists what is inside when Docker Desktop\'s own engine answers', async () => {
    const ctx = await context({ df: DF.join('\n') });
    await writeTree(ctx.home, { [RAW]: 1000 });
    const facts = (await scan([dockerDisk], ctx)).findings[0]!.facts;
    expect(facts.slice(0, 4)).toEqual([
      'Images: 40.5 GB, 13 in total, 8 in use',
      'Containers: 909 MB, 10 in total, 7 in use',
      'Volumes: 11.2 GB, 13 in total, 8 in use',
      'Build cache: 0 bytes, 0 in total, 0 in use',
    ]);
  });

  it('knows Docker Desktop\'s socket through a link', async () => {
    const ctx = await context({ host: (home) => `unix://${home}/link.sock`, df: DF[0]! });
    await writeTree(ctx.home, { [RAW]: 1000, '.docker/run/docker.sock': 'x' });
    await symlink(path.join(ctx.home, '.docker/run/docker.sock'), path.join(ctx.home, 'link.sock'));
    // A kind Docker does not report is left out.
    expect((await scan([dockerDisk], ctx)).findings[0]!.facts[0]).toMatch(/^Images: /);
    expect((await scan([dockerDisk], ctx)).findings[0]!.facts).toHaveLength(2);
  });

  it('never shows another engine\'s numbers, local or remote', async () => {
    for (const host of [(home: string) => `unix://${home}/.colima/default/docker.sock`, () => 'ssh://me@build-host']) {
      const ctx = await context({ host, df: DF.join('\n') });
      await writeTree(ctx.home, { [RAW]: 1000 });
      const facts = (await scan([dockerDisk], ctx)).findings[0]!.facts;
      expect(facts).toHaveLength(1);
      expect(facts[0]).toMatch(/not read.*another (engine|machine)/);
      expect(facts[0]).not.toContain('build-host');
    }
  });

  it('finds nothing without the folder, and never follows a link in its place', async () => {
    const without = await context();
    expect((await scan([dockerDisk], without)).findings).toEqual([]);

    const linked = await context();
    const elsewhere = await makeTempDir('mac-cleaner-elsewhere-');
    await writeTree(elsewhere, { 'Data/x': 1000 });
    await mkdir(path.join(linked.home, 'Library/Containers'), { recursive: true });
    await symlink(elsewhere, path.join(linked.home, FOLDER));
    expect((await scan([dockerDisk], linked)).findings).toEqual([]);
  });

  it('leaves the folder of an uninstalled Docker Desktop to the leftovers rule, which gives the same warning', async () => {
    const ctx = await context({ installed: false });
    await writeTree(ctx.home, { [RAW]: 1000, 'Library/Containers/com.example.gone/Data/x': 1000 });
    const later = { ...ctx, now: new Date(Date.now() + 60 * 86_400_000) };
    const report = await scan([dockerDisk, leftoverContainers], later);
    expect(report.findings.every((f) => f.ruleId === 'app-leftovers/containers')).toBe(true);
    const warned = report.findings.filter((f) => f.warnings.join(' ').includes('only copy of a database'));
    expect(report.findings).toHaveLength(2);
    expect(warned.map((f) => f.displayPath)).toEqual([`~/${FOLDER}`]);
  });

  it('counts Docker Desktop as installed when Spotlight finds it elsewhere or cannot say', async () => {
    for (const apps of [{ 'com.docker.docker': ['/Volumes/Apps/Docker.app'] }, null]) {
      const ctx = await context({ installed: false, system: { apps } });
      await writeTree(ctx.home, { [RAW]: 1000 });
      expect((await scan([dockerDisk], ctx)).findings).toHaveLength(1);
    }
  });
});
