// Test helpers for the CLI: a fake home in the temp folder, small test rules whose candidates the
// test controls, and a removal fake that records calls and never touches a file.
import path from 'node:path';

import { readExclusions } from '@mac-cleaner/core';
import type { Rule, ScanContext } from '@mac-cleaner/core';
import { fakeSystem, makeTempDir, writeTree } from '@mac-cleaner/core/testing';

import type { CliEnv } from '../env.ts';
import type { RemovalPort, RemovalRequest } from '../removal-port.ts';
import type { Thresholds } from '../thresholds.ts';

/** What the test rules find. Change it between commands to simulate a changed disk. */
interface FakeDisk {
  /** Folders below ~/cache offered by the Safe test rule. */
  caches: string[];
  /** Cache names that wait (as if their app were running). */
  busy: Set<string>;
  /** Bumped to simulate a changed rule. */
  cacheRuleVersion: number;
  notCheckedMessage: string | null;
  /** Files programs have open (relative to home), as lsof would list them; null: lsof failed. */
  openFiles: string[] | null;
}

function testRules(disk: FakeDisk): Rule[] {
  const base = { why: 'w', after: 'a', sources: [], evidence: 'e' };
  return [
    {
      ...base,
      id: 'test/cache',
      get version() {
        return disk.cacheRuleVersion;
      },
      list: 'safe',
      title: 'Test cache',
      action: { kind: 'quarantine' },
      roots: (ctx) => [path.join(ctx.home, 'cache')],
      find: (ctx) => Promise.resolve({
        status: 'found',
        candidates: disk.caches.map((name) => ({
          key: `cache/${name}`,
          title: `Cache ${name}`,
          path: path.join(ctx.home, 'cache', name),
          facts: [`checked ${path.join(ctx.home, 'cache', name)}`],
          blockedBy: disk.busy.has(name) ? [`App ${name} is running; quit it first`] : [],
        })),
      }),
    },
    {
      ...base,
      id: 'test/tool',
      version: 1,
      list: 'safe',
      title: 'Tool build cache',
      action: { kind: 'command', tool: ['tool'], args: ['prune'], permanent: true },
      roots: () => [],
      find: () => Promise.resolve({
        status: 'found',
        candidates: [{ key: 'build-cache', bytes: 5_000_000_000, facts: [], blockedBy: [] }],
      }),
    },
    {
      ...base,
      id: 'test/unreadable',
      version: 1,
      list: 'safe',
      title: 'Unreadable',
      action: { kind: 'quarantine' },
      roots: () => [],
      find: (ctx) => Promise.resolve(disk.notCheckedMessage === null
        ? { status: 'none', reason: 'nothing' }
        : { status: 'not-checked', reason: disk.notCheckedMessage.replace('HOME', ctx.home) }),
    },
    {
      ...base,
      id: 'test/review',
      version: 1,
      list: 'review',
      title: 'Old thing',
      action: { kind: 'quarantine' },
      roots: (ctx) => [path.join(ctx.home, 'old')],
      find: (ctx) => Promise.resolve({
        status: 'found',
        candidates: [{ key: 'old/thing', path: path.join(ctx.home, 'old', 'thing'), facts: [], blockedBy: [] }],
      }),
    },
    {
      ...base,
      id: 'test/docker',
      version: 1,
      list: 'review',
      title: 'Docker images',
      action: { kind: 'report', command: 'docker image prune' },
      roots: () => [],
      find: () => Promise.resolve({
        status: 'found',
        candidates: [{ key: 'images', bytes: 7_000_000_000, facts: [], blockedBy: [] }],
      }),
    },
  ];
}

/**
 * A custom rule (written on this Mac, Needs review only) that finds ~/mine/thing. Add it to
 * `env.rules`, and write the folder with writeTree, when a test needs a custom item.
 */
export function customReviewRule(): Rule {
  return {
    why: 'w',
    after: 'a',
    sources: [],
    evidence: 'e',
    id: 'custom/mine',
    version: 1,
    origin: 'custom',
    list: 'review',
    title: 'Mine',
    action: { kind: 'quarantine' },
    roots: (ctx) => [path.join(ctx.home, 'mine')],
    find: (ctx) => Promise.resolve({
      status: 'found',
      candidates: [{ key: 'mine/thing', path: path.join(ctx.home, 'mine', 'thing'), facts: [], blockedBy: [] }],
    }),
  };
}

