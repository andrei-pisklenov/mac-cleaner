// The models in Ollama's store: their names and the space each one frees, read from its index files
// ("manifests"). The `ollama` command is never asked: it opens the Ollama app when it is closed.
// Anything not understood gives an unknown size or no command, never a guess
// (specs/20261228-145953-cleanup-commands/research.md, 4 and 5). Evidence: section 26.
import { lstat, readdir, readFile, readlink } from 'node:fs/promises';
import path from 'node:path';

/** Both index folders; in the second, an entry is a link to an index file in `blobs`. */
const INDEX_FOLDERS = ['manifests', 'manifests-v2'];

/** Ollama's default registry and namespace, left out of the names shown ("llama3.2:latest"). */
const DEFAULT_REGISTRY = 'registry.ollama.ai';
/** How the second index folder writes the default registry; Ollama counts both as one model. */
const DEFAULT_REGISTRY_ALIAS = 'ollama.com';
const DEFAULT_NAMESPACE = 'library';

/** Index files are at most a few hundred KB. */
const MAX_INDEX_BYTES = 4 * 1024 * 1024;
/** An index can name further ones (one per variant of a model); deeper than this is not understood. */
const MAX_INDEX_DEPTH = 4;

const DIGEST = /^sha256[:-]([0-9a-f]{64})$/;

export interface OllamaModel {
  /** As Ollama shows it, always with its version. */
  name: string;
  /** Whether the name holds only what Ollama allows in names, so it can go into a command. */
  usable: boolean;
}

export interface OllamaStore {
  models: OllamaModel[];
  /** Bytes freed by removing exactly these models; null when it is not known. */
  frees: (names: readonly string[]) => number | null;
}

/** Ollama's own rule for the parts of a name (types/model/name.go); none of it means anything to a shell. */
export function isUsableModelName(registry: string, namespace: string, model: string, tag: string): boolean {
  return /^\w[\w.:-]{0,349}$/.test(registry) && /^\w[\w-]{0,79}$/.test(namespace)
    && /^\w[\w.-]{0,79}$/.test(model) && /^\w[\w.-]{0,79}$/.test(tag);
}

function displayName(registry: string, namespace: string, model: string, tag: string): string {
  const prefix = registry === DEFAULT_REGISTRY || registry === DEFAULT_REGISTRY_ALIAS
    ? namespace === DEFAULT_NAMESPACE ? '' : `${namespace}/`
    : `${registry}/${namespace}/`;
  return `${prefix}${model}:${tag}`;
}

/** Something in the store that this reader does not understand; sizes are then unknown. */
class NotUnderstood extends Error {}

function blobPath(store: string, digest: unknown): string {
  const hex = typeof digest === 'string' ? DIGEST.exec(digest)?.[1] : undefined;
  if (hex === undefined) {
    throw new NotUnderstood('digest');
  }
  return path.join(store, 'blobs', `sha256-${hex}`);
}

async function readIndex(file: string): Promise<Record<string, unknown>> {
  const stat = await lstat(file);
  if (!stat.isFile() || stat.size > MAX_INDEX_BYTES) {
    throw new NotUnderstood('index file');
  }
  const parsed: unknown = JSON.parse(await readFile(file, 'utf8'));
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new NotUnderstood('index');
  }
  return parsed as Record<string, unknown>;
}

function listOf(value: unknown): unknown[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new NotUnderstood('list');
  }
  return value as unknown[];
}

