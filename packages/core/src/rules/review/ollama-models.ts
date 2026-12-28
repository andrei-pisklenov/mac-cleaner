import path from 'node:path';

import { formatNumber } from '../../format.ts';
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
import { readOllamaStore } from '../shared/ollama-store.ts';
import type { OllamaStore } from '../shared/ollama-store.ts';
import { EVIDENCE } from '../sources.ts';
import type { Candidate, DeletingOption, Rule } from '../types.ts';

/** Entries of Ollama's model store. */
const MARKERS = ['manifests', 'blobs'];

// Only the models folder: the rest of ~/.ollama holds Ollama's key pair, history and logs.
const location = perScan((ctx) => resolveToolLocation(ctx, {
  configured: [{ value: ctx.env['OLLAMA_MODELS'] ?? null, origin: 'OLLAMA_MODELS' }],
  fallback: '~/.ollama/models',
  markers: MARKERS,
}));

const LIST_NOTE = 'Each command works in Terminal while Ollama runs, also when this item waits. If Ollama is closed, the '
  + 'command opens it.';

const DELETES = 'It is deleted at once, and stopped first if it is in use.';
const GET_BACK = 'A model from Ollama\'s library can be downloaded again with "ollama pull" while it is still published. '
  + 'One you built or imported yourself cannot.';

function oneModel(name: string, frees?: number | null): DeletingOption {
  return {
    id: frees === undefined ? 'models/one' : `models/one/${name}`,
    template: 'models/one',
    group: 'Models',
    title: frees === undefined ? 'One model' : name,
    command: `ollama rm ${name}`,
    effect: 'deletes',
    deletes: `this model. ${DELETES}`,
    stays: 'your other models and the files they share with it.',
    asksFirst: false,
    getBack: GET_BACK,
    ...(frees === undefined ? {} : { frees }),
  };
}

function allModels(names: readonly string[], frees?: number | null): DeletingOption {
  return {
    id: 'models/all',
    template: 'models/all',
    group: 'Models',
    title: frees === undefined ? 'All models' : `All ${formatNumber(names.length)} models above`,
    command: `ollama rm ${names.join(' ')}`,
    effect: 'deletes',
    deletes: 'every model named in the command. They are deleted at once, and stopped first if they are in use.',
    stays: 'Ollama itself, with its settings and history.',
    asksFirst: false,
    getBack: GET_BACK,
    ...(frees === undefined ? {} : { frees }),
  };
}

/** One ready command per model, and one for all of them; a name that is not safe to paste gets none. */
function cleanup(store: OllamaStore): Pick<Candidate, 'cleanup' | 'cleanupNote'> {
  const names = store.models.filter((m) => m.usable).map((m) => m.name);
  const left = store.models.length - names.length;
  if (store.models.length === 0) {
    return {};
  }
  return {
    cleanup: [
      ...names.map((name) => oneModel(name, store.frees([name]))),
      ...(names.length > 1 ? [allModels(names, store.frees(names))] : []),
    ],
    cleanupNote: [
      ...(names.length === 0 ? [] : [LIST_NOTE]),
      ...(left === 0
        ? []
        : [`${plural(left, 'model has', 'models have')} no command: the name holds characters Ollama does not allow.`]),
    ].join(' '),
  };
}

export const ollamaModels: Rule = {
  id: 'ml-models/ollama',
  // 2: a command for each model; versions of a model count one by one.
  version: 2,
  list: 'review',
  title: 'Ollama models',
  why: 'Local AI models Ollama downloaded. Ollama documents removing them with "ollama rm" and getting them back '
    + 'with "ollama pull".',
  after: 'A model you need again has to be downloaded with "ollama pull", often several GB each.',
  risk: 'Models you built yourself from a Modelfile, or imported by hand, cannot simply be pulled again.',
  action: { kind: 'quarantine' },
  cleanup: [oneModel('MODEL_NAME'), allModels(['MODEL_NAME', 'MODEL_NAME'])],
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
    const store = await readOllamaStore(models);
    const names = store.models.map((m) => m.name);
    return {
      status: 'found',
      candidates: [{
        key: path.relative(ctx.home, models),
        path: models,
        facts: [...facts, names.length === 0 ? 'Ollama’s model store' : `${plural(names.length, 'model', 'models')}: ${shortList(names, 5)}`],
        ...cleanup(store),
        blockedBy: [
          ...await blockWhileAppRunning(ctx, 'com.electron.ollama', 'Ollama'),
          ...await blockWhileRunning(ctx, 'the Ollama server', executableNamed('ollama')),
        ],
      }],
    };
  },
};
