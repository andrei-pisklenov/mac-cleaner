// Removal plans: what `plan --safe` offers, the confirmation code that names it, the file that
// keeps it until `remove --plan <code>`, and the checks that decide whether it still holds.
//
// The plan file sits in the user's own folder, so `remove` never trusts it for paths: it keeps
// only IDs, sizes and display text, and `remove` resolves the IDs against a fresh scan. The code is
// a checksum against mistakes, not a signature: anyone who can write the folder can compute it.
// That is fine, because a plan can only name Safe items a fresh scan finds ready.
import { createHash } from 'node:crypto';
import path from 'node:path';

import { CLI_PLAN_FOLDER, createDataFile, formatBytes, readDataFile, scrubHome, writeDataFile } from '@mac-cleaner/core';
import type { Finding, RemovalMode, ScanReport } from '@mac-cleaner/core';

import { isReportOnly, removalKind, sumBytes } from './findings.ts';
import type { SkippedItem } from './removal-port.ts';
import { RETENTION_DAYS } from './removal-port.ts';
import type { Thresholds } from './thresholds.ts';
import { validThresholds } from './thresholds.ts';

/** A plan can be used for this long after it was made. */
export const PLAN_LIFETIME_MS = 15 * 60_000;

/** A planned item whose size moved more than this (relative, with a floor) is skipped. */
const SIZE_TOLERANCE = 0.1;
const SIZE_TOLERANCE_FLOOR = 10_000_000;

interface PlanItem {
  id: string;
  title: string;
  /** With ~; for display only, never used to find the files. */
  path: string | null;
  bytes: number;
  ruleId: string;
  ruleVersion: number;
}

interface NotIncluded {
  id: string;
  title: string;
  /** 0 when the size is unknown (`sizeUnknown`). */
  bytes: number;
  /** The size is not known (pnpm cannot say beforehand how much its prune frees). */
  sizeUnknown: boolean;
  reason: string;
}

export interface PlanV1 extends Thresholds {
  schema: 'mac-cleaner.plan';
  schemaVersion: 1;
  /**
   * Confirmation code, XXXX-XXXX. Derived from scannedAt, createdAt, rulesVersion, mode, the two
   * inactivity thresholds (staleProjectDays, staleWorktreeDays) and the item IDs and sizes.
   */
  code: string;
  createdAt: string;
  expiresAt: string;
  scannedAt: string;
  rulesVersion: number;
  /** quarantine (restorable for retentionDays) or permanent (deleted for good, Safe items only). */
  mode: RemovalMode;
  /** Null for permanent plans. */
  retentionDays: number | null;
  items: PlanItem[];
  totalBytes: number;
  /** Safe items left out: waiting, excluded, or deleted for good by their own tool. */
  notIncluded: NotIncluded[];
  /** Set when `remove` used the plan; a plan works once. */
  usedAt: string | null;
}

// Crockford's base32: no I, L, O or U, so a code read aloud or retyped is hard to get wrong.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{8}$/;

interface CodeInput extends Thresholds {
  scannedAt: string;
  createdAt: string;
  rulesVersion: number;
  mode: RemovalMode;
  items: readonly { id: string; bytes: number }[];
}

/**
 * The code for a set of items scanned at a given time. Same input, same code. It also covers
 * when the plan was made, with which rules and in which mode, so an accidental edit of the plan
 * file makes the code stop matching. It is not a signature: `remove` never trusts the file beyond
 * its IDs.
 */
