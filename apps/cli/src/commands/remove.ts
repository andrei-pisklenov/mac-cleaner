// `remove --plan <code>`: removes exactly the planned items, after a fresh scan agrees with the plan.
import { exclusionMatcher, formatBytes, formatNumber, isDataPlaceRefused, scrubHome } from '@mac-cleaner/core';

import type { Args } from '../args.ts';
import type { CliEnv } from '../env.ts';
import { EXIT } from '../env.ts';
import { scanExcluded } from '../excluded-scan.ts';
import { sumBytes } from '../findings.ts';
import { json, printableDeep, refuse, scrubDeep, usageError } from '../output.ts';
import { checkPlanAgainstScan, normalizeCode, planRefusal, PlanStore } from '../plan.ts';
import type { RemovalOutcome } from '../removal-port.ts';
import { RETENTION_DAYS } from '../removal-port.ts';
import type { Thresholds } from '../thresholds.ts';

function formatRemoval(outcome: RemovalOutcome, cli: string): string {
  const lines: string[] = [];
  if (outcome.aborted !== undefined) {
    lines.push(`Nothing was removed: ${outcome.aborted}`);
  }
  if (outcome.moved.length > 0) {
    lines.push(`Moved to quarantine (restorable for ${formatNumber(RETENTION_DAYS)} days) · ${formatNumber(outcome.moved.length)} items · ${formatBytes(sumBytes(outcome.moved))}`);
    for (const item of outcome.moved) {
      lines.push(`  ${formatBytes(item.bytes).padStart(10)}  ${item.displayPath}`);
    }
  }
  if (outcome.deleted.length > 0) {
    lines.push(`Deleted for good · ${formatNumber(outcome.deleted.length)} items · ${formatBytes(sumBytes(outcome.deleted))}`);
    for (const item of outcome.deleted) {
      lines.push(`  ${formatBytes(item.bytes).padStart(10)}  ${item.displayPath}`);
    }
  }
  if (outcome.moved.length === 0 && outcome.deleted.length === 0 && outcome.aborted === undefined) {
    lines.push('Nothing was removed.');
  }
  if (outcome.skipped.length > 0) {
    lines.push('', 'Skipped:');
    for (const item of outcome.skipped) {
      lines.push(`  ${item.displayPath ?? item.id}: ${item.reason}`);
    }
  }
  if (outcome.moved.length > 0 && outcome.runId !== null) {
    lines.push('', `Undo: ${cli} restore ${outcome.runId}`, `See what is in quarantine: ${cli} quarantine list`);
  }
  return lines.join('\n');
}

