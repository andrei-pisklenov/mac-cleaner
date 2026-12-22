// One line per part of the smoke run: each check has a name, so a failure says which one failed.

/**
 * Logs `SMOKE <part> OK`, or `SMOKE <part> FAIL (<failing checks>)`, followed by the page's
 * answers, and returns true when every check passed. scripts/smoke.mjs looks for "SMOKE OK", the
 * line of the first part, whose name is ''.
 */
export function logChecks(part: string, checks: Readonly<Record<string, boolean>>, answers: unknown): boolean {
  const failing = Object.entries(checks).filter(([, passed]) => !passed).map(([name]) => name);
  const verdict = failing.length === 0 ? 'OK' : `FAIL (${failing.join(', ')})`;
  console.log(`${part === '' ? 'SMOKE' : `SMOKE ${part}`} ${verdict} ${JSON.stringify(answers)}`);
  return failing.length === 0;
}
