// Real scan processes on fake homes. A named pipe nobody writes to stands for a folder macOS never
// answers for: opening it holds a file thread of the process for good, as such a folder does. Only
// the scan process ever opens one, never the test's own process, which could not end any more.
import { lstat, readdir, utimes } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { setDisplayLocale } from '../format.ts';
import { READ_LIMITS } from '../reads.ts';
import type { ReadLimits } from '../reads.ts';
import { removeFindings } from '../removal/guard.ts';
import { RULES } from '../rules/index.ts';
import { SKIPPED_FOLDER_ID } from '../scanner.ts';
import { runProgram } from '../system/run-program.ts';
import { fakeSystem } from '../testing/fake-system.ts';
import { makeTempDir, writeTree } from '../testing/fixture.ts';
import { forkScanProcess } from './fork.ts';
import type { JobContext } from './job.ts';
import type { ScanProcess } from './protocol.ts';
import { localScanRunner, processScanRunner } from './runner.ts';
import type { ScanRunner } from './runner.ts';

const LIMITS: ReadLimits = { noticeMs: 200, limitMs: 800, budgetMs: 2_000, lateLimitMs: 200 };
const NPM = 'package-caches/npm';
const MODULES = 'project-artifacts/node-modules';
const YARN = 'package-caches/yarn-classic';

async function neverAnswers(file: string): Promise<void> {
  expect((await runProgram('/usr/bin/mkfifo', [file], { env: {}, timeoutMs: 5_000 })).exitCode).toBe(0);
}

/** Sets everything below `root` to 400 days ago, bottom-up. */
async function age(root: string): Promise<void> {
  if ((await lstat(root)).isDirectory()) {
    for (const name of await readdir(root)) {
      await age(path.join(root, name));
    }
  }
  const when = new Date(Date.now() - 400 * 86_400_000);
  await utimes(root, when, when);
}

function project(dir: string): Record<string, string | number> {
  return {
    [`${dir}/package.json`]: '{"name":"x"}',
    [`${dir}/yarn.lock`]: '# lock\n',
    [`${dir}/node_modules/leftpad/index.js`]: 4000,
    [`${dir}/node_modules/.yarn-state.yml`]: '# state\n',
  };
}

function contextOf(home: string): JobContext {
  return { home, env: {}, uid: process.getuid?.() ?? 0, now: new Date(), appFolders: [path.join(home, 'Applications')], systemRoot: path.join(home, 'SystemRoot') };
}

/** A runner that also tells when its processes are gone. */
function runner(limits: ReadLimits = LIMITS): { runner: ScanRunner; ended: Promise<void>[] } {
  const ended: Promise<void>[] = [];
  return {
    ended,
    runner: processScanRunner({
      isolated: true,
      limits,
      spawn: (): ScanProcess => {
        const child = forkScanProcess();
        ended.push(new Promise((resolve) => {
          child.onExit(resolve);
        }));
        return child;
      },
    }),
  };
}

