import path from 'node:path';

import { isStrictlyInside, tildify } from '../../paths.ts';
import { readdir, readFile } from '../../reads.ts';
import { blockWhileRunning, daysBefore, folderState, isMissingError, isRealFolder, perScan, resolveToolLocation, shortList } from '../helpers.ts';
import { newestGitChange, newestOwnChange } from '../shared/projects/activity.ts';
import { unreadableFoldersWarnings } from '../shared/projects/candidate.ts';
import { gitInfoOf } from '../shared/projects/git.ts';
import { projectDiscovery } from '../shared/projects/walk.ts';
import { EVIDENCE } from '../sources.ts';
import { staleProjectDays } from '../thresholds.ts';
import type { Candidate, Rule, RuleOutcome, ScanContext } from '../types.ts';

const location = perScan((ctx) => resolveToolLocation(ctx, {
  configured: [{ value: ctx.env['NVM_DIR'] ?? null, origin: 'NVM_DIR' }],
  fallback: '~/.nvm',
  markers: ['versions', 'alias', 'nvm.sh'],
}));

type Version = [number, number, number];

function parseVersion(name: string): Version | null {
  const match = /^v(\d+)\.(\d+)\.(\d+)$/.exec(name);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

function compare(a: Version, b: Version): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/** What an nvm alias, an .nvmrc or a value inside them names among the installed versions. */
export type Resolved =
  /** An installed version to keep. */
  | { version: string }
  /** A form nvm knows, but no installed version matches (`18` without v18, `system`): nothing to keep. */
  | 'nothing'
  /** A form the rule cannot read, an alias or LTS file that is missing or unreadable, or a loop. */
  | 'unknown';

/**
 * What nvm resolves without its alias files: "v22.23.2" exactly, "22" or "22.15" as the newest
 * matching version, "node" or "stable" as the newest overall. `system`, `iojs` and `unstable`
 * never name a version in `versions/node`. Null for anything else (an alias name, `lts/…`).
 */
export function resolveAlias(alias: string, installed: readonly string[]): Resolved | null {
  const value = alias.trim();
  const sorted = installed
    .map((name) => ({ name, version: parseVersion(name) }))
    .filter((v): v is { name: string; version: Version } => v.version !== null)
    .sort((a, b) => compare(b.version, a.version));
  const found = (name: string | undefined): Resolved => (name === undefined ? 'nothing' : { version: name });
  if (value === 'node' || value === 'stable') {
    return found(sorted[0]?.name);
  }
  if (value === 'system' || value === 'iojs' || value === 'unstable') {
    return 'nothing';
  }
  if (/^v?\d+(\.\d+){0,2}$/.test(value)) {
    const prefix = value.startsWith('v') ? value : `v${value}`;
    return found(sorted.find((v) => v.name === prefix)?.name ?? sorted.find((v) => v.name.startsWith(`${prefix}.`))?.name);
  }
  return null;
}

/** An alias name (`default`, `work`) or `lts/<name>` (`lts/*` included), as nvm reads it from `alias/`. */
const ALIAS_NAME = /^(lts\/)?[\w*][\w.*-]*$/i;

/**
 * Resolves a value the way nvm does (`nvm_resolve_alias`): a version or a name nvm knows
 * (resolveAlias), or else the name of a file in nvm's `alias` folder, which holds the next value.
 * That covers your own aliases, an alias that names another one, `lts/<name>` (`alias/lts/<name>`)
 * and `lts/*`, which names the newest LTS line. A loop or a chain longer than nvm's needs is unknown.
 */
export async function resolveNvmValue(
  value: string,
  nvmDir: string,
  installed: readonly string[],
  seen: readonly string[] = [],
): Promise<Resolved> {
  let current = value.trim();
  const visited = new Set(seen);
  for (let hop = 0; hop < 10; hop += 1) {
    const known = resolveAlias(current, installed);
    if (known !== null) {
      return known;
    }
    // nvm writes LTS names in lower case (lts/jod) and lowercases what it is given.
    const name = current.toLowerCase().startsWith('lts/') ? current.toLowerCase() : current;
    if (!ALIAS_NAME.test(name) || visited.has(name)) {
      return 'unknown';
    }
    visited.add(name);
    try {
      current = (await readFile(path.join(nvmDir, 'alias', name), 'utf8')).trim();
    } catch {
      return 'unknown';
    }
  }
  return 'unknown';
}

/** The first line of an .nvmrc, as nvm reads it: a version, an alias or lts/<name>. */
async function readNvmrc(file: string): Promise<string | null> {
  try {
    const text = (await readFile(file, 'utf8')).slice(0, 200);
    const value = text.split(/\r?\n/)[0]?.trim() ?? '';
    return value === '' ? null : value;
  } catch {
    return null;
  }
}

/** A project's activity: changed within the threshold, not, or not checked (unreadable git data). */
type Activity = 'active' | 'inactive' | 'unknown';

interface Pin {
  file: string;
  /** Active or unknown: the version is kept. */
  activity: () => Promise<Activity>;
}

/**
 * Whether the project around an .nvmrc is in use, by the same signals as node_modules and the
 * inactive-project threshold, also in a git worktree (a product decision: "keep the version while
 * the project is active"; rules-evidence.md section 21). Unknown counts as in use: a `.git` file
 * that cannot be read (or names no git folder) leaves git's last change unknown, as it leaves
 * what git tracks unknown for the project rules.
 */
function activityCheck(ctx: ScanContext, file: string, roots: readonly string[]): () => Promise<Activity> {
  let answer: Promise<Activity> | null = null;
  return async () => {
    answer ??= (async (): Promise<Activity> => {
      const folder = path.dirname(file);
      const root = roots.find((r) => isStrictlyInside(folder, r)) ?? folder;
      const git = await gitInfoOf(folder, root);
      if (git !== null && git.gitDir === null) {
        return 'unknown';
      }
      const cutoffMs = daysBefore(ctx, staleProjectDays(ctx));
      if (await newestGitChange(git) > cutoffMs) {
        return 'active';
      }
      const own = await newestOwnChange(git?.root ?? folder, cutoffMs, ctx.signal);
      return own.incomplete || own.newestMs > cutoffMs ? 'active' : 'inactive';
    })();
    return answer;
  };
}

const KEPT_BECAUSE: Record<Exclude<Activity, 'inactive'>, string> = {
  active: '',
  unknown: '; its git data could not be read',
};

async function globalPackages(versionFolder: string): Promise<string[]> {
  try {
    return (await readdir(path.join(versionFolder, 'lib', 'node_modules')))
      .filter((name) => !name.startsWith('.') && name !== 'npm' && name !== 'corepack');
  } catch {
    return [];
  }
}

/**
 * The rule's whole answer, once per scan context: the removal guard runs find() again for every
 * selected version with one fresh context, and this keeps that to one pass.
 */
const outcomeFor = perScan(async (ctx: ScanContext): Promise<RuleOutcome> => {
  const { path: nvmDir, facts } = await location(ctx);
  const versionsDir = path.join(nvmDir, 'versions', 'node');
  const state = await folderState(versionsDir);
  if (state === 'unreadable') {
    return { status: 'not-checked', reason: 'nvm\'s folder of Node versions could not be read' };
  }
  if (state !== 'folder') {
    return { status: 'none', reason: 'nvm is not installed' };
  }
  let installed: string[];
  try {
    installed = (await readdir(versionsDir)).filter((name) => parseVersion(name) !== null);
  } catch {
    return { status: 'not-checked', reason: 'nvm\'s folder of Node versions could not be read' };
  }
  const keep = new Map<string, string>();
  const newest = resolveAlias('node', installed);
  if (newest !== null && newest !== 'nothing' && newest !== 'unknown') {
    keep.set(newest.version, 'the newest');
  }
  // Every alias (default and your own) keeps its version. The lts/ folder holds nvm's own LTS
  // names, which only count when an alias or an .nvmrc names them.
  let aliases: string[] = [];
  try {
    aliases = (await readdir(path.join(nvmDir, 'alias'), { withFileTypes: true }))
      .filter((entry) => !entry.isDirectory())
      .map((entry) => entry.name);
  } catch (error) {
    if (!isMissingError(error)) {
      return { status: 'not-checked', reason: 'nvm\'s aliases could not be read' };
    }
  }
  for (const alias of aliases) {
    let value: string;
    try {
      value = (await readFile(path.join(nvmDir, 'alias', alias), 'utf8')).trim();
    } catch {
      return { status: 'not-checked', reason: `Could not read your nvm alias "${alias}"` };
    }
    const target = await resolveNvmValue(value, nvmDir, installed, [alias]);
    // The default must name an installed version: one that names nothing (`18` without v18,
    // `system`) may stand for a version the rule would otherwise offer.
    if (target === 'unknown' || (target === 'nothing' && alias === 'default')) {
      return {
        status: 'not-checked',
        reason: alias === 'default'
          ? `Could not tell which version your nvm default "${value}" is`
          : `Could not tell which version your nvm alias "${alias}" ("${value}") is`,
      };
    }
    if (target !== 'nothing') {
      keep.set(target.version, alias === 'default' ? 'your nvm default' : `the alias "${alias}"`);
    }
  }
  // Versions that projects ask for in .nvmrc: kept while one of those projects is in use.
  const discovery = await projectDiscovery(ctx);
  if (discovery.truncated) {
    return { status: 'not-checked', reason: 'The search for projects and their .nvmrc files stopped early' };
  }
  if (discovery.blocked) {
    return { status: 'not-checked', reason: 'macOS did not answer for a folder that may hold a project with an .nvmrc file' };
  }
  // An .nvmrc in a folder the walk could not enter may ask for any version: every offered version
  // names those folders (without Full Disk Access, ~/Documents and ~/Desktop are always among them).
  const unreadable = unreadableFoldersWarnings(ctx, discovery.unreadable);
  const pins = new Map<string, Pin[]>();
  const homeNvmrc = path.join(ctx.home, '.nvmrc');
  for (const file of [homeNvmrc, ...discovery.nvmrcFiles]) {
    const value = await readNvmrc(file);
    // An .nvmrc that names nothing nvm could use (an unknown name, a version not installed) keeps nothing.
    const resolved = value === null ? 'nothing' : await resolveNvmValue(value, nvmDir, installed);
    if (resolved === 'nothing' || resolved === 'unknown' || keep.has(resolved.version)) {
      continue;
    }
    const version = resolved.version;
    const list = pins.get(version) ?? [];
    const activity = file === homeNvmrc ? () => Promise.resolve<Activity>('active') : activityCheck(ctx, file, discovery.roots);
    list.push({ file, activity });
    pins.set(version, list);
  }
  const inactivePins = new Map<string, string[]>();
  for (const [version, list] of pins) {
    let kept: { file: string; activity: Exclude<Activity, 'inactive'> } | null = null;
    for (const pin of list) {
      const activity = await pin.activity();
      if (activity !== 'inactive') {
        kept = { file: pin.file, activity };
        break;
      }
    }
    if (kept !== null) {
      keep.set(version, `named in ${tildify(kept.file, ctx.home)}${KEPT_BECAUSE[kept.activity]}`);
    } else {
      inactivePins.set(version, list.map((p) => tildify(path.dirname(p.file), ctx.home)));
    }
  }
  const kept = [...keep].map(([version, why]) => `${version} (${why})`).join(', ');
  const pathEntries = (ctx.env['PATH'] ?? '').split(':');
  const candidates: Candidate[] = [];
  for (const name of installed.filter((v) => !keep.has(v))) {
    const folder = path.join(versionsDir, name);
    if (!(await isRealFolder(folder))) {
      continue; // A link or a file named like a version: never offered.
    }
    const globals = await globalPackages(folder);
    const warnings: string[] = [];
    if (globals.length > 0) {
      warnings.push(`Global npm packages installed in ${name} go with it: ${globals.join(', ')}`);
    }
    const askedBy = inactivePins.get(name);
    if (askedBy !== undefined) {
      warnings.push(`The .nvmrc of inactive projects asks for it (${shortList(askedBy)}): "nvm install" there brings it back`);
    }
    if (pathEntries.includes(path.join(folder, 'bin'))) {
      warnings.push(`Your shell PATH lists ${name}; scripts may call it directly`);
    }
    warnings.push(...unreadable);
    candidates.push({
      key: path.relative(ctx.home, folder),
      title: `Node ${name} (nvm)`,
      path: folder,
      facts: [...facts, `Kept instead: ${kept === '' ? 'none found' : kept}`],
      blockedBy: await blockWhileRunning(ctx, `Node ${name}`, (p) => p.executable.startsWith(`${folder}/`)),
      warnings,
    });
  }
  return candidates.length === 0
    ? { status: 'none', reason: `Only versions you use are installed (${kept})` }
    : { status: 'found', candidates };
});

export const nvmOldVersions: Rule = {
  id: 'tool-old-versions/nvm',
  // 4: aliases are followed as nvm does (lts/…, an alias naming another alias), and one the rule
  // cannot read makes it "not checked"; every offered version names the folders the project search
  // could not read. A version folder that is a symbolic link is skipped by the rule itself.
  version: 4,
  list: 'review',
  title: 'Old Node versions (nvm)',
  why: 'Node versions installed with nvm that are neither your nvm default, an nvm alias, the newest, nor asked for '
    + 'by the .nvmrc of a project in use. nvm documents removing versions with "nvm uninstall".',
  after: 'The version and its global npm packages are gone. "nvm install <version>" brings it back.',
  risk: 'Inactive projects that ask for this version in .nvmrc (named in the warnings), .nvmrc files outside the '
    + 'folders Mac Cleaner searches, and scripts that call it directly stop working until you install it again.',
  action: { kind: 'quarantine' },
  sources: [{ kind: 'official', title: 'nvm README | GitHub', url: 'https://github.com/nvm-sh/nvm' }],
  evidence: `${EVIDENCE}#21-old-node-versions-installed-with-nvm`,
  roots: async (ctx) => [path.join((await location(ctx)).path, 'versions', 'node')],
  find: (ctx) => outcomeFor(ctx),
};