/** Adds the files an index names, and those of the indexes it names, to `files`. */
async function collectFiles(
  store: string,
  index: Record<string, unknown>,
  files: Set<string>,
  depth: number,
): Promise<void> {
  if (depth > MAX_INDEX_DEPTH) {
    throw new NotUnderstood('depth');
  }
  const layers = listOf(index['layers']);
  const variants = listOf(index['manifests']);
  if (layers.length + variants.length === 0) {
    throw new NotUnderstood('empty index');
  }
  // An index of variants has an empty config or none.
  const config = (index['config'] ?? {}) as { digest?: unknown };
  if (config.digest !== undefined && config.digest !== '') {
    files.add(blobPath(store, config.digest));
  }
  const entries = [
    ...layers.map((entry) => ({ entry, variant: false })),
    ...variants.map((entry) => ({ entry, variant: true })),
  ];
  for (const { entry, variant } of entries) {
    const fields = (entry ?? {}) as Record<string, unknown>;
    const { digest, mediaType } = fields;
    if (fields['layers'] !== undefined) {
      // A variant written out in place.
      await collectFiles(store, fields, files, depth + 1);
      if (digest === undefined || digest === '') {
        continue;
      }
    }
    const file = blobPath(store, digest);
    if (files.has(file)) {
      continue;
    }
    files.add(file);
    if (variant || (typeof mediaType === 'string' && mediaType.includes('manifest'))) {
      let nested: Record<string, unknown>;
      try {
        nested = await readIndex(file);
      } catch (error: unknown) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          // A variant that was not downloaded.
          continue;
        }
        throw error;
      }
      await collectFiles(store, nested, files, depth + 1);
    }
  }
}

/** The files of one entry of an index folder. */
async function filesOf(store: string, entry: string): Promise<Set<string>> {
  const files = new Set<string>();
  let index = entry;
  if ((await lstat(entry)).isSymbolicLink()) {
    // Not followed: only the digest it ends with counts, looked up in this store.
    index = blobPath(store, path.basename(await readlink(entry)));
    files.add(index);
  }
  await collectFiles(store, await readIndex(index), files, 0);
  return files;
}

async function allocated(file: string): Promise<number> {
  try {
    const stat = await lstat(file);
    return stat.isFile() ? stat.blocks * 512 : 0;
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return 0;
    }
    throw error;
  }
}

/** Reads the store's index files; `store` is a real folder the caller has checked. */
export async function readOllamaStore(store: string): Promise<OllamaStore> {
  const models = new Map<string, OllamaModel>();
  /** Which models name a file. */
  const users = new Map<string, Set<string>>();
  let complete = true;

  const children = async (folder: string, wanted: 'folders' | 'entries'): Promise<string[]> => {
    try {
      return (await readdir(folder, { withFileTypes: true }))
        .filter((entry) => !entry.name.startsWith('.')
          && (wanted === 'folders' ? entry.isDirectory() : entry.isFile() || entry.isSymbolicLink()))
        .map((entry) => entry.name)
        .sort();
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        complete = false;
      }
      return [];
    }
  };

  for (const folder of INDEX_FOLDERS) {
    const root = path.join(store, folder);
    for (const registry of await children(root, 'folders')) {
      for (const namespace of await children(path.join(root, registry), 'folders')) {
        for (const model of await children(path.join(root, registry, namespace), 'folders')) {
          for (const tag of await children(path.join(root, registry, namespace, model), 'entries')) {
            const name = displayName(registry, namespace, model, tag);
            models.set(name, { name, usable: isUsableModelName(registry, namespace, model, tag) });
            try {
              for (const file of await filesOf(store, path.join(root, registry, namespace, model, tag))) {
                users.set(file, (users.get(file) ?? new Set()).add(name));
              }
            } catch {
              // An index that cannot be read may share files with any other model.
              complete = false;
            }
          }
        }
      }
    }
  }

  const sizes = new Map<string, number>();
  try {
    await Promise.all([...users.keys()].map(async (file) => {
      sizes.set(file, await allocated(file));
    }));
  } catch {
    complete = false;
  }

  return {
    models: [...models.values()].sort((a, b) => (a.name < b.name ? -1 : 1)),
    frees: (names) => {
      if (!complete) {
        return null;
      }
      const removed = new Set(names);
      let bytes = 0;
      for (const [file, by] of users) {
        if ([...by].every((name) => removed.has(name))) {
          bytes += sizes.get(file) ?? 0;
        }
      }
      return bytes;
    },
  };
}
