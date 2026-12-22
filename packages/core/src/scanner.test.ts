import { chmod, link, lstat, mkdir, readdir, readlink, symlink } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { ownerAllowed } from './candidate-path.ts';
import { forkMeasureWorker } from './measure/fork.ts';
import type { MeasureWorker } from './measure/protocol.ts';
import { RULES } from './rules/index.ts';
import type { Rule, ScanContext } from './rules/types.ts';
import { scan } from './scanner.ts';
import { fakeSystem } from './testing/fake-system.ts';
import { makeTempDir, setTimes, writeTree } from './testing/fixture.ts';

async function context(): Promise<ScanContext> {
  const home = await makeTempDir('mac-cleaner-home-');
  return { home, env: {}, uid: process.getuid?.() ?? 0, system: fakeSystem(), now: new Date() };
}

function ruleProposing(paths: (home: string) => string[], roots: (home: string) => string[]): Rule {
  return {
    id: 'test/rule',
    version: 1,
    list: 'safe',
    title: 'Test',
    why: 'w',
    after: 'a',
    action: { kind: 'quarantine' },
    sources: [],
    evidence: 'e',
    roots: (ctx) => roots(ctx.home),
    find: (ctx) => Promise.resolve({
      status: 'found',
      candidates: paths(ctx.home).map((p) => ({ key: p, path: p, facts: [], blockedBy: [] })),
    }),
  };
}

