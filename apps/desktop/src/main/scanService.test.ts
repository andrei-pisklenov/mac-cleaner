import { mkdir, symlink } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type { CleanupOption, Exclusion, Finding, Rule } from '@mac-cleaner/core';
import { makeTempDir, writeTree } from '@mac-cleaner/core/testing';

import { sourceUrlAllowlist, toFindingView } from './scanService.ts';
import type { ScanService } from './scanService.ts';
import { testScanner } from './testServices.ts';

const finding: Finding = {
  id: 'package-caches/npm:.npm/_cacache',
  ruleId: 'package-caches/npm',
  ruleVersion: 1,
  list: 'safe',
  title: 'npm cache',
  path: '/Users/test/.npm/_cacache',
  displayPath: '~/.npm/_cacache',
  bytes: 1000,
  files: 3,
  partial: false,
  facts: ['f'],
  blockedBy: [],
  warnings: [],
  action: { kind: 'quarantine' },
  why: 'w',
  after: 'a',
  sources: [{ kind: 'official', title: 't', url: 'https://example.com/docs' }],
  evidence: 'docs/rules-evidence.md#1',
};

describe('toFindingView', () => {
  it('passes the protected-place mark on as a yes or no', () => {
    expect(toFindingView(finding).privacyProtected).toBe(false);
    expect(toFindingView({ ...finding, privacyProtected: true }).privacyProtected).toBe(true);
    expect(toFindingView(finding).countedElsewhere).toBe(false);
    expect(toFindingView({ ...finding, countedElsewhere: true }).countedElsewhere).toBe(true);
  });

  it('never passes the absolute path to the window', () => {
    const view = toFindingView(finding);
    expect(view.displayPath).toBe('~/.npm/_cacache');
    expect(JSON.stringify(view)).not.toContain('/Users/test');
  });

  it('passes Created and Updated as ISO dates, null when unknown', () => {
    const dated = { ...finding, created: '2024-03-02T10:00:00.000Z', newestChange: '2026-07-01T08:00:00.000Z' };
    expect(toFindingView(dated)).toMatchObject({ created: '2024-03-02T10:00:00.000Z', newestChange: '2026-07-01T08:00:00.000Z' });
    // The test finding has neither date.
    expect(toFindingView(finding)).toMatchObject({ created: null, newestChange: null });
  });

  it('passes on whether the size is a lower bound or unknown', () => {
    expect(toFindingView(finding)).toMatchObject({ partial: false, sizeUnknown: false });
    expect(toFindingView({ ...finding, partial: true })).toMatchObject({ partial: true, sizeUnknown: false });
    expect(toFindingView({ ...finding, bytes: 0, sizeUnknown: true })).toMatchObject({ bytes: 0, sizeUnknown: true });
  });

  it('maps the action to how removal works', () => {
    expect(toFindingView(finding).removal).toBe('quarantine');
    expect(toFindingView({ ...finding, action: { kind: 'command', tool: ['docker'], args: [], permanent: true } }).removal)
      .toBe('permanent');
    expect(toFindingView({ ...finding, action: { kind: 'report' } }).removal).toBe('report');
  });

  it('names the tool command of a tool-command item, and nothing for path items', () => {
    const command = { ...finding, action: { kind: 'command' as const, tool: ['docker'], args: ['builder', 'prune', '--all', '--force'], permanent: true as const } };
    expect(toFindingView(command).toolCommand).toBe('docker builder prune --all --force');
    expect(toFindingView(finding).toolCommand).toBeNull();
  });
});

