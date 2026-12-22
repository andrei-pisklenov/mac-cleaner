// Which bundle IDs belong to an app that is installed on this Mac. Used to decide that data named
// after a bundle ID is a leftover. Spotlight alone is not enough: it does not index
// ~/Library/Caches (Playwright's browsers live there), it has no bundle ID for some apps outside
// /Applications, and it never lists helpers and extensions inside app bundles. So the answer is
// the union of several sources, and when one of them cannot be asked the answer is "unknown".
import { lstat, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import { createLimiter } from '../limit.ts';
import { defaultAppFolders, findApps } from './folders.ts';

export interface RunResult {
  exitCode: number;
  stdout: string;
}

/** Runs a fixed executable without a shell. Injected so tests and the real probe share the code. */
export type Runner = (
  file: string,
  args: readonly string[],
  timeoutMs: number,
  maxBuffer?: number,
) => Promise<RunResult>;

interface LaunchServicesRecord {
  id: string;
  path: string;
  /** False when the record is on a volume that is not mounted now. */
  mounted: boolean;
}

const LSREGISTER = '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';

/** Bundle types that carry their own bundle ID inside an app (helpers, extensions, services). */
const NESTED_SUFFIXES = ['.app', '.appex', '.xpc', '.systemextension'];

/** Folders inside a bundle that never hold other bundles and can be large. */
const SKIPPED_FOLDERS = new Set(['Resources', '_CodeSignature', 'Headers', 'Modules', '_MASReceipt']);

/**
 * Bundle and plug-in records from `lsregister -dump`. LaunchServices registers every app it has
 * seen launched or installed, wherever it lives, including helpers and extensions. It also keeps
 * records of apps that are gone, so callers must check that the path still exists.
 */
export function parseLaunchServicesDump(text: string): LaunchServicesRecord[] {
  const records: LaunchServicesRecord[] = [];
  for (const block of text.split(/\n-{20,}\n/)) {
    const lines = block.split('\n');
    const first = lines.find((line) => line.trim() !== '') ?? '';
    if (!first.startsWith('bundle id:') && !first.startsWith('plugin id:')) {
      continue;
    }
    // Only fields at the start of a line belong to the record; nested dictionaries are indented.
    const field = (name: string): string | null => {
      const line = lines.find((l) => l.startsWith(`${name}:`));
      return line === undefined ? null : line.slice(name.length + 1).trim();
    };
    const id = field('identifier');
    const where = field('path')?.replace(/ \(0x[0-9a-f]+\)$/, '') ?? null;
    if (id === null || id === '' || where === null || !path.isAbsolute(where)) {
      continue;
    }
    records.push({ id, path: where, mounted: (field('mount state') ?? 'mounted') === 'mounted' });
  }
  return records;
}

/** The bundle ID from a bundle's Info.plist (XML read directly, binary through plutil). */
export async function readBundleId(bundle: string, run: Runner): Promise<string | null> {
  for (const plist of [path.join(bundle, 'Contents', 'Info.plist'), path.join(bundle, 'Info.plist')]) {
    let text: string;
    try {
      text = await readFile(plist, 'utf8');
    } catch {
      continue;
    }
    if (text.startsWith('bplist')) {
      const out = await run('/usr/bin/plutil', ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', plist], 5_000);
      const id = out.exitCode === 0 ? out.stdout.trim() : '';
      return id === '' ? null : id;
    }
    const match = /<key>CFBundleIdentifier<\/key>\s*<string>([^<]+)<\/string>/.exec(text);
    return match?.[1]?.trim() ?? null;
  }
  return null;
}

/**
 * Helpers, login items, extensions and XPC services inside an app bundle, at any depth up to
 * `maxDepth` folders below Contents. Never follows symbolic links.
 */
export async function nestedBundles(appPath: string, maxDepth = 7): Promise<string[]> {
  const found: string[] = [];
  const visit = async (folder: string, depth: number): Promise<void> => {
    if (depth > maxDepth) {
      return;
    }
    let names: string[];
    try {
      names = await readdir(folder);
    } catch {
      return;
    }
    for (const name of names) {
      if (SKIPPED_FOLDERS.has(name) || name.endsWith('.lproj')) {
        continue;
      }
      const full = path.join(folder, name);
      const stats = await lstat(full).catch(() => null);
      if (stats === null || stats.isSymbolicLink() || !stats.isDirectory()) {
        continue;
      }
      if (NESTED_SUFFIXES.some((suffix) => name.endsWith(suffix))) {
        found.push(full);
      }
      await visit(full, depth + 1);
    }
  };
  await visit(path.join(appPath, 'Contents'), 1);
  return found;
}

interface InstalledAppsOptions {
  home: string;
  run: Runner;
  /** Defaults to /Applications and ~/Applications. */
  appFolders?: readonly string[];
  /** Defaults to an lstat check. */
  exists?: (p: string) => Promise<boolean>;
}

async function existsOnDisk(p: string): Promise<boolean> {
  return lstat(p).then(() => true, () => false);
}

/** App bundles Playwright downloads to its default folder (Spotlight does not index Caches). */
async function playwrightApps(home: string): Promise<string[]> {
  const root = path.join(home, 'Library', 'Caches', 'ms-playwright');
  const apps: string[] = [];
  for (const build of await readdir(root).catch(() => [] as string[])) {
    const buildFolder = path.join(root, build);
    for (const name of await readdir(buildFolder).catch(() => [] as string[])) {
      const inner = path.join(buildFolder, name);
      if (name.endsWith('.app')) {
        apps.push(inner);
        continue;
      }
      for (const deeper of await readdir(inner).catch(() => [] as string[])) {
        if (deeper.endsWith('.app')) {
          apps.push(path.join(inner, deeper));
        }
      }
    }
  }
  return apps;
}

/**
 * Lower-case bundle IDs of every app this Mac knows as installed, or null when a source could not
 * be asked (Spotlight off or failing, LaunchServices failing). Sources:
 * - the apps in /Applications and ~/Applications (one folder down too) and every helper,
 *   extension and service inside them;
 * - every app bundle Spotlight knows, on any indexed disk;
 * - LaunchServices records whose bundle still exists (or sits on a disk that is not mounted);
 * - Playwright's browsers.
 */
export async function listInstalledBundleIds(options: InstalledAppsOptions): Promise<ReadonlySet<string> | null> {
  const { home, run } = options;
  const exists = options.exists ?? existsOnDisk;
  const limit = createLimiter(8);
  const ids = new Set<string>();
  const add = (id: string | null): void => {
    if (id !== null && id !== '') {
      ids.add(id.toLowerCase());
    }
  };

  const top = await findApps(options.appFolders ?? defaultAppFolders(home));
  const nested = (await Promise.all(top.map((app) => limit(() => nestedBundles(app))))).flat();

  const spotlight = await run('/usr/bin/mdfind', ['kMDItemContentType == "com.apple.application-bundle"'], 30_000, 64 * 1024 * 1024);
  if (spotlight.exitCode !== 0) {
    return null;
  }
  const indexed = spotlight.stdout.split('\n').filter((line) => line.endsWith('.app') && !line.includes('.app/'));
  // Spotlight answers with nothing (exit 0) when indexing is off. Apps in Applications are always
  // indexed when it works, so one of them must be in the answer.
  const indexedSet = new Set(indexed);
  if (top.length > 0 && !top.some((app) => indexedSet.has(app))) {
    return null;
  }

  const dump = await run(LSREGISTER, ['-dump'], 60_000, 512 * 1024 * 1024);
  if (dump.exitCode !== 0 || dump.stdout.trim() === '') {
    return null;
  }
  for (const record of parseLaunchServicesDump(dump.stdout)) {
    if (!record.mounted || await exists(record.path)) {
      add(record.id);
    }
  }

  const bundles = [...new Set([...top, ...nested, ...indexed, ...await playwrightApps(home)])];
  const read = await Promise.all(bundles.map((bundle) => limit(() => readBundleId(bundle, run))));
  read.forEach(add);
  return ids;
}
