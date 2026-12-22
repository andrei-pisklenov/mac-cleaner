import { resolveToolLocation } from '../helpers.ts';
import { cacheFolderRule } from '../shared/cache-folder.ts';
import { EVIDENCE } from '../sources.ts';

/** The cache format folders Yarn 1 writes; at least one must be there. */
const MARKERS = ['v6', 'v5', 'v4'];

export const yarnClassicCache = cacheFolderRule({
  id: 'package-caches/yarn-classic',
  // 2: a cache folder that cannot be read is "not checked", not "nothing found"; waits while a Yarn
  // release pinned with yarnPath runs.
  version: 2,
  title: 'Yarn cache (Yarn 1)',
  why: 'Package archives Yarn 1 downloaded. Yarn documents that the cache is filled again by the next install.',
  after: 'Yarn downloads the packages again on the next install.',
  sources: [{ kind: 'official', title: 'yarn cache | Yarn classic', url: 'https://classic.yarnpkg.com/en/docs/cli/cache' }],
  evidence: `${EVIDENCE}#4-yarn-cache-classic-librarycachesyarn-yarn-4-global-cache`,
  location: (ctx) => resolveToolLocation(ctx, {
    configured: [{ value: ctx.env['YARN_CACHE_FOLDER'] ?? null, origin: 'YARN_CACHE_FOLDER' }],
    fallback: '~/Library/Caches/Yarn',
    markers: MARKERS,
  }),
  subfolder: '',
  markers: MARKERS,
  markerLabel: 'Yarn 1 cache versions',
  toolLabel: 'Yarn',
  // `yarn`, its yarn.js, or a release a project pins with yarnPath (.yarn/releases/yarn-4.5.0.cjs).
  isTool: (proc) => /(^|\/)yarn(\.js|\.cjs|-\d[\w.-]*\.c?js)?(\s|$)/.test(proc.commandLine),
});
