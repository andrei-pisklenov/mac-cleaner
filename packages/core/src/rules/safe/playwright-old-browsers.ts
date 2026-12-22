import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

import { formatNumber } from '../../format.ts';
import { blockWhileRunning, isMissingError, isRealFolder, perScan, plural, resolveToolLocation } from '../helpers.ts';
import { EVIDENCE } from '../sources.ts';
import type { Candidate, Rule, ScanContext } from '../types.ts';

/** A browser build folder: chromium-1254, chromium_headless_shell-1254, firefox-1572, ffmpeg-1013. */
const BUILD_FOLDER = /^([a-z][a-z_]*)-(\d+)$/;

interface Descriptor {
  name?: unknown;
  revision?: unknown;
  revisionOverrides?: unknown;
}

/** Folder names a playwright-core install may use: every browser and revision it lists. */
export function referencedFolders(browsersJson: string): string[] {
  const parsed = JSON.parse(browsersJson) as { browsers?: Descriptor[] };
  const folders: string[] = [];
  for (const browser of parsed.browsers ?? []) {
    if (typeof browser.name !== 'string') {
      continue;
    }
    const base = browser.name.replace(/-/g, '_');
    const revisions = [browser.revision];
    // Per-platform overrides (older macOS versions use older builds): keep those too.
    if (typeof browser.revisionOverrides === 'object' && browser.revisionOverrides !== null) {
      revisions.push(...Object.values(browser.revisionOverrides as Record<string, unknown>));
    }
    for (const revision of revisions) {
      if (typeof revision === 'string' && /^\d+$/.test(revision)) {
        folders.push(`${base}-${revision}`);
      }
    }
  }
  return folders;
}

interface LinkScan {
  referenced: Set<string>;
  projects: number;
  /** A project link or its browser list could not be read: then nothing is offered. */
  unreadable: number;
}

/**
 * Whether the playwright-core folder a `.links` record names is still there. Only "does not exist"
 * counts as gone; a folder that cannot be looked at (no permission) may still need its builds.
 * `stat` follows a symbolic link, as Playwright does when it reads the folder's browsers.json.
 */
async function linkTargetState(target: string): Promise<'project' | 'gone' | 'unreadable'> {
  if (!path.isAbsolute(target)) {
    return 'gone';
  }
  try {
    return (await stat(target)).isDirectory() ? 'project' : 'gone';
  } catch (error) {
    return isMissingError(error) ? 'gone' : 'unreadable';
  }
}

/**
 * Playwright records every project that installed browsers as a file in `.links`, holding the
 * path of that project's playwright-core. A build is in use when any of them lists it, the same
 * way Playwright's own cleanup decides.
 */
async function scanLinks(browsersRoot: string): Promise<LinkScan | null> {
  const result: LinkScan = { referenced: new Set(), projects: 0, unreadable: 0 };
  let links: string[];
  try {
    links = await readdir(path.join(browsersRoot, '.links'));
  } catch {
    return null; // Without the list of projects, any build may be in use.
  }
  for (const link of links) {
    let target: string;
    try {
      target = (await readFile(path.join(browsersRoot, '.links', link), 'utf8')).trim();
    } catch {
      result.unreadable += 1;
      continue;
    }
    const state = await linkTargetState(target);
    if (state === 'gone') {
      continue; // The project is gone: it no longer needs anything.
    }
    if (state === 'unreadable') {
      result.unreadable += 1;
      continue;
    }
    result.projects += 1;
    try {
      for (const folder of referencedFolders(await readFile(path.join(target, 'browsers.json'), 'utf8'))) {
        result.referenced.add(folder);
      }
    } catch {
      result.unreadable += 1;
    }
  }
  return result;
}

const location = perScan((ctx: ScanContext): ReturnType<typeof resolveToolLocation> => {
  const configured = ctx.env['PLAYWRIGHT_BROWSERS_PATH'];
  return resolveToolLocation(ctx, {
    // "0" means "inside each project", not a shared folder.
    configured: [{ value: configured === '0' ? null : configured ?? null, origin: 'PLAYWRIGHT_BROWSERS_PATH' }],
    fallback: '~/Library/Caches/ms-playwright',
    markers: ['.links'],
  });
});

export const playwrightOldBrowsers: Rule = {
  id: 'developer/playwright-old-browsers',
  // 3: a project folder that cannot be looked at makes the rule "not checked", not "gone".
  version: 3,
  list: 'safe',
  title: 'Old Playwright browsers',
  why: 'Browser builds Playwright downloaded that none of your projects uses any more. Playwright removes '
    + 'such builds itself when a project stops needing them; these were left behind.',
  after: 'If an old project still needs one, "npx playwright install" downloads it again (about 300 MB).',
  action: { kind: 'quarantine' },
  sources: [{ kind: 'official', title: 'Browsers | Playwright', url: 'https://playwright.dev/docs/browsers' }],
  evidence: `${EVIDENCE}#20-old-playwright-browsers-librarycachesms-playwright`,
  roots: async (ctx) => [(await location(ctx)).path],
  claims: async (ctx) => [(await location(ctx)).path],
  find: async (ctx) => {
    const { path: root, facts } = await location(ctx);
    if (!(await isRealFolder(root))) {
      return { status: 'none', reason: 'No Playwright browsers folder' };
    }
    const links = await scanLinks(root);
    if (links === null) {
      return { status: 'not-checked', reason: 'Playwright\'s list of projects (.links) could not be read' };
    }
    if (links.unreadable > 0) {
      return {
        status: 'not-checked',
        reason: links.unreadable === 1
          ? 'A project that uses Playwright, or its browser list, could not be read'
          : `${formatNumber(links.unreadable)} projects that use Playwright, or their browser lists, could not be read`,
      };
    }
    const builds = (await readdir(root))
      .map((name) => ({ name, match: BUILD_FOLDER.exec(name) }))
      .filter((b): b is { name: string; match: RegExpExecArray } => b.match !== null);
    // Also keep the newest build of each browser, whether a project lists it or not.
    const newest = new Map<string, number>();
    for (const { match } of builds) {
      const [, browser = '', revision = '0'] = match;
      newest.set(browser, Math.max(newest.get(browser) ?? 0, Number(revision)));
    }
    const blockedBy = await blockWhileRunning(ctx, 'Playwright', (proc) => /playwright/i.test(proc.commandLine));
    const candidates: Candidate[] = [];
    for (const { name, match } of builds) {
      const [, browser = '', revision = '0'] = match;
      if (links.referenced.has(name) || newest.get(browser) === Number(revision)) {
        continue;
      }
      const folder = path.join(root, name);
      if (!(await isRealFolder(folder))) {
        continue;
      }
      candidates.push({
        key: path.relative(ctx.home, folder),
        title: `Playwright ${name}`,
        path: folder,
        facts: [
          ...facts,
          `No project that uses Playwright lists ${name} (${plural(links.projects, 'project', 'projects')} checked)`,
          `A newer ${browser} build (${String(newest.get(browser))}) is kept`,
        ],
        blockedBy,
      });
    }
    return candidates.length === 0
      ? { status: 'none', reason: `Every browser build is the newest of its browser or listed by a project that uses Playwright (${plural(links.projects, 'project', 'projects')} checked)` }
      : { status: 'found', candidates };
  },
};
