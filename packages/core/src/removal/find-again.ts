// Running a finding's rule again at the moment of removal (FR-007), for path findings (guard.ts)
// and tool commands (commands.ts).
import type { Candidate, Rule, RuleOutcome, ScanContext } from '../rules/types.ts';
import { findingId } from '../scanner.ts';
import type { Finding } from '../scanner.ts';

/** The rule's fresh outcome, and the candidate in it that the finding came from (if any). */
interface FoundAgain {
  outcome: RuleOutcome;
  candidate: Candidate | undefined;
}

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
    return {
      outcome: found,
      candidate: found.status === 'found' ? found.candidates.find((c) => findingId(rule.id, c.key) === finding.id) : undefined,
    };
  };
}
