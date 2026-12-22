// `exclusions list`: what the user chose never to have suggested. Added and undone in the app only.
import { formatNumber } from '@mac-cleaner/core';
import type { Exclusion } from '@mac-cleaner/core';

import type { Args } from '../args.ts';
import type { CliEnv } from '../env.ts';
import { EXIT } from '../env.ts';
import { json, pad, printableDeep, printableLine, scrubDeep, usageError } from '../output.ts';

const KIND: Record<Exclusion['kind'], string> = { finding: 'item', group: 'project', rule: 'whole rule' };

export async function exclusionsCommand(env: CliEnv, args: Args): Promise<number> {
  const asJson = args.flags.has('--json');
  if (args.positional.length !== 1 || args.positional[0] !== 'list') {
    return usageError(env, 'Usage: exclusions list [--json]   (add and undo them in the app\'s Settings)');
  }
  const read = await env.exclusions();
  // Already ~ paths and IDs relative to the home folder; scrubbed again in case the file was edited.
  const exclusions = scrubDeep(read.exclusions, env.home);
  if (asJson) {
    json(env, { schema: 'mac-cleaner.exclusions', schemaVersion: 1, exclusions, error: read.ok ? null : read.error });
    return read.ok ? EXIT.ok : EXIT.refused;
  }
  if (!read.ok) {
    env.err(`Your "Never suggest this" choices could not be read: ${printableLine(read.error)}.`);
    return EXIT.refused;
  }
  if (exclusions.length === 0) {
    env.out('You have not excluded anything. In the app, "Never suggest this" in an item\'s details hides it.');
    return EXIT.ok;
  }
  env.out(`Never suggested (${formatNumber(exclusions.length)}), set in the app; undo them in its Settings:`);
  for (const e of printableDeep(exclusions)) {
    env.out(`  ${pad(KIND[e.kind], 11)} ${pad(e.title, 28)} ${e.displayPath ?? e.ruleTitle}`);
    env.out(`              id: ${e.id} · since ${e.addedAt.slice(0, 10)}`);
  }
  return EXIT.ok;
}
