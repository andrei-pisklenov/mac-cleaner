// Running a finding's rule again at the moment of removal (FR-007), for path findings (guard.ts)
// and tool commands (commands.ts). The app and the command line run them in a scan process, so that a
// folder macOS does not answer for cannot hold up a removal, or the app, for good.
import type { AgainOutcome } from '../scan-process/job.ts';
import type { Candidate, Rule, RuleOutcome, ScanContext } from '../rules/types.ts';
import { findingId } from '../scanner.ts';
import type { Finding } from '../scanner.ts';

/** The rule's fresh outcome, and the candidate in it that the finding came from (if any). */
interface FoundAgain {
  outcome: RuleOutcome;
  candidate: Candidate | undefined;
  /** The rule's checked roots (resolveRoots), when they were worked out together with the outcome. */
  roots?: string[];
}

/** Runs rules on a fresh context somewhere else and gives each one's answer by its ID. */
export type AskAgain = (ruleIds: readonly string[]) => Promise<Record<string, AgainOutcome>>;

export type FindAgain = (finding: Finding, rule: Rule) => Promise<FoundAgain>;

/**
 * Runs each rule at most once for one request on the fresh context: selecting 200 project folders
 * of one rule runs it once, not 200 times. The facts are still taken after the user confirmed,
 * and every move still happens after all checks.
 */
export function findOncePerRule(ctx: ScanContext): FindAgain {
  const outcomes = new Map<string, Promise<RuleOutcome>>();
  return async (finding, rule) => {
    let outcome = outcomes.get(rule.id);
    if (outcome === undefined) {
      outcome = rule.find(ctx);
      outcomes.set(rule.id, outcome);
    }
    const found = await outcome;
    return { outcome: found, candidate: candidateOf(found, finding, rule) };
  };
}

function candidateOf(outcome: RuleOutcome, finding: Finding, rule: Rule): Candidate | undefined {
  return outcome.status === 'found'
    ? outcome.candidates.find((c) => findingId(rule.id, c.key) === finding.id)
    : undefined;
}

/** The same with `ask`, which runs all of a request's rules at once somewhere else (a scan process). */
export function findElsewhere(ask: AskAgain, ruleIds: readonly string[]): FindAgain {
  let answers: Promise<Record<string, AgainOutcome>> | undefined;
  return async (finding, rule) => {
    answers ??= ask(ruleIds);
    const answer = (await answers)[rule.id];
    if (answer === undefined || 'error' in answer) {
      throw new Error(answer?.error ?? 'its rule gave no answer');
    }
    return { outcome: answer.outcome, candidate: candidateOf(answer.outcome, finding, rule), roots: answer.roots };
  };
}
