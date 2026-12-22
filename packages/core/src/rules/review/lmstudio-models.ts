import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { blockWhileAppRunning, blockWhileRunning, executableNamed, isRealFolder, plural } from '../helpers.ts';
import { EVIDENCE } from '../sources.ts';
import type { Rule } from '../types.ts';

export const lmstudioModels: Rule = {
  id: 'ml-models/lmstudio',
  // 2: a models folder that cannot be listed is "not checked", not an error.
  version: 2,
  list: 'review',
  title: 'LM Studio models',
  why: 'Local AI models LM Studio downloaded from Hugging Face. They can be downloaded again in LM Studio.',
  after: 'A model you need again has to be downloaded in LM Studio, often several GB each.',
  risk: 'Models you imported by hand are lost. LM Studio’s chats, settings and credentials live next to '
    + 'this folder and are not touched.',
  action: { kind: 'quarantine' },
  sources: [{ kind: 'official', title: 'Download an LLM | LM Studio Docs', url: 'https://lmstudio.ai/docs/app/basics/download-model' }],
  evidence: `${EVIDENCE}#26-local-llm-models-ollama-ollama-lm-studio-lmstudio`,
  roots: (ctx) => [path.join(ctx.home, '.lmstudio')],
  find: async (ctx) => {
    const models = path.join(ctx.home, '.lmstudio', 'models');
    if (!(await isRealFolder(models))) {
      return { status: 'none', reason: 'No LM Studio models folder in the default place' };
    }
    let publishers: string[];
    try {
      publishers = (await readdir(models)).filter((name) => !name.startsWith('.'));
    } catch {
      return { status: 'not-checked', reason: 'The LM Studio models folder could not be read' };
    }
    if (publishers.length === 0) {
      return { status: 'none', reason: 'The LM Studio models folder is empty' };
    }
    return {
      status: 'found',
      candidates: [{
        key: path.relative(ctx.home, models),
        path: models,
        facts: [
          'LM Studio’s default models folder (its docs do not name the default path)',
          `Models from ${plural(publishers.length, 'publisher', 'publishers')}: ${publishers.join(', ')}`,
        ],
        blockedBy: [
          ...await blockWhileAppRunning(ctx, 'ai.elementlabs.lmstudio', 'LM Studio'),
          ...await blockWhileRunning(ctx, 'the lms command', executableNamed('lms')),
        ],
      }],
    };
  },
};
