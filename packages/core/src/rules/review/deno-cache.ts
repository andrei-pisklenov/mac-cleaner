// Deno's module and package caches, never its web storage or REPL history in the same folder.
// Needs review: Deno documents the cache but not deleting its folders by hand.
// Evidence: docs/rules-evidence.md, section 38.
import { EVIDENCE } from '../sources.ts';
import { cachePartsRule } from '../shared/cache-parts.ts';

export const denoCache = cachePartsRule({
  id: 'package-caches/deno',
  version: 1,
  title: 'Deno cache',
  why: 'Remote modules, npm packages and compiled code Deno downloaded or built for your scripts. Deno '
    + 'downloads or builds them again when a script needs them. Its saved web storage and REPL history in '
    + 'the same folder are not offered.',
  after: 'The next run of each script downloads its modules and npm packages again and type-checks again. '
    + 'Scripts installed with deno install and projects without a node_modules folder need the network '
    + 'on their next run.',
  risk: 'Deno’s docs describe this cache but do not say its folders can be deleted by hand. Runs with '
    + '--cached-only or without network fail until the modules are downloaded again.',
  sources: [
    {
      kind: 'official',
      title: 'Installation | Deno',
      url: 'https://docs.deno.com/runtime/getting_started/installation/',
    },
    { kind: 'official', title: 'deno clean | Deno', url: 'https://docs.deno.com/runtime/reference/cli/clean/' },
    {
      kind: 'source-code',
      title: 'deno_dir.rs | denoland/deno',
      url: 'https://github.com/denoland/deno/blob/main/libs/resolver/cache/deno_dir.rs',
    },
  ],
  evidence: `${EVIDENCE}#38-deno-cache-librarycachesdeno`,
  defaultFolder: '~/Library/Caches/deno',
  configured: (ctx) => Promise.resolve([{ value: ctx.env['DENO_DIR'] ?? null, origin: 'DENO_DIR' }]),
  markers: ['remote', 'deps', 'npm', 'gen', 'registries', 'location_data', 'deno_history.txt', 'latest.txt'],
  parts: [
    { name: 'remote', title: 'Deno remote modules' },
    // Deno 1.x kept remote modules in deps.
    { name: 'deps', title: 'Deno remote modules (Deno 1)' },
    { name: 'npm', title: 'Deno npm packages' },
    { name: 'gen', title: 'Deno compiled code' },
    { name: 'registries', title: 'Deno registry information' },
  ],
  keeps: 'Deno’s saved web storage (location_data) and REPL history in the same folder are never offered',
  toolLabel: 'Deno',
  isTool: (proc) => /(^|\/)deno$/.test(proc.executable) || /(^|\/)deno(\s|$)/.test(proc.commandLine),
});