interface RecordingRemoval extends RemovalPort {
  requests: RemovalRequest[];
  restores: { runId: string; itemIds: readonly string[] }[];
}

/** A removal module that moves nothing and reports every requested item as moved. */
function recordingRemoval(): RecordingRemoval {
  const port: RecordingRemoval = {
    requests: [],
    restores: [],
    purgeExpired: () => Promise.resolve({ purged: [], skipped: [] }),
    removeFindings: (request) => {
      port.requests.push(request);
      const items = request.ids.map((id) => {
        const finding = request.report.findings.find((f) => f.id === id);
        // Absolute on purpose: the CLI must scrub it before printing.
        return { id, displayPath: finding?.path ?? id, bytes: finding?.bytes ?? 0 };
      });
      const permanent = request.mode === 'permanent';
      return Promise.resolve({
        runId: 'run-1',
        moved: permanent ? [] : items,
        deleted: permanent ? items : [],
        skipped: [],
      });
    },
    listQuarantine: (ctx) => Promise.resolve({
      runs: [{
        runId: 'run-1',
        createdAt: '2026-11-27T10:00:00.000Z',
        purgeAfter: '2026-12-27T10:00:00.000Z',
        mode: 'quarantine',
        items: [{
          id: 'test/cache:cache/a',
          n: 1,
          title: 'Cache a',
          displayPath: path.join(ctx.home, 'cache/a'),
          bytes: 1000,
          state: 'moved',
        }],
      }],
      unrecorded: [],
    }),
    restore: (ctx, runId, itemIds) => {
      port.restores.push({ runId, itemIds });
      return Promise.resolve({
        restored: [{ id: 'test/cache:cache/a', displayPath: path.join(ctx.home, 'cache/a'), bytes: 1000 }],
        replaced: [],
        skipped: [],
      });
    },
  };
  return port;
}

export interface TestCli {
  env: CliEnv;
  home: string;
  disk: FakeDisk;
  removal: RecordingRemoval;
  stdout: string[];
  stderr: string[];
  /** Moves the clock the CLI sees. */
  advance: (ms: number) => void;
  /** The thresholds of every scan context the CLI asked for, in order. */
  contexts: (Thresholds | null)[];
  output: () => string;
}

export async function testCli(): Promise<TestCli> {
  const home = await makeTempDir('mac-cleaner-cli-home-');
  await writeTree(home, {
    'cache/a/data.bin': 2_000_000,
    'cache/b/data.bin': 1_000_000,
    'cache/c/data.bin': 500_000,
    'old/thing/data.bin': 3_000_000,
  });
  const disk: FakeDisk = {
    caches: ['a', 'b', 'c'],
    busy: new Set(['c']),
    cacheRuleVersion: 1,
    notCheckedMessage: null,
    openFiles: [],
  };
  const removal = recordingRemoval();
  const stdout: string[] = [];
  const stderr: string[] = [];
  let now = new Date('2026-11-27T12:00:00.000Z').getTime();
  const uid = process.getuid?.() ?? 0;
  const contexts: (Thresholds | null)[] = [];
  const env: CliEnv = {
    home,
    uid,
    now: () => new Date(now),
    scanContext: (thresholds?: Thresholds): ScanContext => {
      contexts.push(thresholds ?? null);
      return {
        home,
        env: {},
        uid,
        system: fakeSystem({
          openFiles: disk.openFiles === null ? null : disk.openFiles.map((p) => path.join(home, p)),
        }),
        now: new Date(now),
        ...thresholds,
      };
    },
    rules: testRules(disk),
    rulesVersion: 3,
    listApps: () => Promise.resolve([]),
    exclusions: () => readExclusions(home),
    removal,
    cli: 'yarn mac-cleaner',
    out: (text) => stdout.push(text),
    err: (text) => stderr.push(text),
  };
  return {
    env,
    home,
    disk,
    removal,
    stdout,
    stderr,
    contexts,
    advance: (ms) => {
      now += ms;
    },
    output: () => [...stdout, ...stderr].join('\n'),
  };
}
