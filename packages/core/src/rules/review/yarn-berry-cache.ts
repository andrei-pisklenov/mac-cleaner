import { resolveToolLocation } from '../helpers.ts';
import { cacheFolderRule } from '../shared/cache-folder.ts';
import { EVIDENCE } from '../sources.ts';

export const yarnBerryCache = cacheFolderRule({
  id: 'package-caches/yarn-berry',
  // 2: a cache folder that cannot be read is "not checked", not "nothing found"; waits while a Yarn
  // release pinned with yarnPath runs.
  version: 2,
  list: 'review',
  title: 'Yarn cache (Yarn 2 and later)',
  why: 'Package archives Yarn 2 and later keep in their global cache (~/.yarn/berry/cache).',
  after: 'Yarn downloads the packages again on the next install.',
  risk: 'Projects that use Plug’n’Play load packages straight from this cache: they stop working until '
    + 'you run "yarn install" in them.',
  sources: [
    { kind: 'official', title: 'Configuration options | Yarn', url: 'https://yarnpkg.com/configuration/yarnrc' },
    { kind: 'official', title: 'Plug’n’Play | Yarn', url: 'https://yarnpkg.com/features/pnp' },
  ],
  evidence: `${EVIDENCE}#4-yarn-cache-classic-librarycachesyarn-yarn-4-global-cache`,
  location: (ctx) => resolveToolLocation(ctx, { configured: [], fallback: '~/.yarn/berry', markers: ['cache'] }),
  subfolder: 'cache',
  markerTest: (name) => name.endsWith('.zip'),
  markerLabel: 'package archives',
  toolLabel: 'Yarn',
  // `yarn`, its yarn.js, or a release a project pins with yarnPath (.yarn/releases/yarn-4.5.0.cjs).
  isTool: (proc) => /(^|\/)yarn(\.js|\.cjs|-\d[\w.-]*\.c?js)?(\s|$)/.test(proc.commandLine),
});
