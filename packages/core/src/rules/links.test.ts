// Constitution II: every rule has a negative test with a symbolic link. For each Safe or Needs
// review rule that moves folders to quarantine, the item it offers is replaced by a link to a real
// folder with the same contents outside the home folder: the rule must not propose it at all. Each
// row first checks that the same fixture without the link is offered, so a wrong fixture cannot
// pass. Rules whose own test files already do this are listed in COVERED_ELSEWHERE.
import { lutimes, symlink, utimes } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { scan } from '../scanner.ts';
import type { FakeSystemOptions } from '../testing/fake-system.ts';
import { makeTempDir, writeTree } from '../testing/fixture.ts';
import { RULES } from './index.ts';
import { testContext } from './test-context.ts';
import type { ScanContext } from './types.ts';

type Tree = Record<string, string | number | null>;

interface Row {
  id: string;
  /** The fixture, relative to the home folder. */
  tree: Tree;
  /** The folder the rule offers, relative to the home folder; it becomes the link. */
  target: string;
  /** What the fake system and context say, given the home folder. */
  setup?: (home: string) => { system?: FakeSystemOptions; extra?: Partial<ScanContext> };
  /** Called with the real folder the target's contents are in, and the link if there is one. */
  prepare?: (folder: string, link: string | null) => Promise<void>;
}

/** Sets a folder, its direct entries and the link to it (if any) to `days` days ago. */
async function ageShallow(folder: string, entries: string[], link: string | null, days: number): Promise<void> {
  const when = new Date(Date.now() - days * 86_400_000);
  for (const target of [...entries.map((name) => path.join(folder, name)), folder]) {
    await utimes(target, when, when);
  }
  if (link !== null) {
    // Aged too, so the link is refused for being a link, not for looking recently used.
    await lutimes(link, when, when);
  }
}

const IDE = 'Applications/IntelliJ IDEA.app';

const ROWS: Row[] = [
  { id: 'package-caches/npm', tree: { '.npm/_cacache/index-v5/a': 'x' }, target: '.npm/_cacache' },
  { id: 'package-caches/npx', tree: { '.npm/_npx/abc123/package.json': '{}' }, target: '.npm/_npx' },
  { id: 'package-caches/pip', tree: { 'Library/Caches/pip/http-v2/a': 'x' }, target: 'Library/Caches/pip' },
  { id: 'package-caches/yarn-classic', tree: { 'Library/Caches/Yarn/v6/a': 'x' }, target: 'Library/Caches/Yarn' },
  { id: 'package-caches/homebrew', tree: { 'Library/Caches/Homebrew/downloads/a': 'x' }, target: 'Library/Caches/Homebrew' },
  {
    id: 'package-caches/jsii',
    tree: { 'Library/Caches/com.amazonaws.jsii/package-cache/a': 'x' },
    target: 'Library/Caches/com.amazonaws.jsii',
  },
  {
    id: 'app-caches/google-chrome',
    tree: { 'Library/Caches/Google/Chrome/Default/Cache/data': 1000 },
    target: 'Library/Caches/Google/Chrome',
  },
  {
    id: 'app-caches/update-downloads',
    tree: {
      'Library/Caches/com.example.editor.ShipIt/ShipItState.plist': 'x',
      'Library/Caches/com.example.editor.ShipIt/update.abc123/Editor.zip': 1000,
    },
    target: 'Library/Caches/com.example.editor.ShipIt',
  },
  {
    id: 'ide-caches/jetbrains-old-versions',
    tree: {
      [`${IDE}/Contents/Resources/product-info.json`]: JSON.stringify({ dataDirectoryName: 'IntelliJIdea2025.1' }),
      'Library/Caches/JetBrains/IntelliJIdea2025.1/index/x': 'x',
      'Library/Caches/JetBrains/IntelliJIdea2024.3/index/x': 'x',
    },
    target: 'Library/Caches/JetBrains/IntelliJIdea2024.3',
    setup: (home) => ({
      // Spotlight lists the installed IDE, so the list of installed versions is complete.
      system: {
        tool: (candidates) => (candidates[0] === '/usr/bin/mdfind'
          ? { exitCode: 0, stdout: `${path.join(home, IDE)}\n` }
          : null),
      },
      extra: { appFolders: [path.join(home, 'Applications')] },
    }),
    prepare: (folder, link) => ageShallow(folder, ['index'], link, 200),
  },
  {
    id: 'developer/playwright-old-browsers',
    tree: {
      'Library/Caches/ms-playwright/.links': null,
      'Library/Caches/ms-playwright/chromium-1100/x': 'x',
      'Library/Caches/ms-playwright/chromium-1300/x': 'x',
    },
    target: 'Library/Caches/ms-playwright/chromium-1100',
  },
  // Needs review
  { id: 'package-caches/maven-repository', tree: { '.m2/repository/org/example/a.jar': 'x' }, target: '.m2/repository' },
  { id: 'package-caches/gradle', tree: { '.gradle/caches/modules-2/a': 'x' }, target: '.gradle/caches' },
  { id: 'package-caches/yarn-berry', tree: { '.yarn/berry/cache/lodash-npm-4.17.21.zip': 'x' }, target: '.yarn/berry/cache' },
  {
    id: 'ml-models/huggingface',
    tree: { '.cache/huggingface/hub/models--org--model/blobs/a': 'x' },
    target: '.cache/huggingface/hub',
  },
  {
    id: 'ml-models/ollama',
    tree: { '.ollama/models/blobs/sha256-a': 'x', '.ollama/models/manifests/registry.ollama.ai/library/m/latest': '{}' },
    target: '.ollama/models',
  },
  { id: 'ml-models/lmstudio', tree: { '.lmstudio/models/publisher/model/a.gguf': 'x' }, target: '.lmstudio/models' },
  {
    id: 'tool-old-versions/nvm',
    tree: {
      '.nvm/nvm.sh': '#',
      '.nvm/alias/default': '22',
      '.nvm/versions/node/v16.20.2/bin/node': 'x',
      '.nvm/versions/node/v22.23.2/bin/node': 'x',
    },
    target: '.nvm/versions/node/v16.20.2',
  },
  { id: 'downloads/installers', tree: { 'Downloads/Old.dmg': 1000 }, target: 'Downloads/Old.dmg', prepare: (file) => age(file, 60) },
  {
    id: 'ide-caches/jetbrains-installed',
    tree: {
      [`${IDE}/Contents/Resources/product-info.json`]: JSON.stringify({ dataDirectoryName: 'IntelliJIdea2025.1' }),
      'Library/Caches/JetBrains/IntelliJIdea2025.1/caches/x': 'x',
    },
    target: 'Library/Caches/JetBrains/IntelliJIdea2025.1/caches',
    setup: (home) => ({
      system: {
        tool: (candidates) => (candidates[0] === '/usr/bin/mdfind'
          ? { exitCode: 0, stdout: `${path.join(home, IDE)}\n` }
          : null),
      },
      extra: { appFolders: [path.join(home, 'Applications')] },
    }),
  },
  {
    id: 'developer/xcode-derived-data',
    tree: { 'Library/Developer/Xcode/DerivedData/App-abc/Build/x': 'x' },
    target: 'Library/Developer/Xcode/DerivedData',
  },
];