describe('cleanup commands', () => {
  const option = (name: string): CleanupOption => ({
    id: `models/one/${name}`,
    template: 'models/one',
    group: 'Models',
    title: name,
    command: `tool rm ${name}`,
    effect: 'deletes',
    deletes: 'd',
    stays: 's',
    asksFirst: false,
    getBack: 'g',
    frees: null,
  });

  it('reach the window with their explanations', () => {
    expect(toFindingView(finding)).toMatchObject({ cleanup: [], cleanupNote: null });
    const view = toFindingView({ ...finding, cleanup: [option('a')], cleanupNote: 'First this.' });
    expect(view.cleanupNote).toBe('First this.');
    expect(view.cleanup).toEqual([{
      id: 'models/one/a',
      group: 'Models',
      title: 'a',
      command: 'tool rm a',
      replace: null,
      effect: 'deletes',
      deletes: 'd',
      stays: 's',
      asksFirst: false,
      getBack: 'g',
      warning: null,
      frees: null,
    }]);
  });

  it('are copied by ID from the latest scan, never another one\'s', async () => {
    const home = await makeTempDir();
    let names = ['a', 'b'];
    const rule: Rule = {
      id: 'test/models',
      version: 1,
      list: 'review',
      title: 'T',
      why: 'w',
      after: 'a',
      evidence: 'e',
      sources: [],
      action: { kind: 'report' },
      cleanup: [{ ...option('NAME'), id: 'models/one' }],
      roots: () => [],
      find: () => Promise.resolve({
        status: 'found',
        candidates: [{ key: 'store', bytes: 1, facts: [], blockedBy: [], cleanup: names.map(option) }],
      }),
    };
    const service = testScanner(home, { rules: [rule], appFolders: [], exclusions: () => [] });
    expect(service.commandOf('test/models:store', 'models/one/a')).toBeNull();
    await service.run(() => undefined);
    expect(service.commandOf('test/models:store', 'models/one/a')).toBe('tool rm a');
    expect(service.commandOf('test/models:store', null)).toBeNull();
    expect(service.commandOf('test/models:other', 'models/one/a')).toBeNull();
    // A scan that finished after the window showed the first one.
    names = ['b'];
    await service.run(() => undefined);
    expect(service.commandOf('test/models:store', 'models/one/a')).toBeNull();
    expect(service.commandOf('test/models:store', 'models/one/b')).toBe('tool rm b');
  });
});

describe('sourceUrlAllowlist', () => {
  it('contains exactly the rules’ source URLs', () => {
    const rule = { sources: [{ kind: 'official', title: 't', url: 'https://example.com/a' }] } as unknown as Rule;
    const allow = sourceUrlAllowlist([rule]);
    expect(allow.has('https://example.com/a')).toBe(true);
    expect(allow.has('https://example.com/a?x=1')).toBe(false);
    expect(allow.has('file:///etc/passwd')).toBe(false);
  });
});

describe('ScanService with exclusions', () => {
  async function scanned(exclusions: Exclusion[]): Promise<ScanService> {
    const home = await makeTempDir();
    await writeTree(home, { 'cache/a/x.bin': 1000, 'cache/b/x.bin': 1000 });
    const rule: Rule = {
      id: 'test/cache',
      version: 1,
      list: 'safe',
      title: 'Test cache',
      why: 'w',
      after: 'a',
      action: { kind: 'quarantine' },
      sources: [],
      evidence: 'e',
      roots: () => [path.join(home, 'cache')],
      find: () => Promise.resolve({
        status: 'found',
        candidates: ['a', 'b'].map((name) => ({ key: `cache/${name}`, path: path.join(home, 'cache', name), facts: [], blockedBy: [], ...(name === 'b' ? { countedElsewhere: true as const } : {}) })),
      }),
    };
    const service = testScanner(home, {
      rules: [rule],
      appFolders: [],
      exclusions: () => exclusions,
    });
    expect((await service.run(() => undefined)).status).toBe('done');
    return service;
  }

  it('hides an excluded item from the report, from Finder and from removal, and counts it', async () => {
    const exclusions: Exclusion[] = [];
    const service = await scanned(exclusions);
    expect(service.reportView()?.findings).toHaveLength(2);
    const target = service.describeExclusion({ kind: 'finding', id: 'test/cache:cache/a' }, new Date('2026-12-04T00:00:00Z'));
    expect(target).toMatchObject({ kind: 'finding', title: 'Test cache', displayPath: '~/cache/a', ruleTitle: 'Test cache' });
    exclusions.push(target!);
    expect(service.reportView()?.findings.map((f) => f.id)).toEqual(['test/cache:cache/b']);
    expect(service.reportView()?.hidden).toEqual([{ list: 'safe', items: 1, bytes: expect.any(Number) as unknown }]);
    expect(service.latestReport?.findings.map((f) => f.id)).toEqual(['test/cache:cache/b']);
    // An item something else already counts adds nothing to the hidden total either.
    const [before] = service.reportView()!.hidden;
    exclusions.push(service.describeExclusion({ kind: 'finding', id: 'test/cache:cache/b' }, new Date('2026-12-04T00:00:00Z'))!);
    expect(service.reportView()?.hidden).toEqual([{ ...before, items: 2 }]);
    exclusions.pop();
    expect(service.pathOf('test/cache:cache/a')).toBeNull();
    // Undo: the item is back at once, without a new scan.
    exclusions.length = 0;
    expect(service.reportView()?.findings).toHaveLength(2);
  });

  it('describes rules from the rule list and refuses unknown targets', async () => {
    const service = await scanned([]);
    expect(service.describeExclusion({ kind: 'rule', id: 'test/cache' }, new Date())).toMatchObject({ kind: 'rule', displayPath: null });
    expect(service.describeExclusion({ kind: 'rule', id: 'nope' }, new Date())).toBeNull();
    expect(service.describeExclusion({ kind: 'finding', id: 'test/cache:cache/zzz' }, new Date())).toBeNull();
    expect(service.describeExclusion({ kind: 'group', id: 'test/cache#x' }, new Date())).toBeNull();
  });
});

