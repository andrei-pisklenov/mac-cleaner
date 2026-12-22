import { chmod, mkdir, readdir, readFile, rename, stat, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type { Rule, ScanContext } from '../rules/types.ts';
import { scan } from '../scanner.ts';
import type { ScanReport } from '../scanner.ts';
import { fakeSystem } from '../testing/fake-system.ts';
import { makeTempDir, writeTree } from '../testing/fixture.ts';
import { removeFindings } from './guard.ts';
import { listRuns, quarantineRoot, readManifest, realIo, storedPath } from './journal.ts';
import type { JournalIo } from './journal.ts';
import { restoreItems } from './restore.ts';
import { ctxBeforeMove, exists, fixture, logEvents, testRule } from './test-fixture.ts';

describe('removeFindings', () => {
  it('moves a Safe finding to quarantine and restores it exactly', async () => {
    const f = await fixture();
    const id = f.report.findings[0]!.id;
    const before = await stat(path.join(f.target, 'a.bin'));

    const result = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [id], mode: 'quarantine' });
    expect(result.items).toEqual([expect.objectContaining({ status: 'moved' })]);
    expect(await exists(f.target)).toBe(false);
    expect(await exists(path.join(f.home, 'cache/keep.txt'))).toBe(true);
    const manifest = (await readManifest(f.home, result.runId!))!;
    expect(manifest.items[0]!.state).toBe('moved');
    expect(await exists(storedPath(f.home, result.runId!, 1))).toBe(true);
    expect((await stat(quarantineRoot(f.home))).mode & 0o777).toBe(0o700);
    expect(await logEvents(f.home)).toEqual(['request', 'quarantine']);

    const restored = await restoreItems(f.home, result.runId!);
    expect(restored.restored).toEqual([id]);
    const after = await stat(path.join(f.target, 'a.bin'));
    expect(after.mode).toBe(before.mode);
    expect(after.mtimeMs).toBe(before.mtimeMs);
    expect(await readFile(path.join(f.target, 'sub/b.txt'), 'utf8')).toBe('hello');
    expect((await readManifest(f.home, result.runId!))!.items[0]!.state).toBe('restored');
  });

  it('deletes a Safe finding for good in permanent mode, through the quarantine', async () => {
    const f = await fixture();
    const result = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'permanent' });
    expect(result.items[0]!.status).toBe('deleted');
    expect(await exists(f.target)).toBe(false);
    expect(await exists(storedPath(f.home, result.runId!, 1))).toBe(false);
    // The purge after the move has its own request line, with why it ran.
    expect(await logEvents(f.home)).toEqual(['request', 'quarantine', 'request', 'purge']);
  });

  it('reports a permanent removal whose purge stopped half-way as failed, not as moved', async () => {
    const f = await fixture();
    const locked = path.join(f.target, 'sub');
    await chmod(locked, 0o500);
    try {
      const result = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'permanent' });
      expect(result.items[0]!.status).toBe('failed');
      expect(result.items[0]!.reason).toMatch(/partly deleted/i);
    } finally {
      const stored = (await readdir(quarantineRoot(f.home)))[0]!;
      await chmod(path.join(storedPath(f.home, stored, 1), 'sub'), 0o700).catch(() => undefined);
    }
  });

  it('reports progress for each phase, with titles only', async () => {
    const f = await fixture();
    const progress: unknown[] = [];
    await removeFindings(
      { ctx: f.ctx(), rules: [f.rule], report: f.report, onProgress: (p) => { progress.push(p); } },
      { findingIds: [f.report.findings[0]!.id], mode: 'permanent' },
    );
    const title = f.report.findings[0]!.title;
    expect(progress).toEqual([
      { phase: 'checking', done: 0, total: 1, title },
      { phase: 'moving', done: 0, total: 1, title },
      { phase: 'deleting', done: 0, total: 1, title },
    ]);
  });

  it('never deletes a Review finding for good, and needs typed confirmation and acknowledgement', async () => {
    const f = await fixture('review');
    const id = f.report.findings[0]!.id;
    const env = { ctx: f.ctx(), rules: [f.rule], report: f.report };
    expect((await removeFindings(env, { findingIds: [id], mode: 'permanent', confirmation: { typed: 'delete', acknowledged: [id] } })).items[0]!.reason)
      .toMatch(/Only items from the Safe list/);
    expect((await removeFindings(env, { findingIds: [id], mode: 'quarantine' })).items[0]!.reason).toMatch(/typed confirmation/);
    expect((await removeFindings(env, { findingIds: [id], mode: 'quarantine', confirmation: { typed: 'Delete', acknowledged: [id] } })).items[0]!.status)
      .toBe('skipped');
    expect((await removeFindings(env, { findingIds: [id], mode: 'quarantine', confirmation: { typed: 'delete', acknowledged: [] } })).items[0]!.reason)
      .toMatch(/warnings were not acknowledged/);
    expect(await exists(f.target)).toBe(true);
    const ok = await removeFindings(env, { findingIds: [id], mode: 'quarantine', confirmation: { typed: 'delete', acknowledged: [id] } });
    expect(ok.items[0]!.status).toBe('moved');
  });

  it('skips findings that changed since the scan', async () => {
    const f = await fixture();
    await writeFile(path.join(f.target, 'new.bin'), 'new');
    const result = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' });
    expect(result.items[0]!.reason).toMatch(/changed since the scan/);
    expect(await exists(path.join(f.target, 'new.bin'))).toBe(true);
  });

  it('skips a finding replaced by a symbolic link after the scan', async () => {
    const f = await fixture();
    const outside = await makeTempDir('mac-cleaner-outside-');
    await writeTree(outside, { 'precious.txt': 'keep me' });
    await rename(f.target, path.join(f.home, 'cache/moved-away'));
    await symlink(outside, f.target);
    const result = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'permanent' });
    expect(result.items[0]!.status).toBe('skipped');
    expect(await readFile(path.join(outside, 'precious.txt'), 'utf8')).toBe('keep me');
  });

  it('skips when the owning app is running now, or cannot be checked', async () => {
    const f = await fixture();
    for (const waits of ['Tool is running; quit it first', 'Could not check whether Tool is running']) {
      f.state.waits = waits;
      const result = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' });
      expect(result.items[0]).toMatchObject({ status: 'skipped', reason: waits });
    }
    expect(await exists(f.target)).toBe(true);
  });

  it('says why when the rule cannot look now, instead of asking for a new scan', async () => {
    const f = await fixture();
    const blind: Rule = { ...f.rule, find: () => Promise.resolve({ status: 'not-checked', reason: 'No permission to read ~/cache' }) };
    const result = await removeFindings({ ctx: f.ctx(), rules: [blind], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' });
    expect(result.items[0]).toMatchObject({ status: 'skipped', reason: 'No permission to read ~/cache; nothing to remove now' });
    expect(await exists(f.target)).toBe(true);
  });

  it('skips when a program has a file open inside, and removes nothing when lsof fails', async () => {
    const f = await fixture();
    const id = f.report.findings[0]!.id;
    const open = await removeFindings(
      { ctx: f.ctx({ openFiles: [path.join(f.target, 'a.bin')] }), rules: [f.rule], report: f.report },
      { findingIds: [id], mode: 'quarantine' },
    );
    expect(open.items[0]!.reason).toMatch(/files open inside/);
    const failed = await removeFindings({ ctx: f.ctx({ openFiles: null }), rules: [f.rule], report: f.report }, { findingIds: [id], mode: 'quarantine' });
    expect(failed.aborted).toMatch(/nothing was removed/);
    expect(await exists(f.target)).toBe(true);
  });

  it('moves nothing when the journal cannot be written (disk full)', async () => {
    const f = await fixture();
    const full: JournalIo = { ...realIo, writeFileAtomic: () => Promise.reject(new Error('ENOSPC: no space left on device')) };
    const result = await removeFindings(
      { ctx: f.ctx(), rules: [f.rule], report: f.report, io: full },
      { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' },
    );
    expect(result.aborted).toMatch(/journal/);
    expect(await exists(f.target)).toBe(true);
  });

  it.each([
    ['the quarantine folder', (home: string) => path.join(home, 'Library/Application Support/MacCleaner/Quarantine')],
    ['the app\'s data folder', (home: string) => path.join(home, 'Library/Application Support/MacCleaner')],
  ])('creates nothing and moves nothing when %s is a link', async (_name, linkAt) => {
    const f = await fixture();
    const outside = await makeTempDir('mac-cleaner-outside-');
    await mkdir(path.dirname(linkAt(f.home)), { recursive: true });
    await symlink(outside, linkAt(f.home));
    const result = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' });
    expect(result.aborted).toMatch(/not a plain folder/);
    expect(await readdir(outside)).toEqual([]);
    expect(await exists(f.target)).toBe(true);
  });

  it('leaves no run folder behind when the log cannot be written after the journal', async () => {
    const f = await fixture();
    const noLog: JournalIo = { ...realIo, appendLine: () => Promise.reject(new Error('ENOSPC: no space left on device')) };
    const result = await removeFindings(
      { ctx: f.ctx(), rules: [f.rule], report: f.report, io: noLog },
      { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' },
    );
    expect(result.aborted).toMatch(/journal or the action log/);
    expect(await readdir(quarantineRoot(f.home))).toEqual([]);
    expect(await exists(f.target)).toBe(true);
  });

  it('refuses unknown IDs and findings from changed rules', async () => {
    const f = await fixture();
    const env = { ctx: f.ctx(), rules: [{ ...f.rule, version: 2 }], report: f.report };
    const result = await removeFindings(env, { findingIds: ['nope', f.report.findings[0]!.id], mode: 'quarantine' });
    expect(result.items.map((i) => i.reason)).toEqual(['Not in the latest scan', 'Its rule changed since the scan; scan again']);
  });
});

describe('removeFindings: what tests with tidy fixtures miss', () => {
  it('removes an untouched folder with natural file times (fractional milliseconds)', async () => {
    const home = await makeTempDir('mac-cleaner-home-');
    await writeTree(home, { 'cache/tool/a.bin': 5000, 'cache/tool/b/c.txt': 'x' });
    const rule = testRule('safe');
    const ctx: ScanContext = { home, env: {}, uid: process.getuid?.() ?? 0, system: fakeSystem(), now: new Date() };
    const report = await scan([rule], ctx);
    const result = await removeFindings({ ctx, rules: [rule], report }, { findingIds: [report.findings[0]!.id], mode: 'quarantine' });
    expect(result.items).toEqual([expect.objectContaining({ status: 'moved' })]);
  });

  it('keeps a moved item restorable when the journal and log fail after the move', async () => {
    const f = await fixture();
    let writes = 0;
    const flaky: JournalIo = {
      writeFileAtomic: (file, data) => (++writes > 1 ? Promise.reject(new Error('ENOSPC')) : realIo.writeFileAtomic(file, data)),
      appendLine: (file, line) => (writes > 1 ? Promise.reject(new Error('ENOSPC')) : realIo.appendLine(file, line)),
    };
    const result = await removeFindings(
      { ctx: f.ctx(), rules: [f.rule], report: f.report, io: flaky },
      { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' },
    );
    expect(result.items).toEqual([expect.objectContaining({ status: 'moved' })]);
    expect((await readManifest(f.home, result.runId!))!.items[0]!.state).toBe('moved');
    expect((await restoreItems(f.home, result.runId!)).restored).toHaveLength(1);
    expect(await exists(path.join(f.target, 'a.bin'))).toBe(true);
  });

  it('runs each rule once per request, however many of its findings are removed', async () => {
    const home = await makeTempDir('mac-cleaner-home-');
    await writeTree(home, { 'cache/a/x.bin': 100, 'cache/b/y.bin': 200 });
    let finds = 0;
    const base = testRule('safe');
    const rule: Rule = {
      ...base,
      find: (ctx) => {
        finds += 1;
        return Promise.resolve({
          status: 'found',
          candidates: ['a', 'b'].map((key) => ({ key, path: path.join(ctx.home, 'cache', key), facts: [], blockedBy: [] })),
        });
      },
    };
    const ctx: ScanContext = { home, env: {}, uid: process.getuid?.() ?? 0, system: fakeSystem(), now: new Date() };
    const report = await scan([rule], ctx);
    finds = 0;
    const result = await removeFindings({ ctx, rules: [rule], report }, { findingIds: report.findings.map((f) => f.id), mode: 'quarantine' });
    expect(result.items.map((i) => i.status)).toEqual(['moved', 'moved']);
    expect(finds).toBe(1);
  });

  it('refuses a request that bundles a tool command or mixes Needs review items with others', async () => {
    const home = await makeTempDir('mac-cleaner-home-');
    await writeTree(home, { 'cache/tool/a.bin': 100, 'cache/tool/b.bin': 100 });
    const safe = testRule('safe');
    const review: Rule = {
      ...testRule('review'),
      id: 'test/review-other',
      find: (ctx) => Promise.resolve({
        status: 'found',
        candidates: [{ key: 'b', path: path.join(ctx.home, 'cache/tool/b.bin'), facts: [], blockedBy: [] }],
      }),
    };
    const calls: string[][] = [];
    const command: Rule = {
      ...safe,
      id: 'test/command',
      action: { kind: 'command', tool: ['docker'], args: ['builder', 'prune'], permanent: true },
      roots: () => [],
      find: () => Promise.resolve({ status: 'found', candidates: [{ key: 'x', bytes: 10, facts: [], blockedBy: [] }] }),
    };
    const rules = [safe, review, command];
    const ctx: ScanContext = {
      home,
      env: {},
      uid: process.getuid?.() ?? 0,
      system: fakeSystem({
        tool: (_c, args) => {
          calls.push([...args]);
          return { exitCode: 0, stdout: '' };
        },
      }),
      now: new Date(),
    };
    const report = await scan(rules, ctx);
    const idOf = (rule: Rule): string => report.findings.find((f) => f.ruleId === rule.id)!.id;
    const bundled = await removeFindings(
      { ctx, rules, report },
      { findingIds: [idOf(command), idOf(safe)], mode: 'quarantine', runCommands: [idOf(command)] },
    );
    expect(bundled.aborted).toBe('A tool command runs only on its own');
    const mixed = await removeFindings(
      { ctx, rules, report },
      { findingIds: [idOf(safe), idOf(review)], mode: 'quarantine', confirmation: { typed: 'delete', acknowledged: [idOf(review)] } },
    );
    expect(mixed.aborted).toMatch(/run of their own/);
    expect(calls).toEqual([]);
    expect(await exists(path.join(home, 'cache/tool/a.bin'))).toBe(true);
    expect(await exists(path.join(home, 'cache/tool/b.bin'))).toBe(true);
  });

  it('refuses report-only, command and System findings', async () => {
    const home = await makeTempDir('mac-cleaner-home-');
    await writeTree(home, { 'cache/tool/a.bin': 100 });
    const base = testRule('safe');
    const command: Rule = {
      ...base,
      id: 'test/command',
      action: { kind: 'command', tool: ['/bin/true'], args: [], permanent: true },
      roots: () => [],
      find: () => Promise.resolve({ status: 'found', candidates: [{ key: 'x', bytes: 10, facts: [], blockedBy: [] }] }),
    };
    const report: Rule = { ...command, id: 'test/report', list: 'review', action: { kind: 'report', command: 'echo' } };
    const system: Rule = { ...base, id: 'test/system', list: 'system' };
    const rules = [command, report, system];
    const ctx: ScanContext = { home, env: {}, uid: process.getuid?.() ?? 0, system: fakeSystem(), now: new Date() };
    const scanned = await scan(rules, ctx);
    const result = await removeFindings(
      { ctx, rules, report: scanned },
      { findingIds: scanned.findings.map((f) => f.id), mode: 'quarantine', confirmation: { typed: 'delete', acknowledged: scanned.findings.map((f) => f.id) } },
    );
    expect(result.items.map((i) => i.status)).toEqual(['skipped', 'skipped', 'skipped']);
    expect(result.items.map((i) => i.reason).sort()).toEqual([
      'It is shown only; you remove it yourself',
      'System items are shown only; you remove them yourself',
      'The tool deletes it for good, so it runs only when you choose it on its own',
    ]);
    expect(await exists(path.join(home, 'cache/tool/a.bin'))).toBe(true);
  });

  it('does not let an edited report turn a Review item into a Safe one', async () => {
    const f = await fixture('review');
    const tampered: ScanReport = { ...f.report, findings: f.report.findings.map((x) => ({ ...x, list: 'safe' as const, warnings: [] })) };
    const result = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: tampered }, { findingIds: [tampered.findings[0]!.id], mode: 'permanent' });
    expect(result.items[0]!.reason).toMatch(/rule changed/);
    expect(await exists(f.target)).toBe(true);
  });
});

describe('Trash mode', () => {
  /** A stand-in for Finder: moves the item into ~/.Trash, as macOS does for the home volume. */
  const fakeTrash = (home: string) => async (p: string): Promise<void> => {
    await rename(p, path.join(home, '.Trash', path.basename(p)));
  };

  it('is refused without a way to reach the Trash (the CLI)', async () => {
    const f = await fixture();
    const result = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: [f.report.findings[0]!.id], mode: 'trash' });
    expect(result.aborted).toMatch(/only in the app/);
    expect(await exists(f.target)).toBe(true);
  });

  it('moves a Safe item to the Trash after the same re-checks, without a quarantine run', async () => {
    const f = await fixture();
    await writeTree(f.home, { '.Trash/.keep': '' });
    const env = { ctx: f.ctx(), rules: [f.rule], report: f.report, trash: fakeTrash(f.home) };
    const result = await removeFindings(env, { findingIds: [f.report.findings[0]!.id], mode: 'trash' });
    expect(result.items).toEqual([expect.objectContaining({ status: 'trashed' })]);
    expect(result.runId).toBeNull();
    expect(await exists(f.target)).toBe(false);
    expect(await exists(path.join(f.home, '.Trash', 'tool', 'a.bin'))).toBe(true);
    expect((await listRuns(f.home)).manifests).toEqual([]);
    expect(await logEvents(f.home)).toEqual(['request', 'trash']);
  });

  it('moves nothing to the Trash when the action log cannot be written', async () => {
    const f = await fixture();
    await writeTree(f.home, { '.Trash/.keep': '' });
    const fullDisk: JournalIo = { ...realIo, appendLine: () => Promise.reject(new Error('ENOSPC: no space left on device')) };
    const env = { ctx: f.ctx(), rules: [f.rule], report: f.report, trash: fakeTrash(f.home), io: fullDisk };
    const result = await removeFindings(env, { findingIds: [f.report.findings[0]!.id], mode: 'trash' });
    // Stopped as a whole, as when a quarantine journal cannot be written: nothing moved, every item skipped.
    expect(result.aborted).toBe('Could not write the action log, so nothing was moved to the Trash (ENOSPC: no space left on device)');
    expect(result.items).toEqual([expect.objectContaining({ status: 'skipped', reason: 'Nothing was removed' })]);
    expect(await exists(path.join(f.target, 'a.bin'))).toBe(true);
  });

  it('logs skipped items and a stop as a whole, so History can say why', async () => {
    const f = await fixture();
    const skipped = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report }, { findingIds: ['nope'], mode: 'quarantine' });
    expect(skipped.items[0]!.status).toBe('skipped');
    const blind = await removeFindings(
      { ctx: f.ctx({ openFiles: null }), rules: [f.rule], report: f.report },
      { findingIds: [f.report.findings[0]!.id], mode: 'quarantine' },
    );
    expect(blind.aborted).toMatch(/open/);
    expect(await logEvents(f.home)).toEqual(['skip', 'skip', 'abort']);
  });

  it('takes Review items only with their confirmation, and still re-checks open files', async () => {
    const f = await fixture('review');
    await writeTree(f.home, { '.Trash/.keep': '' });
    const id = f.report.findings[0]!.id;
    const trash = fakeTrash(f.home);
    const unconfirmed = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report, trash }, { findingIds: [id], mode: 'trash' });
    expect(unconfirmed.items[0]!.status).toBe('skipped');
    const confirmation = { typed: 'delete', acknowledged: [id] };
    const inUse = await removeFindings(
      { ctx: f.ctx({ openFiles: [path.join(f.target, 'a.bin')] }), rules: [f.rule], report: f.report, trash },
      { findingIds: [id], mode: 'trash', confirmation },
    );
    expect(inUse.items[0]!.reason).toMatch(/files open/);
    const done = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report, trash }, { findingIds: [id], mode: 'trash', confirmation });
    expect(done.items[0]!.status).toBe('trashed');
  });

  const TRASH_OTHER = 'Finder reported it moved, but something else may have been moved to the Trash; '
    + 'check the Trash and use Put Back on anything you did not choose';

  it('fails an item still in its place after Finder reported its move: something else may have gone (checked-moves FR-009)', async () => {
    const f = await fixture();
    const before = await stat(f.target);
    const env = { ctx: f.ctx(), rules: [f.rule], report: f.report, trash: () => Promise.resolve() };
    const result = await removeFindings(env, { findingIds: [f.report.findings[0]!.id], mode: 'trash' });
    expect(result.items[0]).toEqual(expect.objectContaining({ status: 'failed', reason: TRASH_OTHER }));
    expect((await stat(f.target)).ino).toBe(before.ino);
    expect(await logEvents(f.home)).toEqual(['request', 'error']);
  });

  it('fails an item that left its place when the readable Trash does not hold it', async () => {
    const f = await fixture();
    await writeTree(f.home, { '.Trash/.keep': '' });
    const elsewhere = async (p: string): Promise<void> => {
      await rename(p, path.join(f.home, 'cache', 'somewhere'));
    };
    const result = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report, trash: elsewhere }, { findingIds: [f.report.findings[0]!.id], mode: 'trash' });
    expect(result.items[0]).toEqual(expect.objectContaining({ status: 'failed', reason: TRASH_OTHER }));
  });

  it('fails an item whose folder is a link after Finder reported its move', async () => {
    const f = await fixture();
    // Finder "moved" the path while ~/cache was a link: the item stayed in the real folder, which
    // another program then left behind the link.
    const swapped = async (): Promise<void> => {
      await rename(path.join(f.home, 'cache'), path.join(f.home, 'cache-real'));
      await mkdir(path.join(f.home, 'decoy'));
      await symlink(path.join(f.home, 'decoy'), path.join(f.home, 'cache'));
    };
    const result = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report, trash: swapped }, { findingIds: [f.report.findings[0]!.id], mode: 'trash' });
    expect(result.items[0]).toEqual(expect.objectContaining({ status: 'failed', reason: TRASH_OTHER }));
    expect(await exists(path.join(f.home, 'cache-real/tool/a.bin'))).toBe(true);
  });

  it('trusts a reported move when the Trash cannot be read and the place and folder look right', async () => {
    const f = await fixture();
    // No ~/.Trash at all reads like one that cannot be read: only the place and folder are checked.
    const away = async (p: string): Promise<void> => {
      await rename(p, path.join(f.home, 'gone-to-a-trash'));
    };
    const result = await removeFindings({ ctx: f.ctx(), rules: [f.rule], report: f.report, trash: away }, { findingIds: [f.report.findings[0]!.id], mode: 'trash' });
    expect(result.items[0]).toEqual(expect.objectContaining({ status: 'trashed' }));
  });

  it('skips an item whose folder became a link right before Finder\'s move, and calls no Trash', async () => {
    const f = await fixture();
    let called = false;
    const ctx = ctxBeforeMove(f, async () => {
      await rename(path.join(f.home, 'cache'), path.join(f.home, 'cache-real'));
      await symlink(path.join(f.home, 'cache-real'), path.join(f.home, 'cache'));
    });
    const trash = (): Promise<void> => {
      called = true;
      return Promise.resolve();
    };
    const result = await removeFindings({ ctx, rules: [f.rule], report: f.report, trash }, { findingIds: [f.report.findings[0]!.id], mode: 'trash' });
    expect(result.items[0]).toEqual(expect.objectContaining({ status: 'skipped', reason: 'A folder on the way is now a link' }));
    expect(called).toBe(false);
  });

  it('skips an item still in its place after Finder\'s move threw, and fails one that is gone', async () => {
    const f = await fixture();
    const id = f.report.findings[0]!.id;
    const refusing = { ctx: f.ctx(), rules: [f.rule], report: f.report, trash: () => Promise.reject(new Error('Finder refused the move')) };
    const kept = await removeFindings(refusing, { findingIds: [id], mode: 'trash' });
    expect(kept.items[0]).toEqual(expect.objectContaining({ status: 'skipped', reason: 'Finder refused the move' }));
    expect(await exists(path.join(f.target, 'a.bin'))).toBe(true);
    expect(await logEvents(f.home)).toEqual(['request', 'skip']);

    // Finder moved part of the way and then reported an error: the item is no longer in its place.
    const halfway = async (p: string): Promise<void> => {
      await rename(p, path.join(f.home, 'cache', 'somewhere'));
      throw new Error('Finder stopped halfway');
    };
    const gone = await removeFindings({ ...refusing, trash: halfway }, { findingIds: [id], mode: 'trash' });
    expect(gone.items[0]).toEqual(expect.objectContaining({ status: 'failed', reason: 'Finder stopped halfway' }));
    expect(await logEvents(f.home)).toEqual(['request', 'skip', 'request', 'error']);
  });

  it('skips an item that changed right before Finder\'s move, and leaves what stands there', async () => {
    const f = await fixture();
    await writeTree(f.home, { '.Trash/.keep': '' });
    let made = 0;
    const ctx = ctxBeforeMove(f, async () => {
      await rename(f.target, path.join(f.home, 'cache/tool-old'));
      await writeTree(f.home, { 'cache/tool/new.bin': 'made in the meantime' });
      made = (await stat(f.target)).ino;
    });
    const result = await removeFindings({ ctx, rules: [f.rule], report: f.report, trash: fakeTrash(f.home) }, { findingIds: [f.report.findings[0]!.id], mode: 'trash' });
    expect(result.items[0]).toEqual(expect.objectContaining({ status: 'skipped', reason: 'It changed since the scan; scan again' }));
    expect((await stat(f.target)).ino).toBe(made);
    expect(await logEvents(f.home)).toEqual(['request', 'skip']);
  });
});