describe('scan', () => {
  it('reports a measured finding inside the rule roots', async () => {
    const ctx = await context();
    await writeTree(ctx.home, { 'cache/tool/data.bin': 200_000 });
    const rule = ruleProposing((h) => [path.join(h, 'cache/tool')], (h) => [path.join(h, 'cache')]);
    const report = await scan([rule], ctx);
    expect(report.errors).toEqual([]);
    expect(report.findings).toHaveLength(1);
    const finding = report.findings[0]!;
    expect(finding.id).toBe(`test/rule:${path.join(ctx.home, 'cache/tool')}`);
    expect(finding.displayPath).toBe('~/cache/tool');
    expect(finding.bytes).toBeGreaterThanOrEqual(200_000);
    expect(finding.files).toBe(1);
  });

  it('marks a finding whose path lies in a place macOS privacy protection guards, and no other', async () => {
    const ctx = await context();
    await writeTree(ctx.home, {
      'Library/Containers/com.example.gone/Data/x.bin': 1_000,
      'Library/Caches/com.example.gone/x.bin': 1_000,
    });
    const rule = ruleProposing(
      (h) => [path.join(h, 'Library/Containers/com.example.gone'), path.join(h, 'Library/Caches/com.example.gone')],
      (h) => [path.join(h, 'Library/Containers'), path.join(h, 'Library/Caches')],
    );
    const report = await scan([rule], ctx);
    expect(report.errors).toEqual([]);
    const marks = report.findings
      .map((f) => [f.displayPath, f.privacyProtected])
      .sort((a, b) => String(b[0]).localeCompare(String(a[0])));
    expect(marks).toEqual([['~/Library/Containers/com.example.gone', true], ['~/Library/Caches/com.example.gone', undefined]]);
    // Absent, not false, so the JSON report carries it only when it applies.
    expect(Object.keys(report.findings.find((f) => f.displayPath === '~/Library/Caches/com.example.gone')!)).not.toContain('privacyProtected');
  });

  it('gives a finding the creation time of its folder and the newest change inside', async () => {
    const ctx = await context();
    await writeTree(ctx.home, { 'cache/tool/data.bin': 1_000 });
    const created = new Date('2024-03-02T10:00:00Z');
    const changed = new Date('2026-07-01T08:00:00Z');
    await setTimes(path.join(ctx.home, 'cache/tool/data.bin'), created, changed);
    await setTimes(path.join(ctx.home, 'cache/tool'), created, created);
    const rule = ruleProposing((h) => [path.join(h, 'cache/tool')], (h) => [path.join(h, 'cache')]);
    const finding = (await scan([rule], ctx)).findings[0]!;
    expect(finding.created).toBe(created.toISOString());
    expect(finding.createdMs).toBe(created.getTime());
    expect(finding.newestChange).toBe(changed.toISOString());
  });

  it('passes a candidate\'s group on, with an ID of its own and the folder with ~', async () => {
    const ctx = await context();
    await writeTree(ctx.home, { 'cache/p/a/data.bin': 10, 'cache/p/b/data.bin': 10 });
    const rule: Rule = {
      ...ruleProposing(() => [], (h) => [path.join(h, 'cache')]),
      find: (c) => Promise.resolve({
        status: 'found',
        candidates: ['a', 'b'].map((name) => ({
          key: `p/${name}`,
          path: path.join(c.home, 'cache/p', name),
          facts: [],
          blockedBy: [],
          group: { key: 'p', title: 'Project p', path: path.join(c.home, 'cache/p') },
        })),
      }),
    };
    const report = await scan([rule], ctx);
    expect(report.findings.map((f) => f.group)).toEqual([
      { id: 'test/rule#p', title: 'Project p', displayPath: '~/cache/p' },
      { id: 'test/rule#p', title: 'Project p', displayPath: '~/cache/p' },
    ]);
    expect(report.findings.map((f) => f.id).sort()).toEqual(['test/rule:p/a', 'test/rule:p/b']);
  });

  it('refuses a path outside the rule roots', async () => {
    const ctx = await context();
    await writeTree(ctx.home, { 'Documents/important.txt': 'x', 'cache': null });
    const rule = ruleProposing((h) => [path.join(h, 'Documents/important.txt')], (h) => [path.join(h, 'cache')]);
    const report = await scan([rule], ctx);
    expect(report.findings).toEqual([]);
    expect(report.errors[0]?.message).toMatch(/outside the folders/);
  });

  it('refuses the root itself', async () => {
    const ctx = await context();
    await writeTree(ctx.home, { 'cache/x': 'x' });
    const rule = ruleProposing((h) => [path.join(h, 'cache')], (h) => [path.join(h, 'cache')]);
    const report = await scan([rule], ctx);
    expect(report.findings).toEqual([]);
    expect(report.errors).toHaveLength(1);
  });

  it('refuses a symbolic link, even one pointing inside the roots', async () => {
    const ctx = await context();
    await writeTree(ctx.home, { 'cache/real/data': 'x' });
    await symlink(path.join(ctx.home, 'cache/real'), path.join(ctx.home, 'cache/link'));
    const rule = ruleProposing((h) => [path.join(h, 'cache/link')], (h) => [path.join(h, 'cache')]);
    const report = await scan([rule], ctx);
    expect(report.findings).toEqual([]);
    expect(report.errors[0]?.message).toMatch(/symbolic link/);
  });

  it('refuses a path that escapes through a linked parent folder', async () => {
    const ctx = await context();
    const outside = await makeTempDir('mac-cleaner-outside-');
    await writeTree(outside, { 'secret/data': 'x' });
    await mkdir(path.join(ctx.home, 'cache'));
    await symlink(outside, path.join(ctx.home, 'cache/escape'));
    const rule = ruleProposing((h) => [path.join(h, 'cache/escape/secret')], (h) => [path.join(h, 'cache')]);
    const report = await scan([rule], ctx);
    expect(report.findings).toEqual([]);
    expect(report.errors[0]?.message).toMatch(/outside (your home folder|the folders)/);
  });

  it('refuses protected folders even when a rule declares them as roots', async () => {
    const ctx = await context();
    await writeTree(ctx.home, { 'Library/Mail/V10/x': 'x' });
    const rule = ruleProposing((h) => [path.join(h, 'Library/Mail/V10')], (h) => [path.join(h, 'Library/Mail')]);
    const report = await scan([rule], ctx);
    expect(report.findings).toEqual([]);
    expect(report.errors).toHaveLength(1);
  });

  // The temporary folder is on the start-up disk, which ignores letter case: a path typed in
  // another case reaches the same folder, and is decided on its on-disk name (realPath).
  it('decides a path typed in another letter case on its on-disk name', async () => {
    const ctx = await context();
    await writeTree(ctx.home, { 'cache/tool/data.bin': 1_000, 'Library/Mail/V10/x': 'x' });
    const typed = ruleProposing((h) => [path.join(h, 'cache/TOOL')], (h) => [path.join(h, 'cache')]);
    expect((await scan([typed], ctx)).findings[0]?.path).toBe(path.join(ctx.home, 'cache/tool'));
    const mail = ruleProposing((h) => [path.join(h, 'library/mail/V10')], (h) => [path.join(h, 'library')]);
    const report = await scan([mail], ctx);
    expect(report.findings).toEqual([]);
    expect(report.errors[0]?.message).toMatch(/inside ~\/Library\/Mail, which is protected/);
  });

  it('refuses Safe and Review findings outside the home folder', async () => {
    const ctx = await context();
    const elsewhere = await makeTempDir('mac-cleaner-elsewhere-');
    await writeTree(elsewhere, { 'cache/tool/data': 'x' });
    const rule = ruleProposing(() => [path.join(elsewhere, 'cache/tool')], () => [path.join(elsewhere, 'cache')]);
    const report = await scan([rule], ctx);
    expect(report.findings).toEqual([]);
    expect(report.errors[0]?.message).toMatch(/outside your home folder/);
  });

  it('refuses paths not owned by the current user', async () => {
    const ctx = { ...(await context()), uid: 424242 };
    await writeTree(ctx.home, { 'cache/tool/data': 'x' });
    const rule = ruleProposing((h) => [path.join(h, 'cache/tool')], (h) => [path.join(h, 'cache')]);
    const report = await scan([rule], ctx);
    expect(report.findings).toEqual([]);
    expect(report.errors[0]?.message).toMatch(/not owned by you/);
  });

  it('lets the System list show what root owns, never what another user owns', async () => {
    expect(ownerAllowed('system', 0, 501)).toBe(true);
    expect(ownerAllowed('system', 501, 501)).toBe(true);
    expect(ownerAllowed('system', 502, 501)).toBe(false);
    expect(ownerAllowed('safe', 0, 501)).toBe(false);
    expect(ownerAllowed('review', 0, 501)).toBe(false);
    const ctx = { ...(await context()), uid: 424242 };
    const elsewhere = await makeTempDir('mac-cleaner-system-');
    await writeTree(elsewhere, { 'Library/Logs/old.log.0': 'x' });
    const rule: Rule = { ...ruleProposing(() => [path.join(elsewhere, 'Library/Logs/old.log.0')], () => [path.join(elsewhere, 'Library/Logs')]), list: 'system', action: { kind: 'report' } };
    const report = await scan([rule], ctx);
    expect(report.findings).toEqual([]);
    expect(report.errors[0]?.message).toMatch(/owned by neither you nor the system/);
    const own = await scan([rule], { ...ctx, uid: process.getuid?.() ?? 0 });
    expect(own.findings.map((f) => f.path)).toEqual([path.join(elsewhere, 'Library/Logs/old.log.0')]);
  });

  it('refuses a quarantine candidate without a path', async () => {
    const ctx = await context();
    const rule: Rule = {
      ...ruleProposing(() => [], (h) => [h]),
      find: () => Promise.resolve({ status: 'found', candidates: [{ key: 'x', facts: [], blockedBy: [] }] }),
    };
    const report = await scan([rule], ctx);
    expect(report.findings).toEqual([]);
    expect(report.errors).toEqual([{ ruleId: 'test/rule', message: 'Candidate x has no path' }]);
  });

  it('passes on what a rule says about the size of a finding without a path: exact, a lower bound or unknown', async () => {
    const ctx = await context();
    const rule: Rule = {
      ...ruleProposing(() => [], () => []),
      list: 'review',
      action: { kind: 'report' },
      find: () => Promise.resolve({
        status: 'found',
        candidates: [
          { key: 'exact', bytes: 3_000, facts: [], blockedBy: [] },
          { key: 'lower', bytes: 2_000, bytesPartial: true, facts: [], blockedBy: [] },
          { key: 'unknown', facts: [], blockedBy: [] },
        ],
      }),
    };
    const report = await scan([rule], ctx);
    expect(report.findings.map((f) => [f.id, f.bytes, f.partial, f.sizeUnknown])).toEqual([
      ['test/rule:exact', 3_000, false, undefined],
      ['test/rule:lower', 2_000, true, undefined],
      ['test/rule:unknown', 0, false, true],
    ]);
  });

  it('keeps going when one rule throws, and reports it', async () => {
    const ctx = await context();
    const broken: Rule = { ...ruleProposing(() => [], () => []), id: 'test/broken', find: () => Promise.reject(new Error('boom')) };
    const report = await scan([broken], ctx);
    expect(report.errors).toEqual([{ ruleId: 'test/broken', message: 'boom' }]);
  });

  it('reports a rule stopped by a protected folder as not checked, with ~ for the home folder', async () => {
    const ctx = await context();
    const denied = Object.assign(new Error(`EACCES: permission denied, scandir '${ctx.home}/Library/Containers'`), { code: 'EACCES' });
    const blocked: Rule = { ...ruleProposing(() => [], () => []), id: 'test/blocked', find: () => Promise.reject(denied) };
    const report = await scan([blocked], ctx);
    expect(report.errors).toEqual([]);
    expect(report.notChecked[0]!.message).toMatch(/No permission .*'~\/Library\/Containers'/);
  });

  it('warns when much of a finding is hard-linked from outside it', async () => {
    const ctx = await context();
    const store = await makeTempDir('mac-cleaner-store-');
    await writeTree(store, { 'pkg.bin': 20_000_000 });
    await writeTree(ctx.home, { 'cache/item/own.txt': 'x' });
    await link(path.join(store, 'pkg.bin'), path.join(ctx.home, 'cache/item/pkg.bin'));
    const rule = ruleProposing((home) => [path.join(home, 'cache/item')], (home) => [path.join(home, 'cache')]);
    const report = await scan([rule], ctx);
    expect(report.findings[0]!.warnings.join(' ')).toMatch(/hard-linked from outside this folder/);
  });

  it('stops when cancelled while measuring, instead of reporting "not checked"', async () => {
    const controller = new AbortController();
    const ctx = { ...(await context()), signal: controller.signal };
    await writeTree(ctx.home, { 'cache/item/a.txt': 'x' });
    const item = path.join(ctx.home, 'cache/item');
    const rule: Rule = {
      ...ruleProposing(() => [], (home) => [path.join(home, 'cache')]),
      // The path is read after the scanner's own cancel check: cancel there, so measuring sees it.
      find: () => Promise.resolve({
        status: 'found',
        candidates: [{
          key: 'item',
          get path() {
            controller.abort();
            return item;
          },
          facts: [],
          blockedBy: [],
        }],
      }),
    };
    await expect(scan([rule], ctx)).rejects.toThrow();
  });

  it('reports progress for each rule and at the end', async () => {
    const ctx = await context();
    const a = { ...ruleProposing(() => [], () => []), id: 'test/a' };
    const b = { ...ruleProposing(() => [], () => []), id: 'test/b' };
    const seen: string[] = [];
    await scan([a, b], ctx, { onProgress: ({ done, total, rule }) => seen.push(`${done}/${total}:${rule?.id ?? 'end'}`) });
    expect(seen).toEqual(['0/2:test/a', '1/2:test/b', '2/2:end']);
  });

  it('stops when cancelled', async () => {
    const controller = new AbortController();
    const ctx = { ...(await context()), signal: controller.signal };
    const rule = ruleProposing(() => [], () => []);
    controller.abort();
    await expect(scan([rule], ctx)).rejects.toThrow();
  });

  it('rejects duplicate rule IDs', async () => {
    const ctx = await context();
    const rule = ruleProposing(() => [], () => []);
    await expect(scan([rule, rule], ctx)).rejects.toThrow(/Duplicate/);
  });
});

