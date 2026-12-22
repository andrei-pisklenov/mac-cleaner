// `plan --safe`: a removal plan for the ready Safe items, stored under its confirmation code.
import { APP_DATA_FOLDER, formatBytes, formatNumber, isDataPlaceRefused } from '@mac-cleaner/core';

import type { Args } from '../args.ts';
import type { CliEnv } from '../env.ts';
import { EXIT } from '../env.ts';
import { hiddenLine, scanExcluded } from '../excluded-scan.ts';
import { json, pad, printableDeep, problemLines, refuse, scrubProblems, usageError } from '../output.ts';
import { buildPlan, PlanStore } from '../plan.ts';
import type { PlanV1 } from '../plan.ts';
import { RETENTION_DAYS } from '../removal-port.ts';

function formatPlan(plan: PlanV1, cli: string): string {
  const permanent = plan.mode === 'permanent';
  const lines: string[] = [];
  if (plan.items.length === 0) {
    lines.push('Nothing is ready to remove right now, so there is no plan.');
  } else {
    const title = permanent ? 'Removal plan, DELETE FOR GOOD' : 'Removal plan';
    lines.push(`${title} · ${formatNumber(plan.items.length)} items · ${formatBytes(plan.totalBytes)}`, '');
    for (const item of plan.items) {
      lines.push(`  ${formatBytes(item.bytes).padStart(10)}  ${pad(item.title, 28)} ${item.path ?? item.id}`);
    }
    lines.push('');
    if (permanent) {
      lines.push('They are deleted for good: this cannot be undone. Their space comes back at once, unless a Time Machine local snapshot still holds it.');
    } else {
      // The command line always keeps quarantined items for RETENTION_DAYS (the app has a setting).
      const days = formatNumber(RETENTION_DAYS);
      lines.push(
        `Where they go: quarantine (~/${APP_DATA_FOLDER}), restorable for ${days} days.`,
        `They still use the space until the quarantine is purged: ${cli} quarantine purge --expired after the ${days} days.`,
      );
    }
  }
  if (plan.notIncluded.length > 0) {
    lines.push('', 'Not included:');
    for (const item of plan.notIncluded) {
      const size = item.sizeUnknown ? 'unknown' : formatBytes(item.bytes);
      lines.push(`  ${size.padStart(10)}  ${pad(item.title, 28)} ${item.reason}`);
    }
  }
  if (plan.items.length > 0) {
    lines.push(
      '',
      `Confirmation code: ${plan.code}   (valid until ${plan.expiresAt}, works once)`,
      `To remove exactly these items: ${cli} remove --plan ${plan.code}`,
    );
  }
  return lines.join('\n');
}

export async function planCommand(env: CliEnv, args: Args): Promise<number> {
  if (!args.flags.has('--safe')) {
    return usageError(env, 'plan needs --safe (Needs review items are never planned from the command line).');
  }
  if (args.positional.length > 0) {
    return usageError(env, `Unexpected argument: ${args.positional.join(' ')}`);
  }
  const ctx = env.scanContext(args.thresholds);
  const safeRules = env.rules.filter((rule) => rule.list === 'safe');
  const scanned = await scanExcluded(env, safeRules, ctx);
  if (scanned.exclusionsError !== null) {
    // When in doubt, plan nothing: the plan could hold an item the user said never to suggest.
    return refuse(env, `No plan: your "Never suggest this" choices could not be read (${scanned.exclusionsError}). `
      + 'Open the app\'s Settings to check them.', args.flags.has('--json'));
  }
  const { report } = scanned;
  const hiddenIds = new Set(scanned.hidden.map((f) => f.id));
  const result = buildPlan(report, {
    home: env.home,
    now: env.now(),
    rulesVersion: env.rulesVersion,
    // An --exclude for an item the user already excluded in the app is fine: it is not offered anyway.
    exclude: args.exclude.filter((id) => !hiddenIds.has(id)),
    mode: args.flags.has('--permanent') ? 'permanent' : 'quarantine',
    thresholds: args.thresholds,
  });
  if (!result.ok) {
    return usageError(env, result.error);
  }
  const { plan } = result;
  if (plan.items.length > 0) {
    try {
      await PlanStore.forHome(env.home).save(plan);
    } catch (error: unknown) {
      // A link in the plan folder is never written through: no plan, and the user is told where.
      if (isDataPlaceRefused(error)) {
        return refuse(env, `No plan: ${error.message}`, args.flags.has('--json'));
      }
      throw error;
    }
  }
  // Rules that could not check or failed: their items are missing from the plan, so say why.
  const problems = {
    notChecked: scrubProblems(report.notChecked, env.home),
    errors: scrubProblems(report.errors, env.home),
  };
  if (args.flags.has('--json')) {
    json(env, {
      ...(plan.items.length > 0 ? plan : { ...plan, code: null }),
      problems,
      hidden: { items: scanned.hidden.length, bytes: scanned.hiddenBytes },
    });
  } else {
    env.out(formatPlan(printableDeep(plan), env.cli));
    const line = hiddenLine(scanned, env.cli);
    if (line !== null) {
      env.out(`\n${line}`);
    }
    const missing = [
      ...problemLines('Not checked (their items are not in the plan)', problems.notChecked),
      ...problemLines('Refused or failed (their items are not in the plan)', problems.errors),
    ];
    if (missing.length > 0) {
      env.out(missing.join('\n'));
    }
  }
  if (problems.errors.length > 0) {
    return EXIT.scanErrors;
  }
  return EXIT.ok;
}