/** Rules whose symbolic-link cases are tested next to the rule, where the fixture is built anyway. */
const COVERED_ELSEWHERE: Record<string, string> = {
  'app-leftovers/caches': 'review/app-leftovers.test.ts',
  'app-leftovers/app-support': 'review/app-leftovers.test.ts (the same check as caches)',
  'app-leftovers/containers': 'review/app-leftovers.test.ts (the same check as caches)',
  'app-caches/unnamed': 'review/home-rules.test.ts',
  'logs/crash-reports-old': 'review/home-rules.test.ts',
  'logs/user-logs-old': 'review/home-rules.test.ts (crash reports; both log rules read entries through oldEntries, which skips links)',
  'backups/ios-old': 'review/home-rules.test.ts',
  'package-caches/poetry': 'review/tool-cache-parts.test.ts',
  'package-caches/deno': 'review/tool-cache-parts.test.ts',
  'package-caches/pipx-run': 'review/tool-cache-parts.test.ts',
  'project-artifacts/node-modules': 'review/stale-node-modules.test.ts',
  'project-artifacts/python-venv': 'review/project-artifacts.test.ts',
  'project-artifacts/build-output': 'review/project-artifacts.test.ts (the walk never follows a link, shared with python-venv)',
};

/** Sets a file or folder to `days` days ago. */
async function age(target: string, days: number): Promise<void> {
  const when = new Date(Date.now() - days * 86_400_000);
  await utimes(target, when, when);
}

/**
 * The fixture on a new fake home; with `link`, the target's contents live outside it, linked in.
 * A target that is a file in the tree (an installer) is linked as a file.
 */
async function fixture(row: Row, link: boolean): Promise<ScanContext> {
  const home = await makeTempDir('mac-cleaner-home-');
  const { system, extra } = row.setup?.(home) ?? {};
  const ctx = await testContext(system, { ...extra, home });
  const prefix = `${row.target}/`;
  const isInside = (p: string): boolean => p === row.target || p.startsWith(prefix);
  const inside = Object.fromEntries(Object.entries(row.tree).filter(([p]) => isInside(p)));
  const around = Object.fromEntries(Object.entries(row.tree).filter(([p]) => !isInside(p)));
  await writeTree(home, around);
  let folder = path.join(home, row.target);
  let linkPath: string | null = null;
  if (link) {
    const outside = await makeTempDir('mac-cleaner-link-target-');
    const file = inside[row.target];
    if (file === undefined) {
      folder = outside;
      await writeTree(folder, Object.fromEntries(Object.entries(inside).map(([p, v]) => [p.slice(prefix.length), v])));
    } else {
      folder = path.join(outside, path.basename(row.target));
      await writeTree(outside, { [path.basename(row.target)]: file });
    }
    await writeTree(home, { [path.dirname(row.target)]: null });
    linkPath = path.join(home, row.target);
    await symlink(folder, linkPath);
  } else {
    await writeTree(home, inside);
  }
  await row.prepare?.(folder, linkPath);
  return ctx;
}

describe('rules and symbolic links', () => {
  it('has a row for every Safe or Needs review rule that moves folders to quarantine', () => {
    const ids = RULES
      .filter((r) => r.origin === undefined && r.list !== 'system' && r.action.kind === 'quarantine')
      .map((r) => r.id)
      .sort();
    expect([...ROWS.map((row) => row.id), ...Object.keys(COVERED_ELSEWHERE)].sort()).toEqual(ids);
  });

  for (const row of ROWS) {
    it(`${row.id}: offers the folder, but not a symbolic link in its place`, async () => {
      const rule = RULES.find((r) => r.id === row.id);
      expect(rule).toBeDefined();
      const shown = `~/${row.target}`;
      const real = await scan([rule!], await fixture(row, false));
      expect(real.findings.map((f) => f.displayPath)).toContain(shown);
      const linked = await scan([rule!], await fixture(row, true));
      expect(linked.findings).toEqual([]);
      // The rule itself leaves the link alone; the scanner's own refusal (an error) is only the
      // second line of defence.
      expect(linked.errors).toEqual([]);
    });
  }
});