export function planCode(input: CodeInput): string {
  const lines = input.items.map((item) => `${item.id}\t${item.bytes}`).sort();
  const header = [
    input.scannedAt,
    input.createdAt,
    String(input.rulesVersion),
    input.mode,
    `${String(input.staleProjectDays)}/${String(input.staleWorktreeDays)}`,
  ];
  const digest = createHash('sha256').update([...header, ...lines].join('\n')).digest();
  let bits = 0n;
  for (const byte of digest.subarray(0, 5)) {
    bits = (bits << 8n) | BigInt(byte);
  }
  let code = '';
  for (let i = 0; i < 8; i += 1) {
    code = (ALPHABET[Number(bits & 31n)] ?? '0') + code;
    bits >>= 5n;
  }
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** Accepts the code as typed (any case, with or without the dash); null when it cannot be one. */
export function normalizeCode(input: string): string | null {
  const compact = input.toUpperCase().replace(/[\s-]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0');
  return CODE_PATTERN.test(compact) ? `${compact.slice(0, 4)}-${compact.slice(4)}` : null;
}

interface PlanOptions {
  home: string;
  now: Date;
  rulesVersion: number;
  exclude: readonly string[];
  mode: RemovalMode;
  /** The thresholds the scan used; `remove` scans again with the same. */
  thresholds: Thresholds;
}

type PlanResult = { ok: true; plan: PlanV1 } | { ok: false; error: string };

/** Builds a plan from a scan: the ready Safe items that move to quarantine, minus exclusions. */
export function buildPlan(report: ScanReport, options: PlanOptions): PlanResult {
  const { home } = options;
  // Custom rules are Needs review only (the loader refuses others); never planned even if one slipped through.
  const safe = report.findings.filter((f) => f.list === 'safe' && f.origin !== 'custom' && !isReportOnly(f));
  const unknown = options.exclude.filter((id) => !safe.some((f) => f.id === id));
  if (unknown.length > 0) {
    return { ok: false, error: `Not a Safe item in this scan: ${unknown.map((id) => scrubHome(id, home)).join(', ')}` };
  }
  const items: PlanItem[] = [];
  const notIncluded: NotIncluded[] = [];
  const skip = (f: Finding, reason: string): void => {
    notIncluded.push({
      id: scrubHome(f.id, home),
      title: scrubHome(f.title, home),
      bytes: f.bytes,
      sizeUnknown: f.sizeUnknown === true,
      reason: scrubHome(reason, home),
    });
  };
  for (const f of [...safe].sort((a, b) => b.bytes - a.bytes)) {
    if (options.exclude.includes(f.id)) {
      skip(f, 'excluded');
    } else if (removalKind(f) !== 'quarantine') {
      skip(f, 'its own tool deletes it, so the command line does not remove it in this version');
    } else if (f.blockedBy.length > 0) {
      skip(f, `waits because ${f.blockedBy.join('; ')}`);
    } else {
      items.push({
        id: f.id,
        title: scrubHome(f.title, home),
        path: f.displayPath === undefined ? null : scrubHome(f.displayPath, home),
        bytes: f.bytes,
        ruleId: f.ruleId,
        ruleVersion: f.ruleVersion,
      });
    }
  }
  const createdAt = options.now.toISOString();
  return {
    ok: true,
    plan: {
      schema: 'mac-cleaner.plan',
      schemaVersion: 1,
      code: planCode({
        scannedAt: report.finishedAt,
        createdAt,
        rulesVersion: options.rulesVersion,
        mode: options.mode,
        ...options.thresholds,
        items,
      }),
      createdAt,
      expiresAt: new Date(options.now.getTime() + PLAN_LIFETIME_MS).toISOString(),
      scannedAt: report.finishedAt,
      rulesVersion: options.rulesVersion,
      mode: options.mode,
      ...options.thresholds,
      retentionDays: options.mode === 'quarantine' ? RETENTION_DAYS : null,
      items,
      totalBytes: sumBytes(items),
      notIncluded,
      usedAt: null,
    },
  };
}

/** Why a stored plan may not be used now, or null when it may. Does not look at the disk. */
export function planRefusal(plan: PlanV1, options: { now: Date; rulesVersion: number }): string | null {
  const created = Date.parse(plan.createdAt);
  const now = options.now.getTime();
  if (planCode(plan) !== plan.code) {
    return 'The plan file was changed after it was made. Make a new plan.';
  }
  if (plan.usedAt !== null) {
    return `This plan was already used at ${plan.usedAt}. A plan works once; make a new plan.`;
  }
  if (Number.isNaN(created) || created > now) {
    return 'The plan has an invalid creation time. Make a new plan.';
  }
  if (now - created > PLAN_LIFETIME_MS) {
    return `The plan expired at ${plan.expiresAt} (plans are valid for ${String(PLAN_LIFETIME_MS / 60_000)} minutes). Make a new plan.`;
  }
  if (plan.rulesVersion !== options.rulesVersion) {
    return 'The rules changed since the plan was made. Make a new plan.';
  }
  return null;
}

type PlanCheck =
  | { ok: true; ids: string[]; skipped: SkippedItem[] }
  | { ok: false; error: string };

function withinTolerance(planned: number, now: number): boolean {
  return Math.abs(now - planned) <= Math.max(planned * SIZE_TOLERANCE, SIZE_TOLERANCE_FLOOR);
}

/**
 * Compares a plan with a fresh scan. Refuses the whole plan when an item is gone or is no longer
 * the same kind of item; skips single items that wait now or whose size moved beyond tolerance.
 */
export function checkPlanAgainstScan(plan: PlanV1, fresh: ScanReport, home: string): PlanCheck {
  const byId = new Map(fresh.findings.map((f) => [f.id, f]));
  const ids: string[] = [];
  const skipped: SkippedItem[] = [];
  for (const item of plan.items) {
    const finding = byId.get(item.id);
    const label = `${item.title} (${item.path ?? scrubHome(item.id, home)})`;
    if (finding === undefined) {
      return { ok: false, error: `The items changed since the plan: ${label} is no longer found. Make a new plan.` };
    }
    // The same kinds of item buildPlan takes, so a hand-written plan cannot name anything else.
    if (finding.list !== 'safe' || finding.origin === 'custom' || isReportOnly(finding)
      || removalKind(finding) !== 'quarantine' || finding.ruleVersion !== item.ruleVersion) {
      return { ok: false, error: `The items changed since the plan: ${label} is no longer the same item. Make a new plan.` };
    }
    const base = { id: scrubHome(item.id, home), ...(item.path === null ? {} : { displayPath: item.path }) };
    if (finding.blockedBy.length > 0) {
      skipped.push({ ...base, reason: scrubHome(`waits because ${finding.blockedBy.join('; ')}`, home) });
    } else if (!withinTolerance(item.bytes, finding.bytes)) {
      skipped.push({
        ...base,
        reason: `its size changed from ${formatBytes(item.bytes)} to ${formatBytes(finding.bytes)} since the plan`,
      });
    } else {
      ids.push(item.id);
    }
  }
  return { ok: true, ids, skipped };
}

function isPlanItem(value: unknown): value is PlanItem {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const item = value as Partial<PlanItem>;
  return typeof item.id === 'string' && typeof item.title === 'string'
    && (typeof item.path === 'string' || item.path === null) && typeof item.bytes === 'number'
    && typeof item.ruleId === 'string' && typeof item.ruleVersion === 'number';
}

/** Every field `remove` reads has the type it needs; anything else makes the file damaged. */
function isPlan(value: unknown): value is PlanV1 {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const plan = value as Partial<PlanV1>;
  return plan.schema === 'mac-cleaner.plan' && plan.schemaVersion === 1 && typeof plan.code === 'string'
    && (plan.mode === 'quarantine' || plan.mode === 'permanent')
    && typeof plan.createdAt === 'string' && typeof plan.expiresAt === 'string' && typeof plan.scannedAt === 'string'
    && typeof plan.rulesVersion === 'number' && (typeof plan.usedAt === 'string' || plan.usedAt === null)
    && validThresholds(plan) && Array.isArray(plan.items) && plan.items.every(isPlanItem);
}

/** What the plan folder holds for a code: no file, a file that is not a valid plan for it, or the plan. */
type LoadedPlan = { status: 'missing' } | { status: 'damaged' } | { status: 'found'; plan: PlanV1 };

/**
 * Plans on disk, one file per code, readable only by the user. Every write and read goes through
 * core's data-files.ts (specs/20261221-122204-data-files-no-links/): the plan folder is reached by
 * identity, a link there is refused (DataPlaceRefused), never followed, and a plan file is replaced
 * as a whole, never written in place.
 */
export class PlanStore {
  private readonly folder: string;

  constructor(folder: string) {
    this.folder = folder;
  }

  /** The plans of this home: inside the app's data folder, which the deny-list protects, so no rule can offer them. */
  static forHome(home: string): PlanStore {
    return new PlanStore(path.join(home, CLI_PLAN_FOLDER));
  }

  private file(code: string): string {
    // normalizeCode guarantees eight letters and digits, so the name cannot leave the folder.
    return path.join(this.folder, `${code}.json`);
  }

  async save(plan: PlanV1): Promise<void> {
    await writeDataFile(this.file(plan.code), `${JSON.stringify(plan, null, 2)}\n`);
  }

  /**
   * The plan for a normalized code. A file that cannot be read, is not a plan for this code, or is
   * a link (or another place that is not a plain file of the user's) is damaged.
   */
  async load(code: string): Promise<LoadedPlan> {
    let text: string | null;
    try {
      text = await readDataFile(this.file(code));
    } catch {
      return { status: 'damaged' };
    }
    if (text === null) {
      return { status: 'missing' };
    }
    try {
      const parsed: unknown = JSON.parse(text);
      return isPlan(parsed) && parsed.code === code ? { status: 'found', plan: parsed } : { status: 'damaged' };
    } catch {
      return { status: 'damaged' };
    }
  }

  /**
   * Claims the plan for one removal: creates `<code>.used` exclusively, so two `remove` runs of the
   * same code, or a plan file edited back to unused, cannot both pass. False when it was claimed
   * (anything at that name, a link included, counts as claimed).
   */
  async claim(code: string, now: Date): Promise<boolean> {
    return createDataFile(path.join(this.folder, `${code}.used`), `${now.toISOString()}\n`, { makeFolders: true });
  }

  /** Marks the plan used. The CLI may not delete files, so used plans stay, marked. */
  async markUsed(plan: PlanV1, now: Date): Promise<void> {
    await this.save({ ...plan, usedAt: now.toISOString() });
  }
}
