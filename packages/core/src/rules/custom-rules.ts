// Loads the custom rules of rules/custom/ (constitution II): rules written for one Mac, Needs review
// only. Every field the app relies on is checked here, at run time, because a type can be cast away;
// a valid rule is copied once, checked, and marked custom by this loader, never by its own file. A
// refused one becomes a stand-in that offers nothing and says why under "could not check", so one
// broken file never stops the app.
import { CUSTOM_EVIDENCE } from './sources.ts';
import type { CustomRule, Rule } from './types.ts';

/** `custom/`, then words of lower-case letters and digits, joined by single hyphens or slashes. */
const CUSTOM_ID = /^custom(\/[a-z0-9]+(-[a-z0-9]+)*)+$/;

/** The stand-ins of refused rules get IDs under this prefix (`custom/refused-1`); no rule may use it. */
export const REFUSED_PREFIX = 'custom/refused-';

export interface RefusedCustomRule {
  /** Position in CUSTOM_RULES, counted from 1. */
  position: number;
  /** The ID the rule declared, or "" when it had none. */
  id: string;
  reasons: string[];
}

export interface LoadedCustomRules {
  /** Valid custom rules, marked custom, then one stand-in per refused rule. */
  rules: Rule[];
  refused: RefusedCustomRule[];
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Why a custom rule cannot be loaded; empty when it can. `taken` holds the IDs already in use. */
export function customRuleProblems(rule: CustomRule, taken: ReadonlySet<string>): string[] {
  // Read as unknown: the file may have been cast past the CustomRule type.
  const r = rule as unknown as Record<string, unknown>;
  const reasons: string[] = [];
  const id = text(r['id']);
  if (!CUSTOM_ID.test(id)) {
    reasons.push('its ID must start with custom/ and use only lower-case letters, digits, hyphens and slashes');
  } else if (id.startsWith(REFUSED_PREFIX)) {
    reasons.push(`IDs starting with ${REFUSED_PREFIX} are kept for refused rules`);
  } else if (taken.has(id)) {
    reasons.push('its ID is already used by another rule');
  }
  const version = r['version'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    reasons.push('its version must be a whole number from 1');
  }
  for (const [field, what] of [['title', 'a title'], ['why', 'a why text'], ['after', 'an after text']] as const) {
    if (text(r[field]) === '') {
      reasons.push(`it needs ${what} (shown with every finding)`);
    }
  }
  if (r['list'] !== 'review') {
    reasons.push('custom rules can only be Needs review');
  }
  const action = r['action'] as { kind?: unknown } | undefined;
  if (action?.kind !== 'quarantine' && action?.kind !== 'report') {
    reasons.push(action?.kind === 'command'
      ? 'custom rules cannot delete for good with a tool command'
      : 'its action must be quarantine or report');
  }
  if (r['cleanup'] !== undefined) {
    reasons.push('custom rules cannot list cleanup commands; use a report action with one command');
  }
  if (text(r['risk']) === '') {
    reasons.push('it needs a risk text (what the user accepts by removing it)');
  }
  const sources = r['sources'];
  if (!(Array.isArray(sources) && sources.length > 0) && text(r['reasoning']) === '') {
    reasons.push('it needs a source or a reasoning text');
  }
  if (!text(r['evidence']).startsWith(`${CUSTOM_EVIDENCE}#`)) {
    reasons.push(`its evidence must be a section of ${CUSTOM_EVIDENCE}`);
  }
  if (typeof r['roots'] !== 'function' || typeof r['find'] !== 'function') {
    reasons.push('it needs roots and find');
  }
  return reasons;
}

function standIn(refused: RefusedCustomRule, id: string): Rule {
  const name = refused.id === '' ? `number ${String(refused.position)}` : refused.id;
  const message = `Refused custom rule ${name}: ${refused.reasons.join('; ')}. `
    + 'Fix it in packages/core/src/rules/custom/.';
  return {
    id,
    origin: 'custom',
    version: 1,
    list: 'review',
    title: `Custom rule ${name}`,
    why: 'A custom rule that Mac Cleaner refused, so it offers nothing.',
    after: 'Nothing is offered.',
    risk: message,
    reasoning: message,
    action: { kind: 'report' },
    sources: [],
    evidence: CUSTOM_EVIDENCE,
    roots: () => [],
    find: () => Promise.resolve({ status: 'not-checked', reason: message }),
  };
}

/** Checks the custom rules against each other and against `globalIds`, and marks them custom. */
export function loadCustomRules(defs: readonly CustomRule[], globalIds: Iterable<string>): LoadedCustomRules {
  const taken = new Set(globalIds);
  const valid: Rule[] = [];
  const refused: RefusedCustomRule[] = [];
  defs.forEach((def, index) => {
    // Checked and stored as one copy: a getter cannot show the check one value and the app another.
    const copy = { ...def };
    const reasons = customRuleProblems(copy, taken);
    if (reasons.length > 0) {
      refused.push({ position: index + 1, id: text((copy as unknown as Record<string, unknown>)['id']), reasons });
      return;
    }
    taken.add(copy.id);
    valid.push({ ...copy, origin: 'custom' });
  });
  // No valid rule uses the prefix, so these IDs are free.
  const standIns = refused.map((r) => standIn(r, `${REFUSED_PREFIX}${String(r.position)}`));
  return { rules: [...valid, ...standIns], refused };
}
