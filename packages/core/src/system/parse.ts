// Parsers for the output of the system tools the probe runs (ps, lsof, tmutil) and for how a
// tool ended. Pure functions, tested on recorded output.

/** Parses `tmutil listlocalsnapshotdates` output ("2026-10-02-085515", local time), oldest first. */
export function parseSnapshotDates(stdout: string): Date[] {
  const dates: Date[] = [];
  for (const line of stdout.split('\n')) {
    const match = /^(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})(\d{2})$/.exec(line.trim());
    if (match === null) {
      continue;
    }
    type Parts = [number, number, number, number, number, number];
    const [year, month, day, hour, minute, second] = match.slice(1).map(Number) as Parts;
    const date = new Date(year, month - 1, day, hour, minute, second);
    if (!Number.isNaN(date.getTime())) {
      dates.push(date);
    }
  }
  return dates.sort((a, b) => a.getTime() - b.getTime());
}

/** How a tool ended, as execFile reports it in its error (null when it exited with 0). */
interface ExitInfo {
  code?: number | string | null | undefined;
  killed?: boolean;
  signal?: string | null;
}

/**
 * The tool's own exit code, or -1 when it did not finish by itself: killed after the timeout, cut
 * off at the output limit, or not started. Its output is then incomplete and must not be trusted
 * (a cut-off `lsof` listing would make files that are open look unused).
 */
export function exitCodeOf(error: ExitInfo | null): number {
  if (error === null) {
    return 0;
  }
  if (error.killed === true || (error.signal !== undefined && error.signal !== null) || typeof error.code !== 'number') {
    return -1;
  }
  return error.code;
}

/**
 * How lsof (4.91, the version macOS ships) writes a name it cannot print as it is:
 * - a backslash as `\\`, and backspace, form feed, newline, carriage return and tab as `\b`, `\f`,
 *   `\n`, `\r` and `\t`;
 * - any other control character in caret form: `^A` for 0x01, `^[` for escape;
 * - every other byte it cannot print as `\xNN`. Which bytes those are depends on the locale: in a
 *   UTF-8 locale (the probe sets one) `é 日本.txt` comes through as it is, without one as
 *   `\xc3\xa9 \xe6\x97\xa5...`. Characters that are never printable, such as a zero-width space,
 *   are `\xNN` bytes in both.
 * The backslash forms are exact, because a literal backslash is always doubled, and are decoded
 * here. The caret forms are not: `^A` is also what a name with a literal "^A" in it looks like. So
 * they stay as they are, and isInUse compares a path in that form instead (lsofCaretForm).
 */
const LSOF_ESCAPES = /(?:\\x[0-9a-fA-F]{2})+|\\[\\bfnrt]/g;
const LSOF_SIMPLE_ESCAPES: Readonly<Record<string, string>> = { '\\': '\\', 'b': '\b', 'f': '\f', 'n': '\n', 'r': '\r', 't': '\t' };

/** A name as lsof printed it, with the backslash escapes decoded; a run of `\xNN` is UTF-8 bytes. */
function decodeLsofName(name: string): string {
  return name.replace(LSOF_ESCAPES, (escape) => (escape[1] === 'x'
    ? Buffer.from(escape.replaceAll('\\x', ''), 'hex').toString('utf8')
    : LSOF_SIMPLE_ESCAPES[escape[1] ?? ''] ?? escape));
}

/**
 * `realPath` with its control characters in lsof's caret form, so it compares equal to a name from
 * parseLsofNames. A literal "^A" and the control character then look the same, which can only
 * make a file count as open when it is not.
 */
export function lsofCaretForm(realPath: string): string {
  // eslint-disable-next-line no-control-regex -- exactly the control characters lsof writes as ^X
  return realPath.replace(/[\x00-\x07\x0b\x0e-\x1f]/g, (c) => `^${String.fromCharCode(c.charCodeAt(0) + 0x40)}`);
}

/**
 * Paths from `lsof -nP -Fn` output: every line starting with "n" names an open file or folder.
 * Backslash escapes are decoded; caret forms are kept (see LSOF_ESCAPES).
 */
export function parseLsofNames(output: string): string[] {
  const names: string[] = [];
  for (const line of output.split('\n')) {
    if (line.startsWith('n/')) {
      // lsof appends notes such as " (deleted)" or "(revoked)"; keep the path only.
      names.push(decodeLsofName(line.slice(1).replace(/ \((deleted|revoked)\)$/, '')));
    }
  }
  return names;
}

/** Path of the outermost .app bundle an executable lives in, or null. */
export function appBundleOf(executable: string): string | null {
  const marker = executable.indexOf('.app/');
  return marker === -1 ? null : executable.slice(0, marker + '.app'.length);
}

/**
 * Parses `ps -o pid=,<column>=` output: each process ID with the rest of its line, which may hold
 * spaces. The probe reads three columns this way: comm (on macOS the full executable path), args
 * and ppid.
 */
export function parsePidColumn(output: string): Map<number, string> {
  const result = new Map<number, string>();
  for (const line of output.split('\n')) {
    const match = /^\s*(\d+)\s+(.+)$/.exec(line);
    if (match?.[1] !== undefined && match[2] !== undefined) {
      result.set(Number(match[1]), match[2].trim());
    }
  }
  return result;
}

/**
 * Process IDs of `ownPid` and every process that started it (shell, yarn, terminal), from
 * `ps -o pid=,ppid=` output. Used to keep the scanner from blocking on itself.
 */
export function ownProcessTree(parentsOutput: string, ownPid: number): Set<number> {
  const parentOf = parsePidColumn(parentsOutput);
  const chain = new Set<number>();
  let current: number | undefined = ownPid;
  while (current !== undefined && current > 1 && !chain.has(current)) {
    chain.add(current);
    const parent = parentOf.get(current);
    current = parent === undefined ? undefined : Number(parent);
  }
  return chain;
}
