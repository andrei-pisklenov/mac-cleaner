// What may stop a project's node_modules from coming back with a plain install. Reads only the
// names it needs from config files: they also hold registry tokens, which never leave here.
import path from 'node:path';

import { createLimiter } from '../../../limit.ts';
import { lstat, readdir, readFile } from '../../../reads.ts';

const PUBLIC_REGISTRY = /^https?:\/\/registry\.(npmjs\.org|yarnpkg\.com|npmjs\.com)\/?$/i;

interface RegistryConfig {
  /** Package scopes ("@acme") that install from a registry of their own. */
  privateScopes: Set<string>;
  /** A default registry other than npm's public one is set. */
  customDefault: boolean;
}

function stripQuotes(value: string): string {
  return value.trim().replace(/^["']|["']$/g, '');
}

/** Scopes and the default registry from an `.npmrc`. Values other than the URL host are ignored. */
export function npmrcRegistries(text: string, into: RegistryConfig): void {
  for (const line of text.split('\n')) {
    const scoped = /^\s*(@[\w.-]+):registry\s*=\s*(\S+)/.exec(line);
    if (scoped?.[1] !== undefined && !PUBLIC_REGISTRY.test(stripQuotes(scoped[2] ?? ''))) {
      into.privateScopes.add(scoped[1].toLowerCase());
      continue;
    }
    const plain = /^\s*registry\s*=\s*(\S+)/.exec(line);
    if (plain?.[1] !== undefined && !PUBLIC_REGISTRY.test(stripQuotes(plain[1]))) {
      into.customDefault = true;
    }
  }
}

/** Scopes under `npmScopes:` and `npmRegistryServer` from a `.yarnrc.yml` (Yarn 2+). */
export function yarnrcRegistries(text: string, into: RegistryConfig): void {
  const lines = text.split('\n');
  let inScopes = false;
  let scopeIndent = -1;
  for (const line of lines) {
    if (/^\s*(#|$)/.test(line)) {
      continue;
    }
    const indent = /^\s*/.exec(line)?.[0].length ?? 0;
    if (indent === 0) {
      inScopes = /^npmScopes:\s*$/.test(line);
      scopeIndent = -1;
      const server = /^npmRegistryServer:\s*(\S+)/.exec(line);
      if (server?.[1] !== undefined && !PUBLIC_REGISTRY.test(stripQuotes(server[1]))) {
        into.customDefault = true;
      }
      continue;
    }
    if (inScopes) {
      if (scopeIndent === -1) {
        scopeIndent = indent;
      }
      const scope = /^\s*["']?@?([\w.-]+)["']?:\s*$/.exec(line);
      if (indent === scopeIndent && scope?.[1] !== undefined) {
        into.privateScopes.add(`@${scope[1].toLowerCase()}`);
      }
    }
  }
}

/** Reads registry settings from the `.npmrc` and `.yarnrc.yml` files in the given folders. */
export async function registryConfig(folders: readonly string[]): Promise<RegistryConfig> {
  const config: RegistryConfig = { privateScopes: new Set(), customDefault: false };
  for (const folder of folders) {
    const npmrc = await readFile(path.join(folder, '.npmrc'), 'utf8').catch(() => null);
    if (npmrc !== null) {
      npmrcRegistries(npmrc, config);
    }
    const yarnrc = await readFile(path.join(folder, '.yarnrc.yml'), 'utf8').catch(() => null);
    if (yarnrc !== null) {
      yarnrcRegistries(yarnrc, config);
    }
  }
  return config;
}

export interface PackageJson {
  dependencies: Record<string, string>;
  hasPatches: boolean;
}

/** Dependencies of every kind from a package.json, or null when it cannot be read. */
export async function readPackageJson(project: string): Promise<PackageJson | null> {
  let json: unknown;
  try {
    json = JSON.parse(await readFile(path.join(project, 'package.json'), 'utf8'));
  } catch {
    return null;
  }
  if (typeof json !== 'object' || json === null) {
    return null;
  }
  const record = json as Record<string, unknown>;
  const dependencies: Record<string, string> = {};
  for (const key of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    const group = record[key];
    if (typeof group === 'object' && group !== null) {
      for (const [name, spec] of Object.entries(group as Record<string, unknown>)) {
        if (typeof spec === 'string') {
          dependencies[name] = spec;
        }
      }
    }
  }
  const pnpm = record['pnpm'];
  const hasPatches = record['patchedDependencies'] !== undefined
    || (typeof pnpm === 'object' && pnpm !== null && 'patchedDependencies' in pnpm);
  return { dependencies, hasPatches };
}

/** Names of dependencies installed from a local folder or file (`file:`, `link:`, `portal:`). */
export function localDependencies(manifest: PackageJson): string[] {
  return Object.entries(manifest.dependencies)
    .filter(([, spec]) => /^(file:|link:|portal:|\.{1,2}\/|\/|~\/)/.test(spec))
    .map(([name]) => name);
}

/** Names of dependencies installed from git or a URL. */
export function remoteDependencies(manifest: PackageJson): string[] {
  return Object.entries(manifest.dependencies)
    .filter(([, spec]) => /^(git(\+[a-z]+)?:|git@|https?:|github:|gitlab:|bitbucket:)/.test(spec)
      || /^[\w.-]+\/[\w.-]+(#.*)?$/.test(spec))
    .map(([name]) => name);
}

/** Dependencies whose scope installs from a private registry. */
export function privateDependencies(manifest: PackageJson, config: RegistryConfig): string[] {
  return Object.keys(manifest.dependencies).filter((name) => {
    const scope = name.startsWith('@') ? name.split('/')[0]?.toLowerCase() : undefined;
    return scope !== undefined && config.privateScopes.has(scope);
  });
}

/** The package folders directly in node_modules (scoped ones included). */
async function packageFolders(modules: string): Promise<string[]> {
  const folders: string[] = [];
  let names: string[];
  try {
    names = await readdir(modules);
  } catch {
    return folders;
  }
  for (const name of names) {
    if (name.startsWith('.')) {
      continue;
    }
    if (name.startsWith('@')) {
      try {
        for (const inner of await readdir(path.join(modules, name))) {
          folders.push(path.join(modules, name, inner));
        }
      } catch {
        // Not a folder.
      }
    } else {
      folders.push(path.join(modules, name));
    }
  }
  return folders;
}

interface ModulesFacts {
  /** Packages with a native add-on (binding.gyp): reinstalling compiles them. */
  nativeAddons: string[];
  /** Package folders changed more than an hour after the last install marker. */
  changedAfterInstall: string[];
  /** pnpm layout: the files are hard links into pnpm's store. */
  pnpm: boolean;
}

const HOUR = 3_600_000;

/** A shallow look at node_modules (its direct packages only, never their files). */
export async function inspectModules(modules: string, installedMs: number): Promise<ModulesFacts> {
  const pnpm = await lstat(path.join(modules, '.pnpm')).then(() => true, () => false)
    || await lstat(path.join(modules, '.modules.yaml')).then(() => true, () => false);
  // Several hundred packages per folder: look at them a few at a time, keeping their order.
  const limit = createLimiter(16);
  const looked = await Promise.all((await packageFolders(modules)).map((folder) => limit(async () => {
    const stats = await lstat(folder).catch(() => null);
    if (!stats?.isDirectory()) {
      return null; // pnpm and workspaces use links here; their targets are checked elsewhere.
    }
    return {
      name: path.relative(modules, folder).split(path.sep).join('/'),
      native: await lstat(path.join(folder, 'binding.gyp')).then(() => true, () => false),
      changed: installedMs > 0 && stats.mtimeMs > installedMs + HOUR,
    };
  })));
  const packages = looked.filter((p) => p !== null);
  return {
    nativeAddons: packages.filter((p) => p.native).map((p) => p.name),
    changedAfterInstall: packages.filter((p) => p.changed).map((p) => p.name),
    pnpm,
  };
}
