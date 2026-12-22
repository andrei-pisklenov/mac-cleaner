import path from 'node:path';

import { readConfigValue, resolveToolLocation } from '../helpers.ts';
import { cacheFolderRule } from '../shared/cache-folder.ts';
import { EVIDENCE } from '../sources.ts';

/** The folders pip keeps in its cache; at least one must be there. */
const MARKERS = ['http-v2', 'http', 'wheels', 'selfcheck'];

export const pipCache = cacheFolderRule({
  id: 'package-caches/pip',
  // 2: a cache folder that cannot be read is "not checked", not "nothing found".
  version: 2,
  title: 'pip cache',
  why: 'Wheels and downloads pip keeps to speed up installs. pip documents clearing it with "pip cache purge".',
  after: 'pip downloads packages again and rebuilds wheels where none is published. Offline installs fail.',
  sources: [
    { kind: 'official', title: 'Caching | pip', url: 'https://pip.pypa.io/en/stable/topics/caching/' },
    { kind: 'official', title: 'pip cache | pip', url: 'https://pip.pypa.io/en/stable/cli/pip_cache/' },
  ],
  evidence: `${EVIDENCE}#6-pip-cache-pip-cache-purge`,
  location: async (ctx) => resolveToolLocation(ctx, {
    configured: [
      { value: ctx.env['PIP_CACHE_DIR'] ?? null, origin: 'PIP_CACHE_DIR' },
      {
        value: await readConfigValue(path.join(ctx.home, 'Library', 'Application Support', 'pip', 'pip.conf'), 'cache-dir'),
        origin: 'pip.conf',
      },
    ],
    fallback: '~/Library/Caches/pip',
    markers: MARKERS,
  }),
  subfolder: '',
  markers: MARKERS,
  markerLabel: 'pip’s cache folders',
  toolLabel: 'pip',
  isTool: (proc) => /(^|\/)pip3?(\.\d+)?(\s|$)/.test(proc.commandLine) || /\s-m\s+pip(\s|$)/.test(proc.commandLine),
});