/** Every entry below `root`, with what would show that it changed (access times left out: reading may set them). */
async function treeState(root: string): Promise<string[]> {
  const state: string[] = [];
  const visit = async (folder: string): Promise<void> => {
    for (const name of (await readdir(folder)).sort()) {
      const entry = path.join(folder, name);
      const s = await lstat(entry);
      const target = s.isSymbolicLink() ? await readlink(entry) : '';
      state.push([path.relative(root, entry), s.ino, s.mode, s.size, s.nlink, s.mtimeMs, s.ctimeMs, s.birthtimeMs, target].join(' | '));
      if (s.isDirectory()) {
        await visit(entry);
      }
    }
  };
  await visit(root);
  return state;
}

// SC-001 of the read-only scanner: a scan of a fake home changes no file.
describe('scan of a fake home with every rule', () => {
  it('changes nothing in the home folder', async () => {
    const ctx = await context();
    const old = new Date('2024-01-01T00:00:00Z');
    await writeTree(ctx.home, {
      '.npm/_cacache/index-v5/aa/data': 5_000,
      'Library/Caches/Yarn/v6/pkg/data': 5_000,
      'Library/Caches/com.example.gone/Cache.db': 5_000,
      'Library/Logs/old-tool/run.log': 5_000,
      'Projects/app/package.json': '{}',
      'Projects/app/node_modules/dep/index.js': 5_000,
      'Projects/app/.git/HEAD': 'ref: refs/heads/main',
      'Downloads/installer.dmg': 5_000,
      '.Trash/old.txt': 5_000,
    });
    await symlink(path.join(ctx.home, 'Projects/app'), path.join(ctx.home, 'Projects/link'));
    await link(path.join(ctx.home, 'Downloads/installer.dmg'), path.join(ctx.home, 'Projects/installer-link.dmg'));
    for (const entry of ['Library/Logs/old-tool/run.log', 'Library/Logs/old-tool', 'Downloads/installer.dmg', 'Projects/app/node_modules/dep/index.js', 'Projects/app/node_modules/dep', 'Projects/app/node_modules', 'Projects/app/package.json', 'Projects/app']) {
      await setTimes(path.join(ctx.home, entry), old, old);
    }
    const before = await treeState(ctx.home);
    // The System rules read a fixture system root, never the real /Library.
    const report = await scan(RULES, { ...ctx, systemRoot: await makeTempDir('mac-cleaner-system-') });
    expect(report.errors).toEqual([]);
    expect(new Set(report.findings.map((f) => f.ruleId)).size).toBeGreaterThanOrEqual(3);
    expect(await treeState(ctx.home)).toEqual(before);
  });
});

