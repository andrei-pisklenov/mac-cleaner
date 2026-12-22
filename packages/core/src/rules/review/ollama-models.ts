import { readdir } from 'node:fs/promises';
import path from 'node:path';

import {
  blockWhileAppRunning,
  blockWhileRunning,
  executableNamed,
  isRealFolder,
  perScan,
  plural,
  presentMarkers,
  resolveToolLocation,
  shortList,
} from '../helpers.ts';
import { EVIDENCE } from '../sources.ts';
import type { Rule } from '../types.ts';

/** Entries of Ollama's model store. */
const MARKERS = ['manifests', 'blobs'];

// Only the models folder: the rest of ~/.ollama holds Ollama's key pair, history and logs.
const location = perScan((ctx) => resolveToolLocation(ctx, {
  configured: [{ value: ctx.env['OLLAMA_MODELS'] ?? null, origin: 'OLLAMA_MODELS' }],
  fallback: '~/.ollama/models',
  markers: MARKERS,
}));

/** Ollama's default registry and namespace, left out of the names shown ("llama3.2"). */
const DEFAULT_REGISTRY = 'registry.ollama.ai';
const DEFAULT_NAMESPACE = 'library';

async function folderNames(folder: string): Promise<string[]> {
  return (await readdir(folder, { withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort();
}

/**
 * The models in the store, as Ollama names them. Manifests are kept as
 * `manifests/<registry>/<namespace>/<model>/<tag>` (Ollama's types/model/name.go), so models of
 * your own namespace (`me/model`) and of other registries (`hf.co/user/model`) count too.
 */
async function modelNames(models: string): Promise<string[]> {
  const names: string[] = [];
  const manifests = path.join(models, 'manifests');
  for (const registry of await folderNames(manifests)) {
    for (const namespace of await folderNames(path.join(manifests, registry))) {
      for (const model of await folderNames(path.join(manifests, registry, namespace))) {
        const prefix = registry === DEFAULT_REGISTRY
          ? namespace === DEFAULT_NAMESPACE ? '' : `${namespace}/`
          : `${registry}/${namespace}/`;
        names.push(`${prefix}${model}`);
      }
    }
  }
  return names;
}

export const ollamaModels: Rule = {
  id: 'ml-models/ollama',
  version: 1,
  list: 'review',
  title: 'Ollama models',
  why: 'Local AI models Ollama downloaded. Ollama documents removing them with "ollama rm" and getting them back '
    + 'with "ollama pull".',
  after: 'A model you need again has to be downloaded with "ollama pull", often several GB each.',
  risk: 'Models you built yourself from a Modelfile, or imported by hand, cannot simply be pulled again.',
  action: { kind: 'quarantine' },
  sources: [
    { kind: 'official', title: 'FAQ | Ollama', url: 'https://docs.ollama.com/faq' },
    { kind: 'official', title: 'CLI Reference | Ollama', url: 'https://docs.ollama.com/cli' },
  ],
  evidence: `${EVIDENCE}#26-local-llm-models-ollama-ollama-lm-studio-lmstudio`,
  roots: async (ctx) => [path.dirname((await location(ctx)).path)],
  find: async (ctx) => {
    const { path: models, facts } = await location(ctx);
    if (!(await isRealFolder(models)) || (await presentMarkers(models, MARKERS)).length === 0) {
      return { status: 'none', reason: 'No Ollama models' };
    }
    const names = await modelNames(models);
    return {
      status: 'found',
      candidates: [{
        key: path.relative(ctx.home, models),
        path: models,
        facts: [...facts, names.length === 0 ? 'Ollama’s model store' : `${plural(names.length, 'model', 'models')}: ${shortList(names, 5)}`],
        blockedBy: [
          ...await blockWhileAppRunning(ctx, 'com.electron.ollama', 'Ollama'),
          ...await blockWhileRunning(ctx, 'the Ollama server', executableNamed('ollama')),
        ],
      }],
    };
  },
};