describe('ScanService apps', () => {
  it('reads Homebrew casks only from the Caskroom folders it is given, as app removal does', async () => {
    const home = await makeTempDir();
    await writeTree(home, { 'Applications/Tool.app/Contents/MacOS/Tool': 1000 });
    const caskroom = path.join(home, 'Caskroom');
    await mkdir(path.join(caskroom, 'tool', '1.0'), { recursive: true });
    await symlink(path.join(home, 'Applications', 'Tool.app'), path.join(caskroom, 'tool', '1.0', 'Tool.app'));
    interface Origin { origin: string; homebrewCask: string | null }
    const appsWith = async (caskroomRoots: readonly string[]): Promise<Origin[]> => {
      const service = testScanner(home, {
        rules: [],
        appFolders: [path.join(home, 'Applications')],
        caskroomRoots,
      });
      expect((await service.run(() => undefined)).status).toBe('done');
      return service.apps.map((a) => ({ origin: a.origin, homebrewCask: a.homebrewCask }));
    };
    expect(await appsWith([caskroom])).toEqual([{ origin: 'homebrew', homebrewCask: 'tool' }]);
    expect(await appsWith([])).toEqual([{ origin: 'other', homebrewCask: null }]);
  });
});

describe('ScanService problem messages', () => {
  it('replaces the home folder with ~ in a rule\'s error, also at the end of the message', async () => {
    const home = await makeTempDir();
    const rule: Rule = {
      id: 'test/broken',
      version: 1,
      list: 'safe',
      title: 'Broken rule',
      why: 'w',
      after: 'a',
      action: { kind: 'quarantine' },
      sources: [],
      evidence: 'e',
      roots: () => [home],
      find: () => Promise.reject(new Error(`cannot read ${home}`)),
    };
    const service = testScanner(home, {
      rules: [rule],
      appFolders: [],
    });
    expect((await service.run(() => undefined)).status).toBe('done');
    expect(service.reportView()?.errors.map((e) => e.message)).toEqual(['cannot read ~']);
  });
});

describe('a folder macOS does not answer for', () => {
  it('shows what the scan waits for, and lists the folder as not checked', async () => {
    const home = await makeTempDir();
    const report = {
      version: 1 as const,
      startedAt: '2026-12-28T10:00:00.000Z',
      finishedAt: '2026-12-28T10:01:00.000Z',
      findings: [],
      notChecked: [{ ruleId: 'skipped-folder', message: '~/stuck: macOS did not answer within 20 seconds' }],
      nothingFound: [],
      errors: [],
    };
    const never = (): Promise<never> => Promise.reject(new Error('not used'));
    const service = testScanner(home, {
      runner: {
        findAgain: never,
        appAgain: never,
        measureTree: never,
        scan: (_ids, _context, _apps, hooks) => {
          hooks?.onProgress?.({ phase: 'rules', done: 1, total: 40, ruleId: 'package-caches/npm' });
          hooks?.onWaiting?.(path.join(home, 'stuck'));
          hooks?.onWaiting?.(null);
          return Promise.resolve({ report, apps: [] });
        },
      },
    });
    const seen: unknown[] = [];
    const result = await service.run((progress) => seen.push(progress));
    expect(seen).toEqual([null, '~/stuck', null].map((waitingFor) => (
      { phase: 'rules', done: 1, total: 40, current: 'npm cache', waitingFor }
    )));
    expect(result.status === 'done' && result.report.notChecked).toEqual([
      { ruleId: 'skipped-folder', ruleTitle: 'Skipped folder', message: '~/stuck: macOS did not answer within 20 seconds' },
    ]);
  });
});
