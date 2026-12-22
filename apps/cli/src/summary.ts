// The compact summary for people (`scan --summary`) and agents (`scan --summary --json`).
// It is built by copying an allowlist of fields, never by spreading findings, so that absolute
// paths, raw facts and tool output cannot leak into it. Every string passes through scrubHome.
import { formatBytes, formatNumber, scrubHome } from '@mac-cleaner/core';
import type { AppEntry, Finding, ScanProblem, ScanReport } from '@mac-cleaner/core';
import { daysSince, UNUSED_APP_DAYS } from '@mac-cleaner/core/app-usage';

import { isReportOnly, removalKind, sumBytes, unusedApps } from './findings.ts';
import type { RemovalKind } from './findings.ts';
import { pad, problemLines, scrubProblems } from './output.ts';
import { RETENTION_DAYS } from './removal-port.ts';
import type { Thresholds } from './thresholds.ts';

interface SummaryItem {
  /** The finding ID, used by `plan --exclude`. Relative to the home folder, never absolute. */
  id: string;
  title: string;
  /** The folder with ~, or null when the owning tool removes it (Docker). */
  path: string | null;
  /** 0 when the size is unknown (`sizeUnknown`). */
  bytes: number;
  /** Some entries could not be read, so the size is a lower bound. */
  sizeIsLowerBound: boolean;
  /** The size is not known (pnpm cannot say beforehand how much its prune frees); `bytes` is 0. */
  sizeUnknown: boolean;
  removal: RemovalKind;
  /** False when it waits (for example its app is running). */
  ready: boolean;
  /** Why it waits. Empty when ready. */
  waits: string[];
  /** When the folder itself was created (ISO), or null when unknown or not a folder. */
  created: string | null;
  /** The newest change of anything inside (ISO), or null when unknown or not a folder. */
  updated: string | null;
}

/** A row of the System list as the app shows it: one folder's log archives are one row. */
interface SummarySystemRow {
  title: string;
  /** The folder or file; system paths are shown as they are, the home folder as ~. */
  path: string | null;
  /** Null when macOS does not report the size (Time Machine local snapshots). */
  bytes: number | null;
  /** How many paths the row stands for. */
  paths: number;
}

interface ListTotal {
  items: number;
  bytes: number;
}

export interface SummaryV1 {
  schema: 'mac-cleaner.summary';
  schemaVersion: 1;
  rulesVersion: number;
  /** Custom rules (rules/custom/, written on this Mac). Present only when there are any. */
  customRules?: number;
  scannedAt: string;
  /** When a project (or one in a git worktree) counted as inactive in this scan. */
  thresholds: Thresholds;
  totals: {
    /** ready: not waiting. plannable: ready and moved to quarantine, so `plan --safe` takes it. */
    safe: ListTotal & { readyItems: number; readyBytes: number; plannableItems: number; plannableBytes: number };
    /** items: what you decide on, one project's node_modules folders counting as one. paths: every path. */
    review: ListTotal & {
      paths: number;
      /** Items of custom rules (written on this Mac, not reviewed by the project). Present only when there are any. */
      custom?: ListTotal;
    };
    /**
     * Report-only items outside the System list: shown only; you remove them yourself (for example
     * Docker data, the Trash, macOS installers).
     */
    reportOnly: ListTotal;
    /** The System list: outside the home folder, needs an admin password; shown only. */
    system: ListTotal & { paths: number };
    unusedApps: { apps: number; bytes: number; days: number };
    /** Items hidden because the user chose "Never suggest this" in the app. error: they could not be read. */
    hidden: ListTotal & { error: string | null };
  };
  /** Safe items, largest first. */
  safe: SummaryItem[];
  /** System rows, largest first. Shown only: the CLI never removes them. */
  system: SummarySystemRow[];
  /** Rules that could not look (no permission, tool missing, Docker not running). */
  notChecked: ScanProblem[];
  /** Rules whose proposals the scanner refused, or that failed. */
  errors: ScanProblem[];
}

function total(findings: readonly Finding[]): ListTotal {
  return { items: findings.length, bytes: sumBytes(findings) };
}

/** Items as the app shows them: findings of one group (a project's folders) count once. */
function grouped(findings: readonly Finding[]): ListTotal & { paths: number } {
  return {
    ...total(findings),
    items: new Set(findings.map((f) => f.group?.id ?? f.id)).size,
    paths: findings.length,
  };
}

