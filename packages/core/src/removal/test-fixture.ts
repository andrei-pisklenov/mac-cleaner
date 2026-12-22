// The shared fake home of the removal tests: one cache folder that a test rule offers, scanned once.
import { chmod, lstat, mkdir, readFile, utimes } from 'node:fs/promises';
import path from 'node:path';

import type { ListName, Rule, ScanContext } from '../rules/types.ts';
import { scan } from '../scanner.ts';
import type { ScanReport } from '../scanner.ts';
import { fakeSystem } from '../testing/fake-system.ts';
import type { FakeSystemOptions } from '../testing/fake-system.ts';
import { makeTempDir, writeTree } from '../testing/fixture.ts';
import { actionLogFile, realIo, runDir, storedPath, writeManifest } from './journal.ts';
import type { Manifest, ManifestItem } from './journal.ts';

/** A test rule offering ~/cache/tool, as a real rule would, with switchable waiting. */
export function testRule(list: ListName, state: { waits?: string } = {}): Rule {
  return {
    id: `test/${list}`,
    version: 1,
    list,
    title: `Tool cache (${list})`,
    why: 'w',
    after: 'a',
    ...(list === 'review' ? { risk: 'You accept something' } : {}),
    action: { kind: 'quarantine' },
    sources: [],
    evidence: 'e',
    roots: (ctx) => [path.join(ctx.home, 'cache')],
    find: (ctx) => Promise.resolve({
      status: 'found',
      candidates: [{
        key: 'tool',
        path: path.join(ctx.home, 'cache', 'tool'),
        facts: [],
        blockedBy: state.waits === undefined ? [] : [state.waits],
      }],
    }),
  };
}

export interface Fixture {
  home: string;
  ctx: (system?: FakeSystemOptions) => ScanContext;
  report: ScanReport;
  rule: Rule;
  state: { waits?: string };
  target: string;
}

export async function fixture(list: ListName = 'safe'): Promise<Fixture> {
  const home = await makeTempDir('mac-cleaner-home-');
  await writeTree(home, {
    'cache/tool/a.bin': 10_000,
    'cache/tool/sub/b.txt': 'hello',
    'cache/keep.txt': 'not part of the finding',
  });
  const old = new Date('2026-01-01T00:00:00Z');
  for (const p of ['cache/tool/a.bin', 'cache/tool/sub/b.txt', 'cache/tool/sub', 'cache/tool']) {
    await utimes(path.join(home, p), old, old);
  }
  await chmod(path.join(home, 'cache/tool/a.bin'), 0o640);
  const state: { waits?: string } = {};
  const rule = testRule(list, state);
  const ctx = (system: FakeSystemOptions = {}): ScanContext => ({
    home,
    env: {},
    uid: process.getuid?.() ?? 0,
    system: fakeSystem(system),
    now: new Date('2026-11-27T12:00:00Z'),
  });
  const report = await scan([rule], ctx());
  return { home, ctx, report, rule, state, target: path.join(home, 'cache', 'tool') };
}

/**
 * A scan context whose open-files snapshot first runs `hook`. The snapshot is the last step
 * before the moves, after the slow re-checks, so the hook stands for a change in that instant.
 */
export function ctxBeforeMove(f: Fixture, hook: () => Promise<void>): ScanContext {
  const ctx = f.ctx();
  return {
    ...ctx,
    system: {
      ...ctx.system,
      openFiles: async () => {
        await hook();
        return [];
      },
    },
  };
}

export const exists = (p: string): Promise<boolean> => lstat(p).then(() => true, () => false);

export async function logEvents(home: string): Promise<string[]> {
  const text = await readFile(actionLogFile(home), 'utf8').catch(() => '');
  return text.trim().split('\n').filter(Boolean).map((line) => (JSON.parse(line) as { event: string }).event);
}

/** The action log's lines, parsed. */
export async function logLines(home: string): Promise<Record<string, unknown>[]> {
  const text = await readFile(actionLogFile(home), 'utf8').catch(() => '');
  return text.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>);
}

export interface LegacyRun {
  runId: string;
  /** The item the removal moved (n 1). */
  removal: ManifestItem;
  /** What an older restore moved aside from the same place (n 2), still in quarantine. */
  replaced: ManifestItem;
}

/**
 * Writes a quarantine run as versions before specs/20261219-235718-restore-safety/ left it: a
 * removal item and a "replaced on restore" entry for the same original place, which today's
 * restore can no longer create. The replaced entry is stored under items/2. A `moved` removal item
 * is stored under items/1; a `restored` one stands at its original place, which must exist.
 */
export async function writeLegacyRun(
  home: string,
  originalPath: string,
  removalState: 'moved' | 'restored',
): Promise<LegacyRun> {
  const runId = '20261201-120000Z-legacy';
  await mkdir(path.join(runDir(home, runId), 'items'), { recursive: true, mode: 0o700 });
  await writeTree(storedPath(home, runId, 2), { 'replaced.bin': 'what the tool had recreated' });
  if (removalState === 'moved') {
    await writeTree(storedPath(home, runId, 1), { 'removed.bin': 'what the removal moved' });
  }
  const removalStats = await lstat(removalState === 'moved' ? storedPath(home, runId, 1) : originalPath);
  const replacedStats = await lstat(storedPath(home, runId, 2));
  const base = {
    ruleId: 'test/safe',
    ruleVersion: 1,
    originalPath,
    kind: 'folder' as const,
    bytes: 4096,
  };
  const removal: ManifestItem = {
    ...base,
    n: 1,
    findingId: 'safe:test/safe:tool',
    list: 'safe',
    title: 'Tool cache',
    device: removalStats.dev,
    inode: removalStats.ino,
    state: removalState,
    origin: 'removal',
    movedAt: '2026-12-01T12:00:00.000Z',
    ...(removalState === 'restored' ? { restoredAt: '2026-12-02T12:00:00.000Z' } : {}),
  };
  const replaced: ManifestItem = {
    ...base,
    n: 2,
    // The ID older restores gave it (isReplacedFindingId in journal.ts).
    findingId: 'safe:test/safe:tool#replaced-2',
    list: 'review',
    title: 'Tool cache (replaced on restore)',
    device: replacedStats.dev,
    inode: replacedStats.ino,
    state: 'moved',
    origin: 'replaced-on-restore',
    movedAt: '2026-12-02T12:00:00.000Z',
  };
  const manifest: Manifest = {
    version: 1,
    runId,
    createdAt: '2026-12-01T12:00:00.000Z',
    purgeAfter: '2099-01-01T00:00:00.000Z',
    mode: 'quarantine',
    items: [removal, replaced],
  };
  await writeManifest(home, manifest, realIo);
  return { runId, removal, replaced };
}
