import path from 'node:path';

import { perScan, readConfigValue, resolveToolLocation } from '../helpers.ts';
import type { ResolvedLocation } from '../helpers.ts';
import type { Rule, ScanContext } from '../types.ts';

/** Where npm keeps its data: npm_config_cache, then cache= in ~/.npmrc, then ~/.npm. */
const npmLocation = async (ctx: ScanContext): Promise<ResolvedLocation> => resolveToolLocation(ctx, {
  configured: [
    { value: ctx.env['npm_config_cache'] ?? ctx.env['NPM_CONFIG_CACHE'] ?? null, origin: 'npm_config_cache' },
    { value: await readConfigValue(path.join(ctx.home, '.npmrc'), 'cache'), origin: '~/.npmrc' },
  ],
  fallback: '~/.npm',
  markers: ['_cacache', '_npx', '_logs'],
});
export const npmLocationOnce = perScan(npmLocation);

export const NPM_SOURCES: Rule['sources'] = [
  { kind: 'official', title: 'npm-cache | npm Docs', url: 'https://docs.npmjs.com/cli/v11/commands/npm-cache' },
];
