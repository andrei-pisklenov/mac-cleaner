// The command table and the dispatcher. Each command is in commands/; main.ts builds the real
// environment and calls runCli.
import { setDisplayLocale } from '@mac-cleaner/core';

import type { Args } from './args.ts';
import { parseArgs } from './args.ts';
import { exclusionsCommand } from './commands/exclusions.ts';
import { planCommand } from './commands/plan.ts';
import { quarantineCommand, restoreCommand } from './commands/quarantine.ts';
import { removeCommand } from './commands/remove.ts';
import { scanCommand } from './commands/scan.ts';
import { statsCommand } from './commands/stats.ts';
import type { CliEnv } from './env.ts';
import { EXIT } from './env.ts';
import { printable, usageError } from './output.ts';
import { USAGE } from './usage.ts';

const COMMANDS: Record<string, { flags: readonly string[]; run: (env: CliEnv, args: Args) => Promise<number> }> = {
  scan: { flags: ['--json', '--summary', '--stale-project-days', '--stale-worktree-days'], run: scanCommand },
  plan: {
    flags: ['--safe', '--permanent', '--exclude', '--json', '--stale-project-days', '--stale-worktree-days'],
    run: planCommand,
  },
  remove: { flags: ['--plan', '--json'], run: removeCommand },
  quarantine: { flags: ['--json', '--expired'], run: quarantineCommand },
  restore: { flags: ['--json'], run: restoreCommand },
  stats: { flags: ['--json'], run: statsCommand },
  exclusions: { flags: ['--json'], run: exclusionsCommand },
};

export async function runCli(argv: readonly string[], rawEnv: CliEnv): Promise<number> {
  // Titles and paths come from file names: no output may carry their control characters.
  const env: CliEnv = {
    ...rawEnv,
    out: (text) => {
      rawEnv.out(printable(text));
    },
    err: (text) => {
      rawEnv.err(printable(text));
    },
  };
  const [name, ...rest] = argv;
  if (name === undefined || name === '--help' || name === '-h' || name === 'help') {
    env.out(USAGE);
    return EXIT.ok;
  }
  if (env.uid === 0) {
    env.err('Do not run Mac Cleaner as root (sudo). It cleans your own home folder as your own user.');
    return EXIT.root;
  }
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (command === undefined) {
    return usageError(env, `Unknown command: ${name}`);
  }
  if (rest.includes('--help') || rest.includes('-h')) {
    env.out(USAGE);
    return EXIT.ok;
  }
  const parsed = parseArgs(rest, command.flags);
  if (!parsed.ok) {
    return usageError(env, parsed.error);
  }
  // Numbers in text (sizes, counts in facts) follow the terminal's locale (LANG, LC_ALL); --json
  // output is always en-US, the same on every Mac, for the programs that read it.
  setDisplayLocale(parsed.args.flags.has('--json') ? 'en-US' : undefined);
  return command.run(env, parsed.args);
}