describe('the scan process', () => {
  it('finds the same as a scan in this process', async () => {
    const home = await makeTempDir();
    await writeTree(home, { '.npm/_cacache/content-v2/x': 9000, ...project('work/old') });
    await age(path.join(home, 'work'));
    const ids = [NPM, YARN, MODULES];
    const { runner: forked, ended } = runner();
    const progress: string[] = [];
    const there = await forked.scan(ids, contextOf(home), {}, { onProgress: (p) => progress.push(p.phase) });
    const here = await localScanRunner({ rules: RULES, isolated: true }).scan(ids, contextOf(home), {});
    const plain = (o: typeof here): unknown => ({ ...o, report: { ...o.report, startedAt: '', finishedAt: '' } });
    expect(plain(there)).toEqual(plain(here));
    expect(there.report.findings.map((f) => f.ruleId).sort()).toEqual([NPM, MODULES]);
    expect(progress).toContain('rules');
    await Promise.all(ended);
  });

  it('writes numbers as the caller does, also when that changes between two scans', async () => {
    const home = await makeTempDir();
    await writeTree(home, { ...project('work/old'), 'work/old/sub/x': 1 });
    await age(path.join(home, 'work'));
    const { runner: forked } = runner();
    const facts = async (locale: string): Promise<string> => {
      setDisplayLocale(locale);
      try {
        const context = { ...contextOf(home), now: new Date(Date.now() + 1_000 * 86_400_000) };
        return (await forked.scan([MODULES], context, null)).report.findings[0]?.facts.join(' ') ?? '';
      } finally {
        setDisplayLocale(undefined);
      }
    };
    expect(await facts('en-US')).toMatch(/1,4\d\d/);
    expect(await facts('de-DE')).toMatch(/1\.4\d\d/);
  });

  it('goes on after a read that never answers, offers nothing from it and names it', async () => {
    const home = await makeTempDir();
    // The npm rule takes an unreadable .npmrc for "no setting"; here it must not offer the default folder.
    await writeTree(home, { '.npm/_cacache/content-v2/x': 9000, 'Library/Caches/Yarn/v6/x': 9000 });
    await neverAnswers(path.join(home, '.npmrc'));
    const waiting: (string | null)[] = [];
    const { runner: forked, ended } = runner();
    const { report } = await forked.scan([NPM, YARN], contextOf(home), null, { onWaiting: (p) => waiting.push(p) });
    expect(waiting).toContain(path.join(home, '.npmrc'));
    expect(report.findings.map((f) => f.ruleId)).toEqual([YARN]);
    expect(report.notChecked).toEqual([
      { ruleId: NPM, message: expect.stringMatching(/macOS did not answer/) as string },
      { ruleId: SKIPPED_FOLDER_ID, message: '~/.npmrc: macOS did not answer within 1 second' },
    ]);
    expect(report.errors).toEqual([]);
    await Promise.all(ended);
    // The next scan starts afresh.
    expect((await forked.scan([YARN], contextOf(home), null)).report.findings).toHaveLength(1);
  });

  it('leaves out only the project that needs the folder', async () => {
    const home = await makeTempDir();
    await writeTree(home, { ...project('work/good'), ...project('work/bad'), 'work/bad/package.json': null });
    // package.json is the pipe: the walk sees the name, reading it never answers.
    await writeTree(home, { 'work/worse/yarn.lock': '# lock\n', 'work/worse/node_modules/.yarn-state.yml': '# state\n' });
    await neverAnswers(path.join(home, 'work/worse/package.json'));
    await age(path.join(home, 'work'));
    const { runner: forked } = runner();
    const { report } = await forked.scan([MODULES], contextOf(home), null);
    expect(report.findings.map((f) => f.displayPath)).toContain('~/work/good/node_modules');
    expect(report.findings.map((f) => f.displayPath)).not.toContain('~/work/worse/node_modules');
    expect(report.notChecked.map((p) => p.ruleId)).toEqual([SKIPPED_FOLDER_ID]);
  });

  it('stops within a second while macOS does not answer, and leaves no process behind', async () => {
    const home = await makeTempDir();
    await writeTree(home, { '.npm/_cacache/content-v2/x': 9000 });
    await neverAnswers(path.join(home, '.npmrc'));
    const { runner: forked, ended } = runner({ ...READ_LIMITS, noticeMs: 200 });
    const stop = new AbortController();
    let stoppedAt = 0;
    const scan = forked.scan([NPM], contextOf(home), null, {
      signal: stop.signal,
      onWaiting: () => {
        stoppedAt = performance.now();
        stop.abort();
      },
    });
    await expect(scan).rejects.toThrow(/abort/i);
    expect(performance.now() - stoppedAt).toBeLessThan(1000);
    await Promise.all(ended);
  });

  it('skips an item whose rule meets such a read right before the removal', async () => {
    const home = await makeTempDir();
    await writeTree(home, { '.npm/_cacache/content-v2/x': 9000, 'Library/Caches/Yarn/v6/x': 9000 });
    const { runner: forked } = runner();
    const { report } = await forked.scan([NPM, YARN], contextOf(home), null);
    expect(report.findings).toHaveLength(2);
    await neverAnswers(path.join(home, '.npmrc'));
    const result = await removeFindings({
      ctx: { ...contextOf(home), system: fakeSystem() },
      rules: RULES,
      report,
      findAgain: (ids) => forked.findAgain(ids, contextOf(home)),
    }, { findingIds: report.findings.map((f) => f.id), mode: 'quarantine' });
    const by = (rule: string): unknown => result.items.find((i) => i.findingId.startsWith(rule));
    expect(by(YARN)).toMatchObject({ status: 'moved' });
    expect(by(NPM)).toMatchObject({ status: 'skipped', reason: expect.stringMatching(/macOS did not answer/) as string });
    expect(await readdir(path.join(home, '.npm/_cacache'))).toEqual(['content-v2']);
  });

  it('looks at an app again, and refuses when it meets such a read', async () => {
    const home = await makeTempDir();
    const app = path.join(home, 'Applications', 'Thing.app');
    await writeTree(home, { 'Applications/Thing.app/Contents/MacOS/thing': 5000 });
    const { runner: forked } = runner();
    const look = await forked.appAgain(app, contextOf(home), []);
    expect(look.entry).toMatchObject({ path: app, name: 'Thing' });
    await writeTree(home, { 'Applications/Thing.app/Contents/Resources/x': 1 });
    await neverAnswers(path.join(app, 'Contents', 'Resources', 'product-info.json'));
    await expect(forked.appAgain(app, contextOf(home), [])).rejects.toThrow(/macOS did not answer/);
  });

  it('measures a folder tree, and reuses the project walk of the scan before', async () => {
    const home = await makeTempDir();
    await writeTree(home, project('work/old'));
    await age(path.join(home, 'work'));
    const { runner: forked } = runner();
    const { tree, skipped } = await forked.measureTree(home, { home });
    expect([tree.path, skipped]).toEqual([home, []]);
    expect(tree.files).toBe(4);
    const first = (await forked.scan([MODULES], contextOf(home), null)).report.findings;
    expect((await forked.scan([MODULES], contextOf(home), null)).report.findings).toEqual(first);
    expect(first).toHaveLength(1);
  });

  it('says so when the process ends or gives nonsense', async () => {
    const broken = (reply: unknown): ScanRunner => processScanRunner({
      spawn: () => ({
        send: () => undefined,
        onMessage: (listener) => {
          setImmediate(listener, reply);
        },
        onExit: () => undefined,
        kill: () => undefined,
      }),
    });
    const home = await makeTempDir();
    await expect(broken({ type: 'done', walk: null, result: { kind: 'scan', report: {}, apps: null } }).scan([], contextOf(home), null))
      .rejects.toThrow(/could not be read/);
    await expect(broken('hello').measureTree(home, { home })).rejects.toThrow(/could not be read/);
  });
});
