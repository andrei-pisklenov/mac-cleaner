import { rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { dockerBuildCache } from '../rules/safe/docker-build-cache.ts';
import { pnpmStore } from '../rules/safe/pnpm-store.ts';
import { uvCache } from '../rules/safe/uv-cache.ts';
import type { ListName, Rule, ScanContext } from '../rules/types.ts';
import { scan } from '../scanner.ts';
import { fakeSystem } from '../testing/fake-system.ts';
import type { FakeSystemOptions } from '../testing/fake-system.ts';
import { makeTempDir, writeTree } from '../testing/fixture.ts';
import { removeFindings } from './guard.ts';
import { actionLogFile } from './journal.ts';
import { logEvents } from './test-fixture.ts';

const LOCAL_DOCKER = 'unix:///Users/someone/.docker/run/docker.sock';

describe('tool commands', () => {
  function commandRule(list: ListName, tool = 'docker'): Rule {
    return {
      id: `test/command-${list}`,
      version: 1,
      list,
      title: 'Build cache',
      why: 'w',
      after: 'a',
      action: { kind: 'command', tool: [tool], args: ['builder', 'prune', '--all', '--force'], permanent: true },
      sources: [],
      evidence: 'e',
      roots: () => [],
      find: () => Promise.resolve({
        status: 'found',
        candidates: [{ key: 'build-cache', bytes: 2_000_000_000, dockerHost: LOCAL_DOCKER, facts: [], blockedBy: [] }],
      }),
    };
  }

  async function setup(list: ListName = 'safe', tool = 'docker', exitCode = 0) {
    const home = await makeTempDir('mac-cleaner-home-');
    const calls: string[][] = [];
    const ctx = (system: FakeSystemOptions = {}): ScanContext => ({
      home,
      env: {},
      uid: process.getuid?.() ?? 0,
      system: fakeSystem({
        tool: (_candidates, args) => {
          calls.push([...args]);
          return { exitCode, stdout: 'ID\tRECLAIMABLE\nabc\ttrue\nTotal:\t1.5GB\n' };
        },
        ...system,
      }),
      now: new Date('2026-11-27T12:00:00Z'),
    });
    const rule = commandRule(list, tool);
    const report = await scan([rule], ctx());
    return { home, ctx, rule, report, calls, id: report.findings[0]!.id };
  }

  it('never runs without being named in runCommands, whatever the mode', async () => {
    const t = await setup();
    for (const mode of ['quarantine', 'permanent'] as const) {
      const env = { ctx: t.ctx(), rules: [t.rule], report: t.report };
      const result = await removeFindings(env, { findingIds: [t.id], mode });
      expect(result.items[0]).toEqual(expect.objectContaining({ status: 'skipped', reason: expect.stringMatching(/on its own/) as unknown }));
    }
    expect(t.calls).toEqual([]);
  });

  it('runs the rule\'s own command and reports what the tool freed', async () => {
    const t = await setup();
    // A tampered report cannot change the command: it comes from the rule.
    const report = { ...t.report, findings: t.report.findings.map((f) => ({ ...f, action: { ...f.action, args: ['system', 'prune', '--volumes'] } })) };
    const result = await removeFindings(
      { ctx: t.ctx(), rules: [t.rule], report: report },
      { findingIds: [t.id], mode: 'quarantine', runCommands: [t.id] },
    );
    expect(result.items).toEqual([expect.objectContaining({ status: 'deleted', bytes: 1_500_000_000 })]);
    expect(t.calls).toEqual([['--host', LOCAL_DOCKER, 'builder', 'prune', '--all', '--force']]);
    expect(await logEvents(t.home)).toEqual(['request', 'command']);
  });

  it('refuses Review commands and tools that are not on the list', async () => {
    for (const [list, tool] of [['review', 'docker'], ['safe', 'rm']] as const) {
      const t = await setup(list, tool);
      const result = await removeFindings({ ctx: t.ctx(), rules: [t.rule], report: t.report }, { findingIds: [t.id], mode: 'quarantine', runCommands: [t.id] });
      expect(result.items[0]!.status).toBe('skipped');
      expect(t.calls).toEqual([]);
    }
  });

  it('runs docker only against the local engine its re-check asked, even when the context changes before the run', async () => {
    const home = await makeTempDir('mac-cleaner-home-');
    const calls: string[][] = [];
    const DF = '{"Active":"0","Reclaimable":"1.5GB","Size":"3GB","TotalCount":"9","Type":"Build Cache"}';
    // The scan and the re-check see the local socket; any later question would get another machine.
    let endpoint = LOCAL_DOCKER;
    const ctx = (): ScanContext => ({
      home,
      env: {},
      uid: process.getuid?.() ?? 0,
      system: fakeSystem({
        tool: (_candidates, args) => {
          calls.push([...args]);
          if (args[0] === 'context') {
            const now = endpoint;
            if (calls.filter((c) => c[0] === 'context').length === 2) {
              endpoint = 'ssh://builder@build-host';
            }
            return { exitCode: 0, stdout: `${now}\n` };
          }
          return { exitCode: 0, stdout: args.includes('df') ? DF : 'Total:\t1.5GB\n' };
        },
      }),
      now: new Date('2026-11-27T12:00:00Z'),
    });
    const report = await scan([dockerBuildCache], ctx());
    const id = report.findings[0]!.id;
    const result = await removeFindings(
      { ctx: ctx(), rules: [dockerBuildCache], report },
      { findingIds: [id], mode: 'permanent', runCommands: [id] },
    );
    expect(result.items).toEqual([expect.objectContaining({ status: 'deleted', bytes: 1_500_000_000 })]);
    expect(calls.at(-1)).toEqual(['--host', LOCAL_DOCKER, 'builder', 'prune', '--all', '--force']);
    expect(calls.filter((c) => c[0] === 'context')).toHaveLength(2);
    // The log names the rule's command, not the socket in the home folder.
    expect(await readFile(actionLogFile(home), 'utf8')).not.toContain('docker.sock');
  });

  it('never runs a docker command whose re-check named no local engine', async () => {
    const t = await setup();
    for (const dockerHost of [undefined, 'ssh://builder@build-host', 'unix://']) {
      const rule: Rule = {
        ...t.rule,
        find: () => Promise.resolve({
          status: 'found',
          candidates: [{ key: 'build-cache', bytes: 1, ...(dockerHost === undefined ? {} : { dockerHost }), facts: [], blockedBy: [] }],
        }),
      };
      const result = await removeFindings({ ctx: t.ctx(), rules: [rule], report: t.report }, { findingIds: [t.id], mode: 'quarantine', runCommands: [t.id] });
      expect(result.items[0], String(dockerHost)).toEqual(expect.objectContaining({ status: 'skipped', reason: 'Could not confirm that Docker runs on this Mac; nothing was run' }));
    }
    expect(t.calls).toEqual([]);
  });

  it('reports a tool that did not finish as failed', async () => {
    const t = await setup('safe', 'docker', 1);
    const result = await removeFindings({ ctx: t.ctx(), rules: [t.rule], report: t.report }, { findingIds: [t.id], mode: 'quarantine', runCommands: [t.id] });
    expect(result.items[0]).toEqual(expect.objectContaining({ status: 'failed', bytes: 0 }));
  });

  describe('uv and pnpm, which report no total', () => {
    async function uvSetup(cacheDir: (home: string) => string) {
      const home = await makeTempDir('mac-cleaner-home-');
      await writeTree(home, { '.cache/uv/wheels-v5/a.whl': 300_000, '.cache/uv/wheels-v5/b.whl': 100_000 });
      const calls: string[][] = [];
      let reported = cacheDir(home);
      const ctx = (): ScanContext => ({
        home,
        env: {},
        uid: process.getuid?.() ?? 0,
        system: fakeSystem({
          tool: (_candidates, args) => {
            calls.push([...args]);
            if (args.join(' ') === 'cache clean') {
              // What uv does: it empties its cache folder.
              rmSync(path.join(home, '.cache', 'uv', 'wheels-v5', 'a.whl'));
            }
            return { exitCode: 0, stdout: `${reported}\n` };
          },
        }),
        now: new Date('2026-11-27T12:00:00Z'),
      });
      const report = await scan([uvCache], ctx());
      const moveTo = (to: string): void => {
        reported = to;
      };
      return { home, ctx, report, calls, moveTo };
    }

    it('measures the folder before and after the command and reports the difference as freed', async () => {
      const t = await uvSetup((home) => path.join(home, '.cache', 'uv'));
      const id = t.report.findings[0]!.id;
      const result = await removeFindings({ ctx: t.ctx(), rules: [uvCache], report: t.report }, { findingIds: [id], mode: 'permanent', runCommands: [id] });
      expect(result.items[0]).toEqual(expect.objectContaining({ status: 'deleted', detail: expect.stringMatching(/measured before and after/) as unknown }));
      expect(result.items[0]!.bytes).toBeGreaterThanOrEqual(300_000);
      expect(result.items[0]!.bytes).toBeLessThan(400_000);
      expect(t.calls).toEqual([['cache', 'dir'], ['cache', 'dir'], ['cache', 'clean']]);
    });

    it('does not run when the tool now reports a folder outside the home folder', async () => {
      const t = await uvSetup((home) => path.join(home, '.cache', 'uv'));
      const outside = await makeTempDir('mac-cleaner-outside-');
      t.moveTo(outside);
      const id = t.report.findings[0]!.id;
      const result = await removeFindings({ ctx: t.ctx(), rules: [uvCache], report: t.report }, { findingIds: [id], mode: 'permanent', runCommands: [id] });
      expect(result.items[0]).toEqual(expect.objectContaining({ status: 'skipped', reason: expect.stringMatching(/outside your home folder/) as unknown }));
      expect(t.calls.some((c) => c.join(' ') === 'cache clean')).toBe(false);
    });

    it('runs pnpm\'s prune from the tool list, never another command', async () => {
      const home = await makeTempDir('mac-cleaner-home-');
      await writeTree(home, { 'Library/pnpm/store/v10/files/a': 1000 });
      const calls: string[][] = [];
      const ctx = (): ScanContext => ({
        home,
        env: {},
        uid: process.getuid?.() ?? 0,
        system: fakeSystem({
          tool: (_c, args) => {
            calls.push([...args]);
            return { exitCode: 0, stdout: path.join(home, 'Library', 'pnpm', 'store', 'v10') };
          },
        }),
        now: new Date('2026-11-27T12:00:00Z'),
      });
      const report = await scan([pnpmStore], ctx());
      const id = report.findings[0]!.id;
      const result = await removeFindings({ ctx: ctx(), rules: [pnpmStore], report }, { findingIds: [id], mode: 'permanent', runCommands: [id] });
      expect(result.items[0]).toEqual(expect.objectContaining({ status: 'deleted', bytes: 0 }));
      expect(calls.at(-1)).toEqual(['store', 'prune']);
    });
  });
});
