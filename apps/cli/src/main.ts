#!/usr/bin/env node
// Mac Cleaner on the command line. Node 24 runs this TypeScript file directly, so every relative
// import names its .ts file. The commands are in commands/, dispatched by cli.ts; this file only
// builds the real environment. Run it as `yarn mac-cleaner …`.
import os from 'node:os';

import {
  createMacSystemProbe,
  forkScanProcess,
  processScanRunner,
  readExclusions,
  realPath,
  RULES,
  RULES_VERSION,
  scanApps,
  setLogSource,
} from '@mac-cleaner/core';

import { runCli } from './cli.ts';
import { coreRemoval } from './core-removal.ts';
import { EXIT } from './env.ts';
import { internalErrorOutput } from './output.ts';

async function main(argv: readonly string[]): Promise<number> {
  // Every action log line says it came from the command line.
  setLogSource('cli');
  const uid = process.getuid?.() ?? -1;
  let home = os.homedir();
  try {
    home = await realPath(home);
    return await runCli(argv, {
      home,
      uid,
      now: () => new Date(),
      // A new context, with a new system probe, on every call: removal must not reuse the scan's.
      scanContext: (thresholds) => ({
        home,
        env: process.env,
        uid,
        system: createMacSystemProbe(home, { ownPid: process.pid }),
        now: new Date(),
        ...thresholds,
      }),
      rules: RULES,
      rulesVersion: RULES_VERSION,
      listApps: (ctx) => scanApps(ctx),
      // Scans run in a Node process of their own, which measures project folders in several more.
      runner: processScanRunner({ spawn: () => forkScanProcess(process.env['TZ']) }),
      exclusions: () => readExclusions(home),
      removal: coreRemoval,
      cli: 'yarn mac-cleaner',
      out: (text) => {
        console.log(text);
      },
      err: (text) => {
        console.error(text);
      },
    });
  } catch (error: unknown) {
    const output = internalErrorOutput(error, home, argv.includes('--json'));
    if (output.stdout !== null) {
      console.log(output.stdout);
    }
    console.error(output.stderr);
    return EXIT.internal;
  }
}

process.exitCode = await main(process.argv.slice(2));
