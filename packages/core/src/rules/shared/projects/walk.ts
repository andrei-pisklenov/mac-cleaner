// The project walk: one walk of the home folder per scan, shared by the rules that look at
// projects. It collects node_modules folders next to a package.json (stale-node-modules), folders
// named like build output or a virtual environment next to a manifest (project-artifacts), .nvmrc
// files (nvm-old-versions) and the targets of symbolic links with those names. It reads metadata
// only and never runs a tool. Its neighbours tell whether a project is still in use: lockfiles.ts,
// git.ts and activity.ts read a few small files (package.json, .gitignore, the git index) and
// never open anything inside node_modules.
import type { BigIntStats, Dirent } from 'node:fs';
import path from 'node:path';

import { contentsDenied, SYNCED_TOP } from '../../../deny.ts';
import { createLimiter } from '../../../limit.ts';
import { lstat, noticingSkipped, readdir } from '../../../reads.ts';
import { realPathOrNull } from '../../../realpath.ts';
import { isMissingError, perScan } from '../../helpers.ts';
import type { ScanContext } from '../../types.ts';

/** How deep below the home folder a node_modules folder may be (measured: 11 on a busy Mac). */
const MAX_DEPTH = 14;
/** The search stops after this many folders; the rule then reports "not checked". */
const MAX_FOLDERS = 2_000_000;

/** Top-level folders of the home folder the search never enters. */
const SKIPPED_TOP = new Set(['library', 'applications']);
/** Bundles that ship their own node_modules (apps, VS Code test downloads) or hold user data. */
const PACKAGE_SUFFIXES = ['.app', '.framework', '.bundle', '.xcarchive', '.photoslibrary', '.musiclibrary'];

/**
 * Folder names the walk notes as possible build output when a matching manifest sits beside them
 * (`project-artifacts.ts` decides). Symbolic links with these names are recorded like node_modules links.
 */
const ARTIFACT_NAMES = new Set(['.venv', 'target', 'dist', 'build']);
/** Files beside an artifact folder that the rules look at (manifests and lockfiles). */
const PROJECT_FILES = new Set([
  'package.json',
  'pyproject.toml',
  'setup.py',
  'setup.cfg',
  'Pipfile',
  'Pipfile.lock',
  'uv.lock',
  'poetry.lock',
  'pdm.lock',
  'pylock.toml',
  'Cargo.toml',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'settings.gradle',
  'settings.gradle.kts',
]);
/** Requirements files that pin a Python project's packages (pip's and PEP 751's). */
export const REQUIREMENTS = /^(requirements.*\.txt|pylock\..+\.toml)$/;
/** Files that make a folder a Python project. */
export const PYTHON_MANIFESTS = ['pyproject.toml', 'setup.py', 'setup.cfg', 'Pipfile'];

/**
 * Tool-owned output folders that are never entered by the walks: a Python virtual environment
 * next to a Python manifest, Cargo's and Maven's `target`. They can hold hundreds of thousands of files.
 */
export function isToolOutput(name: string, siblings: ReadonlySet<string>): boolean {
  if (name === '.venv') {
    return PYTHON_MANIFESTS.some((m) => siblings.has(m))
      || [...siblings].some((n) => REQUIREMENTS.test(n));
  }
  return name === 'target' && (siblings.has('Cargo.toml') || siblings.has('pom.xml'));
}

export interface FoundArtifact {
  /** The folder (`.venv`, `target`, `dist`, `build`; real path). */
  path: string;
  /** The folder holding it. */
  project: string;
  /** Manifests, lockfiles and requirements files beside it. */
  beside: string[];
}

interface FoundModules {
  /** The node_modules folder (real path). */
  modules: string;
  /** The folder holding it and its package.json. */
  project: string;
}

interface Discovery {
  /** Top-level folders of the home folder that were searched: the rule's roots. */
  roots: string[];
  found: FoundModules[];
  /** Folders named like build output, with a manifest or lockfile beside them. */
  artifacts: FoundArtifact[];
  /** `.nvmrc` files in the folders the walk visited. */
  nvmrcFiles: string[];
  /**
   * Real paths that symbolic links named node_modules (or like build output) point to. Removing such a folder (or one
   * holding it) would break the project that links to it, so it is never offered.
   */
  linkTargets: string[];
  /** The search stopped early (too many folders, or aborted). */
  truncated: boolean;
  /**
   * Folders the search could not enter for a reason other than "gone" (no permission, for example
   * ~/Documents without Full Disk Access): what is inside them was not seen. Real paths, sorted.
   */
  unreadable: string[];
  /** Some of `unreadable` are folders macOS did not answer for (reads.ts). */
  blocked: boolean;
}

