// Poetry's package caches, never its environments in the same folder. Needs review: Poetry's docs
// describe the caches but do not call them safe to delete.
// Evidence: docs/rules-evidence.md, section 37.
import path from 'node:path';

import { readTomlString } from '../helpers.ts';
import { EVIDENCE } from '../sources.ts';
import { cachePartsRule } from '../shared/cache-parts.ts';

export const poetryCache = cachePartsRule({
  id: 'package-caches/poetry',
  // 2: config.toml is read as TOML: a comment after cache-dir no longer hides the folder.
  version: 2,
  title: 'Poetry cache',
  why: 'Package information and package files Poetry downloaded from package indexes. Poetry downloads '
    + 'or builds them again when it needs them. Its project environments in the same folder are not offered.',
  after: 'The next poetry lock or install downloads package information and files again, and builds wheels '
    + 'again for packages that publish only sources. Offline installs fail until then.',
  risk: 'Poetry’s docs describe these caches but do not say they can be deleted by hand; the rule relies on '
    + 'Poetry’s code downloading what is missing.',
  sources: [
    { kind: 'official', title: 'Configuration | Poetry', url: 'https://python-poetry.org/docs/configuration/' },
    { kind: 'official', title: 'Commands | Poetry', url: 'https://python-poetry.org/docs/cli/' },
    {
      kind: 'source-code',
      title: 'config.py | python-poetry/poetry',
      url: 'https://github.com/python-poetry/poetry/blob/main/src/poetry/config/config.py',
    },
    {
      kind: 'source-code',
      title: 'cache.py | python-poetry/poetry',
      url: 'https://github.com/python-poetry/poetry/blob/main/src/poetry/utils/cache.py',
    },
  ],
  evidence: `${EVIDENCE}#37-poetry-cache-librarycachespypoetry`,
  defaultFolder: '~/Library/Caches/pypoetry',
  configured: async (ctx) => [
    { value: ctx.env['POETRY_CACHE_DIR'] ?? null, origin: 'POETRY_CACHE_DIR' },
    {
      value: await readTomlString(path.join(ctx.home, 'Library', 'Application Support', 'pypoetry', 'config.toml'), 'cache-dir'),
      origin: 'Poetry’s config.toml',
    },
  ],
  markers: ['cache', 'artifacts', 'virtualenvs'],
  parts: [
    { name: 'cache/repositories', title: 'Poetry package index cache' },
    { name: 'artifacts', title: 'Poetry downloaded packages' },
  ],
  keeps: 'Poetry’s project environments (virtualenvs) in the same folder are never offered',
  toolLabel: 'Poetry',
  isTool: (proc) => /(^|\/)poetry(\s|$)/.test(proc.commandLine) || /\s-m\s+poetry(\s|$)/.test(proc.commandLine),
});