export async function removeCommand(env: CliEnv, args: Args): Promise<number> {
  const asJson = args.flags.has('--json');
  if (args.plan === null) {
    return usageError(env, 'remove needs --plan <code>. Make one with: plan --safe');
  }
  if (args.positional.length > 0) {
    return usageError(env, `Unexpected argument: ${args.positional.join(' ')}`);
  }
  const code = normalizeCode(args.plan);
  if (code === null) {
    return refuse(env, `"${args.plan}" is not a plan code. Codes look like ABCD-1234.`, asJson);
  }
  const store = PlanStore.forHome(env.home);
  const loaded = await store.load(code);
  if (loaded.status === 'missing') {
    return refuse(env, `There is no plan with the code ${code}. Make one with: ${env.cli} plan --safe`, asJson);
  }
  if (loaded.status === 'damaged') {
    return refuse(env, `The plan file for ${code} cannot be read. Make a new plan with: ${env.cli} plan --safe`, asJson);
  }
  const { plan } = loaded;
  const refusal = planRefusal(plan, { now: env.now(), rulesVersion: env.rulesVersion });
  if (refusal !== null) {
    return refuse(env, refusal, asJson);
  }

  // The plan's thresholds, not the defaults: the rules must find what the plan saw.
  const thresholds: Thresholds = { staleProjectDays: plan.staleProjectDays, staleWorktreeDays: plan.staleWorktreeDays };
  // Only the project's Safe rules, as buildPlan takes: a plan file naming any other rule finds nothing
  // there, so the whole plan is refused (and a hand-written plan cannot make remove run other rules).
  const ruleIds = new Set(plan.items.map((item) => item.ruleId));
  const planRules = env.rules.filter((rule) => ruleIds.has(rule.id) && rule.list === 'safe' && rule.origin !== 'custom');
  const scanned = await scanExcluded(env, planRules, env.scanContext(thresholds));
  if (scanned.exclusionsError !== null) {
    return refuse(env, `Nothing was removed: your "Never suggest this" choices could not be read (${scanned.exclusionsError}).`, asJson);
  }
  const fresh = scanned.report;
  // Items excluded in the app after the plan was made are skipped, not removed.
  const excluded = exclusionMatcher(scanned.exclusions);
  const hiddenIds = new Set(scanned.hidden.map((f) => f.id));
  const nowExcluded = plan.items.filter((item) => hiddenIds.has(item.id)
    || excluded.matches({ id: item.id, ruleId: item.ruleId }));
  const stillPlanned = plan.items.filter((item) => !nowExcluded.includes(item));
  const check = checkPlanAgainstScan({ ...plan, items: stillPlanned }, fresh, env.home);
  if (!check.ok) {
    return refuse(env, check.error, asJson);
  }
  // The scan can take minutes: a plan that expired meanwhile is refused and stays unused.
  const lateRefusal = planRefusal(plan, { now: env.now(), rulesVersion: env.rulesVersion });
  if (lateRefusal !== null) {
    return refuse(env, lateRefusal, asJson);
  }
  // Used from here on, whatever happens next: a code never removes twice. The claim is an exclusive
  // file create, so of two runs of one code that both passed the scan only one goes on, and a plan
  // file edited back to unused stays used.
  try {
    if (!(await store.claim(code, env.now()))) {
      return refuse(env, 'This plan was already used. A plan works once; make a new plan.', asJson);
    }
    await store.markUsed(plan, env.now());
  } catch (error: unknown) {
    // A link in the plan folder is never written through: nothing is removed.
    if (isDataPlaceRefused(error)) {
      return refuse(env, `Nothing was removed: ${error.message}`, asJson);
    }
    throw error;
  }
  let outcome: RemovalOutcome = { runId: null, moved: [], deleted: [], skipped: [] };
  if (check.ids.length > 0) {
    // A fresh context for the removal: the module must not reuse what the scan cached.
    const ctx = env.scanContext(thresholds);
    const { runner } = env;
    const removed = await env.removal.removeFindings({
      report: fresh,
      rules: env.rules,
      ids: check.ids,
      mode: plan.mode,
      ctx,
      ...(runner === undefined ? {} : { findAgain: (ids) => runner.findAgain(ids, ctx) }),
    });
    outcome = scrubDeep(removed, env.home);
  }
  const excludedSkips = nowExcluded.map((item) => ({
    id: scrubHome(item.id, env.home),
    ...(item.path === null ? {} : { displayPath: item.path }),
    reason: 'you chose never to have it suggested since the plan was made',
  }));
  outcome = { ...outcome, skipped: [...excludedSkips, ...check.skipped, ...outcome.skipped] };
  if (asJson) {
    json(env, {
      schema: 'mac-cleaner.removal',
      schemaVersion: 1,
      code,
      mode: plan.mode,
      ...outcome,
      movedBytes: sumBytes(outcome.moved),
      deletedBytes: sumBytes(outcome.deleted),
      undo: outcome.moved.length > 0 && outcome.runId !== null ? `${env.cli} restore ${outcome.runId}` : null,
    });
  } else {
    env.out(formatRemoval(printableDeep(outcome), env.cli));
  }
  // Aborted: nothing was removed for a reason that applies to the whole request (like a refusal).
  return outcome.aborted === undefined ? EXIT.ok : EXIT.refused;
}