describe('scan with measuring processes', () => {
  /** Two rules: measured, refused, a link, an outside hard link, an unreadable folder, equal sizes. */
  async function busyHome(): Promise<{ ctx: ScanContext; rules: Rule[]; unlock: () => Promise<void> }> {
    const ctx = await context();
    await writeTree(ctx.home, {
      'cache/one/a.bin': 10_000,
      'cache/two/a.bin': 10_000,
      'cache/three/a.bin': 10_000,
      'cache/big/b.bin': 900_000,
      'cache/locked/x.bin': 5_000,
      'store/pkg.bin': 400_000,
      'cache/real/r.bin': 1_000,
      'other/four/a.bin': 10_000,
    });
    await link(path.join(ctx.home, 'store/pkg.bin'), path.join(ctx.home, 'cache/big/pkg.bin'));
    await symlink(path.join(ctx.home, 'cache/real'), path.join(ctx.home, 'cache/link'));
    await chmod(path.join(ctx.home, 'cache/locked'), 0o000);
    const names = ['one', 'missing', 'two', 'link', 'big', 'locked', 'three'];
    const first = { ...ruleProposing((h) => names.map((n) => path.join(h, 'cache', n)), (h) => [path.join(h, 'cache')]), id: 'test/first' };
    const second = { ...ruleProposing((h) => [path.join(h, 'other/four'), path.join(h, 'cache/one')], (h) => [path.join(h, 'other')]), id: 'test/second' };
    return {
      ctx,
      rules: [first, second],
      unlock: () => chmod(path.join(ctx.home, 'cache/locked'), 0o755),
    };
  }

  const withoutTimes = (report: Awaited<ReturnType<typeof scan>>): object => ({ ...report, startedAt: '', finishedAt: '' });

  it('reports exactly what measuring in this process reports, in the same order', async () => {
    const { ctx, rules, unlock } = await busyHome();
    try {
      const inProcess = await scan(rules, ctx);
      const pooled = await scan(rules, ctx, { spawnMeasureWorker: forkMeasureWorker, measureWorkers: 3 });
      expect(withoutTimes(pooled)).toEqual(withoutTimes(inProcess));
      expect(inProcess.findings.some((f) => f.partial)).toBe(true);
      // Refused: a missing folder, a symbolic link, and a folder outside the second rule's roots.
      expect(inProcess.errors).toHaveLength(3);
    } finally {
      await unlock();
    }
  });

  it('ends its measuring processes when the scan ends', async () => {
    const { ctx, rules, unlock } = await busyHome();
    const started: MeasureWorker[] = [];
    let ended = 0;
    const spawn = (): MeasureWorker => {
      const worker = forkMeasureWorker();
      started.push(worker);
      return { ...worker, kill: () => {
        ended += 1;
        worker.kill();
      } };
    };
    try {
      await scan(rules, ctx, { spawnMeasureWorker: spawn, measureWorkers: 2 });
      expect(started).toHaveLength(2);
      expect(ended).toBe(2);
    } finally {
      await unlock();
    }
  });

  it('stops when cancelled while folders are measured', async () => {
    const controller = new AbortController();
    const ctx = { ...(await context()), signal: controller.signal };
    await writeTree(ctx.home, { 'cache/a/x.bin': 1_000, 'cache/b/x.bin': 1_000 });
    const rule = ruleProposing((h) => [path.join(h, 'cache/a'), path.join(h, 'cache/b')], (h) => [path.join(h, 'cache')]);
    const spawn = (): MeasureWorker => {
      controller.abort(new Error('cancelled'));
      return forkMeasureWorker();
    };
    await expect(scan([rule], ctx, { spawnMeasureWorker: spawn })).rejects.toThrow('cancelled');
  });
});
