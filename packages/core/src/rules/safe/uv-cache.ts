import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { tildify } from '../../paths.ts';
import type { ProcessInfo } from '../../system/probe.ts';
import {
  blockWhileRunning,
  isMissingError,
  measureFor,
  perScan,
  plural,
  shownPath,
  systemPath,
  toolReportedFolder,
} from '../helpers.ts';
import { uvCandidates } from '../shared/tool-paths.ts';
import { EVIDENCE } from '../sources.ts';
import type { Rule, ScanContext } from '../types.ts';

/** Where uv keeps its cache when nothing else is set (uv's storage reference). */
const usualCache = (ctx: ScanContext): string => path.join(ctx.home, '.cache', 'uv');

/** Asks uv itself where its cache is, the folder `uv cache clean` empties. */
const uvCacheDir = perScan((ctx: ScanContext) => toolReportedFolder(ctx, {
  tool: 'uv',
  folder: 'cache',
  candidates: uvCandidates,
  args: ['cache', 'dir'],
  timeoutMs: 20_000,
  usual: usualCache(ctx),
  missing: 'uv has no cache folder',
}));

/**
 * Whether one uv.toml sets `link-mode = "symlink"`: `unreadable` when the file exists but cannot be
 * read. uv.toml is TOML, where a value may be quoted either way and followed by a comment, and the
 * setting may sit in a table (`[pip]`) or an inline table. Rather than parse all of that, any line
 * that names both `link-mode` and `symlink` counts: a false match only keeps the cache.
 */
async function linkModeInFile(file: string): Promise<'symlink' | 'other' | 'unreadable'> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    return isMissingError(error) ? 'other' : 'unreadable';
  }
  const named = text.split('\n').some((line) => {
    const code = line.trimStart();
    return !code.startsWith('#') && code.includes('link-mode') && code.includes('symlink');
  });
  return named ? 'symlink' : 'other';
}

/**
 * Where uv's link mode is set for every project (uv's documented user and system config files,
 * and the environment). With `symlink`, environments point into the cache. The system file is
 * read below the system root, so tests never read this Mac's `/etc`.
 */
async function symlinkModeOrigin(ctx: ScanContext): Promise<{ origin: string } | { unreadable: string } | null> {
  if (ctx.env['UV_LINK_MODE']?.trim() === 'symlink') {
    return { origin: 'UV_LINK_MODE' };
  }
  const configHome = ctx.env['XDG_CONFIG_HOME'] ?? path.join(ctx.home, '.config');
  const userFile = path.join(configHome, 'uv', 'uv.toml');
  const files = [
    { file: userFile, shown: tildify(userFile, ctx.home) },
    { file: systemPath(ctx, 'etc/uv/uv.toml'), shown: shownPath('etc/uv/uv.toml') },
  ];
  for (const { file, shown } of files) {
    const mode = await linkModeInFile(file);
    if (mode === 'symlink') {
      return { origin: shown };
    }
    if (mode === 'unreadable') {
      return { unreadable: shown };
    }
  }
  return null;
}

const isUv = (cache: string) => (proc: ProcessInfo): boolean => (
  /(^|\/)uvx?$/.test(proc.executable)
  // Tools started with uvx run from environments inside the cache.
  || proc.executable.startsWith(`${cache}/`)
  || proc.commandLine.includes(`${cache}/`)
);

export const uvCache: Rule = {
  id: 'package-caches/uv',
  // 2: a cache folder uv reports that cannot be read is "not checked", not "nothing found"; a
  // link-mode line with a comment or in a table still counts, and an unreadable uv.toml is "not checked".
  version: 2,
  list: 'safe',
  title: 'uv cache',
  why: 'Python packages uv downloaded and built, and the environments of tools run with uvx. uv calls '
    + 'its cache disposable and removes it itself with "uv cache clean".',
  after: 'Packages are downloaded and built again on the next install, and uvx tools set up again on their '
    + 'next run. Projects that set link-mode = "symlink" need "uv sync" again. uv deletes the cache for good, '
    + 'so it cannot go to quarantine.',
  action: { kind: 'command', tool: ['uv'], args: ['cache', 'clean'], permanent: true },
  sources: [
    { kind: 'official', title: 'Caching | uv', url: 'https://docs.astral.sh/uv/concepts/cache/' },
    { kind: 'official', title: 'Storage | uv', url: 'https://docs.astral.sh/uv/reference/storage/' },
  ],
  evidence: `${EVIDENCE}#3-uv-cache-uv-cache-dir-uv-cache-clean`,
  roots: () => [],
  // Only uv may change its cache, also when nothing is offered (link-mode = symlink): a custom
  // rule must not move it.
  claims: async (ctx) => {
    const cache = await uvCacheDir(ctx);
    return cache.status === 'ok' ? [cache.path, usualCache(ctx)] : [usualCache(ctx)];
  },
  find: async (ctx) => {
    const cache = await uvCacheDir(ctx);
    if (cache.status !== 'ok') {
      return cache;
    }
    const linkMode = await symlinkModeOrigin(ctx);
    if (linkMode !== null && 'unreadable' in linkMode) {
      return { status: 'not-checked', reason: `${linkMode.unreadable} could not be read, so whether uv links environments to its cache is unknown` };
    }
    if (linkMode !== null) {
      return { status: 'none', reason: `uv links environments to its cache (link-mode = symlink in ${linkMode.origin}), so its cache is not offered` };
    }
    let size;
    try {
      size = await measureFor(ctx, cache.path);
    } catch {
      return { status: 'not-checked', reason: 'uv\'s cache folder could not be read' };
    }
    if (size.files === 0) {
      return { status: 'none', reason: 'uv\'s cache is empty' };
    }
    return {
      status: 'found',
      candidates: [{
        key: 'cache',
        bytes: size.bytes,
        measuredPath: cache.path,
        facts: [
          `Cache folder from "uv cache dir": ${tildify(cache.path, ctx.home)}`,
          plural(size.files, 'file', 'files'),
          'No link-mode = symlink in uv\'s user or system settings',
        ],
        blockedBy: await blockWhileRunning(ctx, 'uv', isUv(cache.path)),
      }],
    };
  },
};
