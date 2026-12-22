// Where Mac Cleaner looks for the tools whose commands rules run (docker, uv, pnpm). The scan asks
// these tools questions (`docker system df`, `uv cache dir`, `pnpm store path`) and the removal
// module runs their clean commands, both from these fixed paths only: no shell, no PATH lookup.
// Keeping them in one file gives one list to review.
import { readdirSync } from 'node:fs';
import path from 'node:path';

/** The places a tool is looked for, in order; the first one that can run is used. */
export type ToolCandidates = (home: string) => string[];

/**
 * The tools whose clean commands a rule may run. The removal module needs a location list for
 * each (TOOL_LOCATIONS in removal/commands.ts), so a tool added here does not compile without one.
 */
export const COMMAND_TOOLS = ['docker', 'uv', 'pnpm'] as const;
export type CommandTool = typeof COMMAND_TOOLS[number];

/** Where Docker's CLI is installed by Docker Desktop and Homebrew. */
export const dockerCandidates: ToolCandidates = (home) => [
  '/usr/local/bin/docker',
  '/opt/homebrew/bin/docker',
  path.join(home, '.docker', 'bin', 'docker'),
  '/Applications/Docker.app/Contents/Resources/bin/docker',
];

/** Where uv's installers put it (the standalone installer, cargo, Homebrew). */
export const uvCandidates: ToolCandidates = (home) => [
  path.join(home, '.local', 'bin', 'uv'),
  path.join(home, '.cargo', 'bin', 'uv'),
  '/opt/homebrew/bin/uv',
  '/usr/local/bin/uv',
];

/** Newest first: "v22.23.2" before "v22.9.0". */
function byVersionDescending(a: string, b: string): number {
  const parts = (v: string): number[] => v.replace(/^v/, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    const diff = (y[i] ?? 0) - (x[i] ?? 0);
    if (diff !== 0) {
      return diff;
    }
  }
  return 0;
}

/**
 * Where pnpm is installed: its standalone installer, Homebrew, and the Node versions of nvm (npm
 * and corepack put it next to `node`; the runner puts that folder first on PATH, so the shim finds
 * its `node`). Synchronous like the other lists: the removal module reads them without awaiting.
 */
export const pnpmCandidates: ToolCandidates = (home) => {
  const nvm = path.join(home, '.nvm', 'versions', 'node');
  let versions: string[] = [];
  try {
    versions = readdirSync(nvm).filter((name) => /^v\d+\.\d+\.\d+$/.test(name)).sort(byVersionDescending);
  } catch {
    // No nvm: nothing to add.
  }
  return [
    path.join(home, 'Library', 'pnpm', 'pnpm'),
    '/opt/homebrew/bin/pnpm',
    '/usr/local/bin/pnpm',
    ...versions.map((v) => path.join(nvm, v, 'bin', 'pnpm')),
  ];
};
