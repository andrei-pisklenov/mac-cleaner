import { chmod, mkdir, symlink } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeTempDir, writeTree } from '../../testing/fixture.ts';
import { isUsableModelName, readOllamaStore } from './ollama-store.ts';

const hex = (n: number): string => n.toString(16).padStart(64, '0');
const digest = (n: number): string => `sha256:${hex(n)}`;
const blob = (n: number): string => `blobs/sha256-${hex(n)}`;
const LIBRARY = 'manifests/registry.ollama.ai/library';
const index = (config: number, ...layers: number[]): string => JSON.stringify({
  config: { digest: digest(config) },
  layers: layers.map((n) => ({ digest: digest(n), mediaType: 'application/vnd.ollama.image.model' })),
});
/** File sizes well above a disk block, so allocated sizes can be told apart. */
const MB = 1_000_000;

async function store(tree: Record<string, string | number>): Promise<string> {
  const folder = await makeTempDir('mac-cleaner-ollama-');
  await writeTree(folder, tree);
  return folder;
}

describe('Ollama\'s store', () => {
  it('names every version, and counts only the files no other model shares', async () => {
    const models = await store({
      [`${LIBRARY}/a/1b`]: index(1, 2, 9),
      [`${LIBRARY}/a/7b`]: index(3, 4, 9),
      [blob(1)]: 100,
      [blob(2)]: 2 * MB,
      [blob(3)]: 100,
      [blob(4)]: 5 * MB,
      [blob(9)]: 3 * MB,
    });
    const read = await readOllamaStore(models);
    expect(read.models).toEqual([{ name: 'a:1b', usable: true }, { name: 'a:7b', usable: true }]);
    const close = (bytes: number | null, expected: number): void => {
      expect(bytes).toBeGreaterThanOrEqual(expected);
      expect(bytes).toBeLessThan(expected + 100_000);
    };
    close(read.frees(['a:1b']), 2 * MB);
    close(read.frees(['a:7b']), 5 * MB);
    // Together the shared file goes too.
    close(read.frees(['a:1b', 'a:7b']), 10 * MB);
  });

  it('reads the second index folder, whose entries are links, and nested indexes', async () => {
    const models = await store({
      [blob(1)]: JSON.stringify({ manifests: [
        { digest: digest(2), mediaType: 'application/vnd.docker.distribution.manifest.v2+json' },
        // A variant that was not downloaded.
        { digest: digest(77), mediaType: 'application/vnd.docker.distribution.manifest.v2+json' },
      ] }),
      [blob(2)]: index(3, 4),
      [blob(3)]: 100,
      [blob(4)]: 4 * MB,
    });
    const folder = path.join(models, 'manifests-v2/registry.ollama.ai/library/new');
    await mkdir(folder, { recursive: true });
    await symlink(path.join('../../../../', blob(1)), path.join(folder, 'latest'));
    const read = await readOllamaStore(models);
    expect(read.models.map((m) => m.name)).toEqual(['new:latest']);
    expect(read.frees(['new:latest'])).toBeGreaterThanOrEqual(4 * MB);
  });

  it('counts a model that is in both index folders once, as Ollama does', async () => {
    const models = await store({ [`${LIBRARY}/new/2b`]: index(3, 4), [blob(1)]: index(3, 4), [blob(4)]: 4 * MB });
    // The second folder writes the default registry as "ollama.com".
    const folder = path.join(models, 'manifests-v2/ollama.com/library/new');
    await mkdir(folder, { recursive: true });
    await symlink(path.join('../../../../', blob(1)), path.join(folder, '2b'));
    const read = await readOllamaStore(models);
    expect(read.models).toEqual([{ name: 'new:2b', usable: true }]);
    expect(read.frees(['new:2b'])).toBeGreaterThanOrEqual(4 * MB);
  });

  it('gives no size at all when one index cannot be understood', async () => {
    const outside = await store({ 'secret.json': index(2, 2) });
    const bad: Record<string, string>[] = [
      { [`${LIBRARY}/bad/latest`]: 'not json' },
      { [`${LIBRARY}/bad/latest`]: '{}' },
      { [`${LIBRARY}/bad/latest`]: JSON.stringify({ layers: [{ digest: '../../../secret' }] }) },
      { [`${LIBRARY}/bad/latest`]: ' '.repeat(5 * MB) },
      { [`${LIBRARY}/bad/latest`]: JSON.stringify({ layers: 'x' }) },
    ];
    for (const tree of bad) {
      const read = await readOllamaStore(await store({ [`${LIBRARY}/good/latest`]: index(1, 2), [blob(2)]: MB, ...tree }));
      expect(read.models.map((m) => m.name)).toEqual(['bad:latest', 'good:latest']);
      expect(read.frees(['good:latest'])).toBeNull();
    }
    // A link to anywhere but a file of this store is not followed.
    const linked = await store({ [`${LIBRARY}/good/latest`]: index(1, 2) });
    await mkdir(path.join(linked, LIBRARY, 'bad'));
    await symlink(path.join(outside, 'secret.json'), path.join(linked, LIBRARY, 'bad/latest'));
    expect((await readOllamaStore(linked)).frees(['good:latest'])).toBeNull();
  });

  it('gives no size when a folder cannot be listed, and nothing for an empty store', async () => {
    const models = await store({ [`${LIBRARY}/good/latest`]: index(1, 2), [`${LIBRARY}/closed/latest`]: index(1, 2) });
    const closed = path.join(models, LIBRARY, 'closed');
    await chmod(closed, 0o000);
    try {
      expect((await readOllamaStore(models)).frees(['good:latest'])).toBeNull();
    } finally {
      await chmod(closed, 0o700);
    }
    expect((await readOllamaStore(await store({ [blob(1)]: 10 }))).models).toEqual([]);
  });

  it('accepts only the names Ollama allows', () => {
    expect(isUsableModelName('registry.ollama.ai', 'library', 'llama3.2', '1b-q4_K_M')).toBe(true);
    expect(isUsableModelName('localhost:5000', 'me', 'x', 'latest')).toBe(true);
    for (const name of ['-rf', '', 'a b', 'a;b', 'a$(b)', 'a`b`', 'a\nb', 'a/b', '.a', 'é', 'a'.repeat(81)]) {
      expect(isUsableModelName('registry.ollama.ai', 'library', name, 'latest'), name).toBe(false);
      expect(isUsableModelName('registry.ollama.ai', 'library', 'x', name), name).toBe(false);
    }
    expect(isUsableModelName('registry.ollama.ai', 'a.b', 'x', 'latest')).toBe(false);
  });
});