/** A size the scan does not know (a tool that cannot say beforehand, Time Machine snapshots). */
function sizeUnknown(finding: Finding): boolean {
  return finding.sizeUnknown === true;
}

/** The System list's rows, as the app groups them, largest first. */
function systemRows(findings: readonly Finding[], home: string): SummarySystemRow[] {
  const rows = new Map<string, Finding[]>();
  for (const finding of findings) {
    const key = finding.group?.id ?? finding.id;
    rows.set(key, [...(rows.get(key) ?? []), finding]);
  }
  return [...rows.values()].map(([first, ...rest]): SummarySystemRow => {
    const members = first === undefined ? [] : [first, ...rest];
    const group = rest.length > 0 ? first?.group : undefined;
    const path = group === undefined ? first?.displayPath : group.displayPath;
    return {
      title: scrubHome(group === undefined ? first?.title ?? '' : `${group.title} · ${formatNumber(members.length)} files`, home),
      path: path === undefined ? null : scrubHome(path, home),
      bytes: members.every(sizeUnknown) ? null : sumBytes(members),
      paths: members.filter((f) => f.path !== undefined).length,
    };
  }).sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0));
}

export function buildSummary(
  report: ScanReport,
  apps: readonly AppEntry[],
  options: {
    home: string;
    now: Date;
    rulesVersion: number;
    /** How many custom rules ran; 0 or missing leaves `customRules` out. */
    customRules?: number;
    thresholds: Thresholds;
    hidden?: ListTotal & { error: string | null };
  },
): SummaryV1 {
  const { home } = options;
  const safe = report.findings
    .filter((f) => f.list === 'safe' && !isReportOnly(f))
    .sort((a, b) => b.bytes - a.bytes);
  const ready = safe.filter((f) => f.blockedBy.length === 0);
  const plannable = ready.filter((f) => removalKind(f) === 'quarantine');
  const unused = unusedApps(apps, options.now);
  const system = report.findings.filter((f) => f.list === 'system');
  const review = report.findings.filter((f) => f.list === 'review' && !isReportOnly(f));
  const customReview = grouped(review.filter((f) => f.origin === 'custom'));
  return {
    schema: 'mac-cleaner.summary',
    schemaVersion: 1,
    rulesVersion: options.rulesVersion,
    ...(options.customRules === undefined || options.customRules === 0 ? {} : { customRules: options.customRules }),
    scannedAt: report.finishedAt,
    thresholds: options.thresholds,
    totals: {
      safe: {
        ...total(safe),
        readyItems: ready.length,
        readyBytes: total(ready).bytes,
        plannableItems: plannable.length,
        plannableBytes: total(plannable).bytes,
      },
      review: {
        ...grouped(review),
        ...(customReview.paths === 0 ? {} : { custom: { items: customReview.items, bytes: customReview.bytes } }),
      },
      reportOnly: total(report.findings.filter((f) => f.list !== 'system' && isReportOnly(f))),
      system: { ...grouped(system), paths: system.filter((f) => f.path !== undefined).length },
      unusedApps: {
        apps: unused.length,
        bytes: unused.reduce((sum, a) => sum + a.totalBytes, 0),
        days: UNUSED_APP_DAYS,
      },
      hidden: options.hidden === undefined
        ? { items: 0, bytes: 0, error: null }
        : { ...options.hidden, error: options.hidden.error === null ? null : scrubHome(options.hidden.error, home) },
    },
    safe: safe.map((f) => ({
      id: scrubHome(f.id, home),
      title: scrubHome(f.title, home),
      path: f.displayPath === undefined ? null : scrubHome(f.displayPath, home),
      bytes: f.bytes,
      sizeIsLowerBound: f.partial,
      sizeUnknown: sizeUnknown(f),
      removal: removalKind(f),
      ready: f.blockedBy.length === 0,
      waits: f.blockedBy.map((reason) => scrubHome(reason, home)),
      created: f.created ?? null,
      updated: f.newestChange ?? null,
    })),
    system: systemRows(system, home),
    notChecked: scrubProblems(report.notChecked, home),
    errors: scrubProblems(report.errors, home),
  };
}

const REMOVAL_TEXT: Record<RemovalKind, string> = {
  'quarantine': `quarantine, restorable for ${String(RETENTION_DAYS)} days`,
  'deleted-for-good': 'deleted for good by its own tool; not in CLI plans',
};