function isPackage(name: string): boolean {
  const lower = name.toLowerCase();
  return PACKAGE_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

/** The top-level folders of the home folder that the search may enter; null when the home folder cannot be listed. */
async function searchRoots(ctx: ScanContext): Promise<string[] | null> {
  let entries: Dirent[];
  try {
    entries = await readdir(ctx.home, { withFileTypes: true });
  } catch {
    return null;
  }
  const homeDevice = (await lstat(ctx.home)).dev;
  const roots: string[] = [];
  for (const entry of entries) {
    const name = entry.name;
    // Dot-folders at the top belong to tools (~/.nvm, ~/.cursor extensions, ~/.npm/_npx): their
    // node_modules are part of an installed program, not a project.
    if (!entry.isDirectory() || name.startsWith('.') || SKIPPED_TOP.has(name.toLowerCase())
      || SYNCED_TOP.test(name) || isPackage(name)) {
      continue;
    }
    const folder = path.join(ctx.home, name);
    const real = await realPathOrNull(folder);
    if (real === null || contentsDenied(real, ctx.home)) {
      continue;
    }
    try {
      if ((await lstat(real)).dev !== homeDevice) {
        continue;
      }
    } catch {
      continue;
    }
    roots.push(real);
  }
  return roots.sort();
}

/**
 * What visiting one folder found, by name. Depends only on the folder's path and its entries
 * (names and types), so it holds as long as the folder's entries are the same.
 */
interface FolderVisit {
  /** The folder's own lstat when it was listed: a folder whose entries change gets a new ctime. */
  dev: bigint;
  ino: bigint;
  ctimeNs: bigint;
  /** Listed less than RACY_NS after its last change: listed again next time (see below). */
  racy: boolean;
  /** readdir failed: tried again every time (Full Disk Access may have been granted since). */
  unreadable: boolean;
  /** readdir failed for a reason other than the folder being gone (no permission): reported. */
  denied: boolean;
  /** A node_modules folder beside a package.json. */
  modules: boolean;
  artifacts: { name: string; beside: string[] }[];
  nvmrc: boolean;
  /** Symbolic links named node_modules or like build output. */
  links: string[];
  /** Folders to enter, before the same-disk and symbolic-link check. */
  children: string[];
}

/**
 * The last complete walk of a home folder, folder by folder. A later walk of the same home (the
 * removal guard's re-check, or the next scan) lists only the folders whose entries changed and
 * reuses the rest, which takes one lstat per folder instead of a readdir: on a Mac with 89,000
 * project folders, about 0.3 s instead of 7.5 s. The result is the same as a fresh walk:
 * - Adding, removing or renaming an entry in a folder changes the folder's ctime, and nothing can
 *   set a ctime back (utimes changes mtime, and sets ctime to now). Each folder is compared by
 *   device, inode and ctime, so a folder replaced, moved or mounted over is listed again too.
 * - Each folder's lstat is taken before it is listed, so a change during the walk shows later.
 * - A folder listed within RACY_NS of its last change might change again with the same ctime on a
 *   file system with coarse timestamps; such folders are always listed again.
 * - Unreadable folders, truncated or cancelled walks are never reused.
 * Only names are kept: what the files say (.nvmrc, package.json, git) is read fresh by the rules.
 */
let lastWalk: { home: string; folders: Map<string, FolderVisit> } | null = null;

/** Two seconds: a margin above the coarsest timestamps (1 s on HFS+, 2 s on FAT). */
const RACY_NS = 2_000_000_000n;

let lastCounts = { listed: 0, reused: 0 };

/** Forgets the last walk, so the next one lists every folder (for tests). */
export function forgetProjectWalk(): void {
  lastWalk = null;
}

/**
 * The last walk as text, for the next process that walks this home: a scan runs in a process of its
 * own (scan-process/), and a removal's re-check in another. Null when there is none.
 */
export function exportProjectWalk(): string | null {
  if (lastWalk === null) {
    return null;
  }
  const folders = [...lastWalk.folders].map(([folder, v]) => [
    folder,
    String(v.dev),
    String(v.ino),
    String(v.ctimeNs),
    v.racy,
    v.unreadable,
    v.denied,
    v.modules,
    v.nvmrc,
    v.artifacts.map((a) => [a.name, a.beside]),
    v.links,
    v.children,
  ]);
  return JSON.stringify({ version: 1, home: lastWalk.home, folders });
}

type WalkRow = [
  string,
  string,
  string,
  string,
  boolean,
  boolean,
  boolean,
  boolean,
  boolean,
  [string, string[]][],
  string[],
  string[],
];

/** Takes over a walk another process exported. Text it cannot use only makes the next walk slower. */
export function importProjectWalk(text: string): void {
  try {
    const walk = JSON.parse(text) as { version: number; home: string; folders: WalkRow[] };
    if (walk.version !== 1) {
      return;
    }
    const folders = new Map(walk.folders.map((
      [folder, dev, ino, ctimeNs, racy, unreadable, denied, modules, nvmrc, artifacts, links, children],
    ): [string, FolderVisit] => [folder, {
      dev: BigInt(dev),
      ino: BigInt(ino),
      ctimeNs: BigInt(ctimeNs),
      racy,
      unreadable,
      denied,
      modules,
      nvmrc,
      artifacts: artifacts.map(([name, beside]) => ({ name, beside })),
      links,
      children,
    }]));
    lastWalk = { home: walk.home, folders };
  } catch {
    lastWalk = null;
  }
}

/** How many folders the latest walk listed and how many it reused (for tests and measurements). */
export function projectWalkCounts(): { listed: number; reused: number } {
  return { ...lastCounts };
}

function reusable(previous: FolderVisit | undefined, stats: BigIntStats): previous is FolderVisit {
  return previous !== undefined && !previous.racy && !previous.unreadable
    && previous.dev === stats.dev && previous.ino === stats.ino && previous.ctimeNs === stats.ctimeNs;
}

/** Lists a folder and decides, from its entries, what it holds and where the walk goes on. */
async function listFolder(
  folder: string,
  stats: BigIntStats,
  depth: number,
  ctx: ScanContext,
  limit: <T>(task: () => Promise<T>) => Promise<T>,
  startedNs: bigint,
): Promise<FolderVisit> {
  const visit: FolderVisit = {
    dev: stats.dev,
    ino: stats.ino,
    ctimeNs: stats.ctimeNs,
    racy: stats.ctimeNs > startedNs - RACY_NS,
    unreadable: false,
    denied: false,
    modules: false,
    artifacts: [],
    nvmrc: false,
    links: [],
    children: [],
  };
  let entries: Dirent[];
  try {
    entries = await limit(() => readdir(folder, { withFileTypes: true }));
  } catch (error) {
    visit.unreadable = true;
    visit.denied = !isMissingError(error);
    return visit;
  }
  const names = new Set(entries.map((e) => e.name));
  const beside = [...names].filter((n) => PROJECT_FILES.has(n) || REQUIREMENTS.test(n)).sort();
  for (const entry of entries) {
    // Dirent types come from lstat semantics: a symbolic link is never a directory here.
    if (entry.isSymbolicLink() && (entry.name === 'node_modules' || ARTIFACT_NAMES.has(entry.name))) {
      visit.links.push(entry.name);
      continue;
    }
    if (entry.name === '.nvmrc' && entry.isFile()) {
      visit.nvmrc = true;
      continue;
    }
    if (!entry.isDirectory()) {
      continue;
    }
    const name = entry.name;
    if (name === 'node_modules') {
      visit.modules ||= names.has('package.json');
      continue;
    }
    if (ARTIFACT_NAMES.has(name) && beside.length > 0) {
      visit.artifacts.push({ name, beside });
      if (isToolOutput(name, names)) {
        continue; // A virtual environment or a Cargo or Maven target: nothing of the user's inside.
      }
    }
    if (name === '.git' || isPackage(name) || depth + 1 >= MAX_DEPTH) {
      continue;
    }
    if (contentsDenied(path.join(folder, name), ctx.home)) {
      continue;
    }
    visit.children.push(name);
  }
  return visit;
}

/**
 * Walks the search roots for node_modules folders next to a package.json, folders named like
 * build output or a virtual environment next to a manifest, and .nvmrc files. Never follows
 * symbolic links, never leaves the disk, never enters node_modules, .git, bundles or protected
 * folders. Folders unchanged since the last walk of the same home are not listed again (see
 * lastWalk).
 */
export async function discoverProjects(ctx: ScanContext): Promise<Discovery> {
  // The scan's start (a removal's context is made just before its re-check): never later than the walk.
  const startedNs = BigInt(ctx.now.getTime()) * 1_000_000n;
  const previous = lastWalk?.home === ctx.home ? lastWalk.folders : null;
  const visited = new Map<string, FolderVisit>();
  // Folders macOS did not answer for (reads.ts) go to `unreadable`, which every rule that uses this
  // walk looks at, so meeting them here does not count against the whole rule.
  const search = await noticingSkipped(() => searchRoots(ctx));
  const roots = search.value ?? [];
  const unreadable: string[] = search.value === null || search.skipped ? [ctx.home] : [];
  const found: FoundModules[] = [];
  const artifacts: FoundArtifact[] = [];
  const nvmrcFiles: string[] = [];
  const links: string[] = [];
  const limit = createLimiter(16);
  // In an object: the walk's closures change them, which narrowing of plain variables does not see.
  const walk = { folders: 0, truncated: false };
  const counts = { listed: 0, reused: 0 };
  lastCounts = counts;

  const visit = async (folder: string, stats: BigIntStats, depth: number): Promise<void> => {
    if (ctx.signal?.aborted === true || walk.folders >= MAX_FOLDERS) {
      walk.truncated = true;
      return;
    }
    walk.folders += 1;
    const known = previous?.get(folder);
    const reuse = reusable(known, stats);
    const here = reuse ? known : await listFolder(folder, stats, depth, ctx, limit, startedNs);
    counts[reuse ? 'reused' : 'listed'] += 1;
    visited.set(folder, here);
    if (here.denied) {
      unreadable.push(folder);
    }
    if (here.modules) {
      found.push({ modules: path.join(folder, 'node_modules'), project: folder });
    }
    for (const { name, beside } of here.artifacts) {
      artifacts.push({ path: path.join(folder, name), project: folder, beside });
    }
    if (here.nvmrc) {
      nvmrcFiles.push(path.join(folder, '.nvmrc'));
    }
    for (const name of here.links) {
      links.push(path.join(folder, name));
    }
    await Promise.all(here.children.map(async (name) => {
      const child = path.join(folder, name);
      let childStats: BigIntStats;
      try {
        // Not through the limiter: lstat is quick, and holding it back slows reusing a walk.
        childStats = await lstat(child, { bigint: true });
      } catch (error) {
        if (!isMissingError(error)) {
          unreadable.push(child);
        }
        return; // Gone in the meantime, or it cannot be looked at.
      }
      if (childStats.dev === stats.dev && !childStats.isSymbolicLink()) {
        await visit(child, childStats, depth + 1);
      }
    }));
  };

  const walked = await noticingSkipped(async () => {
    for (const root of roots) {
      let rootStats: BigIntStats;
      try {
        rootStats = await lstat(root, { bigint: true });
      } catch (error) {
        if (!isMissingError(error)) {
          unreadable.push(root);
        }
        continue;
      }
      await visit(root, rootStats, 1);
    }
  });
  found.sort((a, b) => a.modules.localeCompare(b.modules));
  artifacts.sort((a, b) => a.path.localeCompare(b.path));
  nvmrcFiles.sort();
  unreadable.sort();
  // Resolved every time: a link's target can change without its folder changing.
  const linkTargets = (await Promise.all(links.map(realPathOrNull))).filter((p): p is string => p !== null);
  if (!walk.truncated) {
    lastWalk = { home: ctx.home, folders: visited };
  }
  return {
    roots,
    found,
    artifacts,
    nvmrcFiles,
    linkTargets,
    truncated: walk.truncated,
    unreadable,
    blocked: search.skipped || walked.skipped,
  };
}

/** One walk per scan, shared by every rule that looks at projects. */
export const projectDiscovery = perScan(discoverProjects);
