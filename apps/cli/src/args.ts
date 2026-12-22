// Command-line arguments: positional words, flags, and the options that take a value.
import { DEFAULT_THRESHOLDS, isThresholdFlag, parseDays, THRESHOLD_FLAGS } from './thresholds.ts';
import type { Thresholds } from './thresholds.ts';

export interface Args {
  positional: string[];
  flags: Set<string>;
  exclude: string[];
  plan: string | null;
  thresholds: Thresholds;
}

type Parsed = { ok: true; args: Args } | { ok: false; error: string };

export function parseArgs(argv: readonly string[], allowed: readonly string[]): Parsed {
  const args: Args = {
    positional: [],
    flags: new Set(),
    exclude: [],
    plan: null,
    thresholds: { ...DEFAULT_THRESHOLDS },
  };
  const seen = new Set<string>();
  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i] ?? '';
    if (!raw.startsWith('-')) {
      args.positional.push(raw);
      continue;
    }
    // --plan=CODE is the same as --plan CODE.
    const eq = raw.startsWith('--') ? raw.indexOf('=') : -1;
    const arg = eq === -1 ? raw : raw.slice(0, eq);
    if (!allowed.includes(arg)) {
      return { ok: false, error: `Unknown option: ${arg}` };
    }
    if (!isThresholdFlag(arg) && arg !== '--exclude' && arg !== '--plan') {
      if (eq !== -1) {
        return { ok: false, error: `${arg} takes no value` };
      }
      args.flags.add(arg);
      continue;
    }
    const value = eq === -1 ? argv[i + 1] : raw.slice(eq + 1);
    if (value === undefined || value === '' || value.startsWith('-')) {
      return { ok: false, error: `${arg} needs a value` };
    }
    if (eq === -1) {
      i += 1;
    }
    if (arg === '--exclude') {
      args.exclude.push(value);
      continue;
    }
    if (isThresholdFlag(arg)) {
      const days = parseDays(arg, value);
      if (typeof days === 'string') {
        return { ok: false, error: days };
      }
      args.thresholds = { ...args.thresholds, [THRESHOLD_FLAGS[arg].key]: days };
    } else {
      args.plan = value;
    }
    if (seen.has(arg)) {
      return { ok: false, error: `${arg} may be given once` };
    }
    seen.add(arg);
  }
  return { ok: true, args };
}
