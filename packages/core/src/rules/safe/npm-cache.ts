import { cacheFolderRule } from '../shared/cache-folder.ts';
import { NPM_SOURCES, npmLocationOnce } from '../shared/npm-location.ts';
import { EVIDENCE } from '../sources.ts';

export const npmCache = cacheFolderRule({
  id: 'package-caches/npm',
  // 2: a cache folder that cannot be read is "not checked", not "nothing found".
  version: 2,
  title: 'npm cache',
  why: 'npm keeps a copy of every package it has downloaded and downloads them again when needed. '
    + 'npm calls its cache self-healing.',
  after: 'The next npm install may take longer. Installs with --offline fail for packages that are not cached.',
  sources: NPM_SOURCES,
  evidence: `${EVIDENCE}#1-npm-cache-npm_cacache`,
  location: npmLocationOnce,
  subfolder: '_cacache',
  markers: ['index-v5', 'content-v2'],
  markerLabel: 'npm’s cache index',
  toolLabel: 'npm',
  // npm and node run all the time (dev tools, MCP servers), so the rule does not wait for them.
  // The removal guard checks right before the move that no program has a file open under
  // _cacache (removal/guard.ts); see rules-evidence.md section 1.
  isTool: () => false,
});
