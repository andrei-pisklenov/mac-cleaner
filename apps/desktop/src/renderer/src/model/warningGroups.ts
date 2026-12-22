// Step 1 of the Needs review confirmation: rows that share their main warning are shown under
// it once (spec 20261219-221756-calm-removal-dialogs). Ticks stay per finding; this only groups.
import { attribute, attributedText } from './groups.ts';
import type { Entry } from './groups.ts';

/** One of a row's other warnings: the line under the row, and the text the row opens to. */
export interface ExtraWarning {
  /** Without parenthesised parts (package lists, the folders it applies to). */
  short: string;
  /** With them; the opened row shows it when it differs from `short`. */
  full: string;
}

export interface WarningRow {
  entry: Entry;
  extra: ExtraWarning[];
}

export interface WarningGroup {
  /** The main warning, or the row's ID when it has none. */
  key: string;
  /** The main warning in full, shown once above the group's rows; null when the row has none. */
  warning: string | null;
  /** Largest first, as the entries come. */
  rows: WarningRow[];
  bytes: number;
}

/**
 * A warning without its parenthesised parts, for the one line under a row: "Packages changed
 * after the last install (a, b and 89 more): hand edits there are lost" becomes "Packages
 * changed after the last install: hand edits there are lost". The full text stays one click away.
 */
export function shortWarning(text: string): string {
  let short = text;
  for (;;) {
    const next = short.replace(/\s*\([^()]*\)/g, '');
    if (next === short) {
      break;
    }
    short = next;
  }
  short = short.replace(/\s+([:;,.])/g, '$1').trim();
  return short === '' ? text : short;
}

/**
 * Groups the dialog's rows by their main warning: the first warning that applies to every folder
 * of the row (for one finding, its first warning; the rule's risk when the rule has one). Groups
 * come in the order of their largest row; a row without a warning stands alone.
 */
export function warningGroups(entries: readonly Entry[]): WarningGroup[] {
  const groups = new Map<string, WarningGroup>();
  for (const entry of entries) {
    const warnings = attribute(entry, (m) => m.warnings);
    const main = warnings.find((w) => w.where.length === 0) ?? null;
    const extra = warnings
      .filter((w) => w !== main)
      .map((w) => {
        const full = attributedText(w);
        return { short: shortWarning(full), full };
      });
    const key = main === null ? `row:${entry.id}` : `warning:${main.text}`;
    const row = { entry, extra };
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, { key, warning: main?.text ?? null, rows: [row], bytes: entry.bytes });
    } else {
      group.rows.push(row);
      group.bytes += entry.bytes;
    }
  }
  return [...groups.values()];
}