/** "updated 2026-07-01, 171 days ago" (days before the scan), or "updated unknown". */
export function updatedText(updated: string | null, scannedAt: string): string {
  if (updated === null) {
    return 'updated unknown';
  }
  const days = daysSince(updated, Date.parse(scannedAt));
  const ago = days < 1 ? 'today' : days === 1 ? '1 day ago' : `${formatNumber(days)} days ago`;
  return `updated ${updated.slice(0, 10)}, ${ago}`;
}

/** The human summary. `cli` is how to run the CLI, for the hint at the end. */
export function formatSummary(summary: SummaryV1, cli: string): string {
  const { totals } = summary;
  const size = (bytes: number): string => formatBytes(bytes).padStart(9);
  const lines = [
    `Mac Cleaner summary (read only) · rules version ${summary.rulesVersion} · scanned ${summary.scannedAt}`,
    '',
    `  Safe to remove     ${formatNumber(totals.safe.items).padStart(4)} items ${size(totals.safe.bytes)}`
    + `   in a plan now: ${formatNumber(totals.safe.plannableItems)} items, ${formatBytes(totals.safe.plannableBytes)}`,
    `  Needs review       ${formatNumber(totals.review.items).padStart(4)} items ${size(totals.review.bytes)}`
    + `   ${totals.review.paths === totals.review.items ? '' : `${formatNumber(totals.review.paths)} paths; `}`
    + (totals.review.custom === undefined ? '' : `${formatNumber(totals.review.custom.items)} custom (rules written on this Mac); `)
    + 'decide in the app; never removed from the command line',
    `  Report only        ${formatNumber(totals.reportOnly.items).padStart(4)} items ${size(totals.reportOnly.bytes)}`
    + '   shown only; you remove them yourself (for example Docker data, the Trash, macOS installers)',
    `  System             ${formatNumber(totals.system.items).padStart(4)} items ${size(totals.system.bytes)}`
    + '   outside your home folder, needs an admin password; shown only',
    `  Unused apps        ${formatNumber(totals.unusedApps.apps).padStart(4)} apps  ${size(totals.unusedApps.bytes)}`
    + `   not opened for ${formatNumber(totals.unusedApps.days)}+ days; shown only`,
    `  Inactive projects: unchanged for ${formatNumber(summary.thresholds.staleProjectDays)} days, `
    + `${formatNumber(summary.thresholds.staleWorktreeDays)} in a git worktree`,
  ];
  if (totals.hidden.items > 0) {
    lines.push(`  Hidden by you      ${formatNumber(totals.hidden.items).padStart(4)} items ${size(totals.hidden.bytes)}`
      + `   you chose never to have them suggested (${cli} exclusions list)`);
  }
  if (totals.hidden.error !== null) {
    lines.push(`  Your "Never suggest this" choices were not applied: ${totals.hidden.error}.`);
  }
  if (summary.safe.length > 0) {
    lines.push('', 'SAFE TO REMOVE, largest first');
    for (const item of summary.safe) {
      const bytes = item.sizeUnknown ? 'unknown' : `${item.sizeIsLowerBound ? '≥ ' : ''}${formatBytes(item.bytes)}`;
      lines.push(`  ${bytes.padStart(10)}  ${pad(item.title, 28)} ${item.path ?? 'removed by its own tool'}`);
      lines.push(`              id: ${item.id} · ${REMOVAL_TEXT[item.removal]} · ${updatedText(item.updated, summary.scannedAt)}`);
      for (const reason of item.waits) {
        lines.push(`              ⏸ waits because ${reason}`);
      }
    }
  }
  if (summary.system.length > 0) {
    lines.push('', 'SYSTEM, shown only (removing needs an admin password; Mac Cleaner does not)');
    for (const row of summary.system) {
      const bytes = row.bytes === null ? 'unknown' : formatBytes(row.bytes);
      lines.push(`  ${bytes.padStart(10)}  ${pad(row.title, 40)} ${row.path ?? ''}`.trimEnd());
    }
  }
  lines.push(
    ...problemLines('Not checked', summary.notChecked),
    ...problemLines('Refused or failed (please report these)', summary.errors),
  );
  lines.push(
    '',
    'Sizes are space on disk in decimal units (1 GB = 1,000,000,000 bytes).',
    totals.safe.plannableItems > 0
      ? `Next: \`${cli} plan --safe\` builds a removal plan with a confirmation code. Nothing is removed yet.`
      : 'Nothing is ready to remove right now.',
  );
  return lines.join('\n');
}
