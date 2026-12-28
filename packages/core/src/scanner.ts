import { checkCandidatePath, resolveRoots } from './candidate-path.ts';
import { leaveOverlapsToGlobalRules } from './custom-overlaps.ts';
import type { GlobalFolder } from './custom-overlaps.ts';
import { plural } from './format.ts';
import { measure } from './measure/measure.ts';
import type { Measurement } from './measure/measure.ts';
import { createMeasurePool } from './measure/pool.ts';
import type { MeasurePool } from './measure/pool.ts';
import type { SpawnMeasureWorker } from './measure/protocol.ts';
import { formatBytes } from './measure/size.ts';
import { scrubHome, tildify } from './paths.ts';
import { privacyProtectedPlace } from './privacy-places.ts';
import { noticingSkipped, readSession, ScanTimeoutError } from './reads.ts';
import type { Candidate, CleanupOption, ListName, Rule, RuleAction, ScanContext, Source } from './rules/types.ts';

export interface Finding {
  /** Stable ID: rule ID plus candidate key (findingId). Removal refers to findings by ID. */
  id: string;
  ruleId: string;
  ruleVersion: number;
  list: ListName;
  /** Present only when the rule is a custom rule (rules/custom/), written for this Mac. */
  origin?: 'custom';
  title: string;
  /** Absolute real path, when the finding is a path. */
  path?: string;
  /** The same path with ~ for display. */
  displayPath?: string;
  /** Device and inode of the path at scan time: removal checks it is still the same object. */
  device?: number;
  inode?: number;
  /** Allocated bytes on disk (or the size the owning tool reports for command findings); 0 when unknown. */
  bytes: number;
  /**
   * The size is not known: a finding without a path whose rule gives no size (a tool that cannot
   * say beforehand, a System item macOS does not size, a report item that could not be measured).
   * `bytes` is 0 and must be shown as unknown, never as 0 (constitution V). The only source of
   * "Size unknown" for the app and the command line.
   */
  sizeUnknown?: true;
  files?: number;
  /** Newest change inside, ISO date (for display). */
  newestChange?: string;
  /** The same, exact (fractional milliseconds), for comparisons at removal time. */
  newestChangeMs?: number;
  /** When the item itself was created (its birth time), ISO date, for display; absent when unknown. */
  created?: string;
  /** The same, exact; shown only, never compared at removal time. */
  createdMs?: number;
  /**
   * Some entries could not be read (or, without a path, the rule could not measure every part),
   * so the size is a lower bound.
   */
  partial: boolean;
  facts: string[];
  blockedBy: string[];
  /** What the user accepts by removing it: the rule's risk plus item-specific warnings. */
  warnings: string[];
  action: RuleAction;
  /** Commands the user can run in Terminal to clean it; only shown, never run and never read by removal. */
  cleanup?: readonly CleanupOption[];
  /** A step before those commands, or why there are none. */
  cleanupNote?: string;
  why: string;
  after: string;
  sources: readonly Source[];
  evidence: string;
  /** Why the rule exists when it has no source. */
  reasoning?: string;
  /** Findings of one rule that belong together (one project's node_modules folders), shown as one row. */
  group?: FindingGroup;
  /**
   * The path lies in a place macOS privacy protection guards (privacy-places.ts): in quarantine,
   * other programs could read it. Only for showing a warning; never read by removal.
   */
  privacyProtected?: true;
  /** The size is part of something else the scan shows: no total may add it. */
  countedElsewhere?: true;
}

export interface FindingGroup {
  /** The rule ID and the group's key, joined with "#" (finding IDs use ":"). */
  id: string;
  title: string;
  /** The folder the findings belong to, with ~. */
  displayPath: string;
}

export interface ScanProblem {
  ruleId: string;
  message: string;
}

export interface ScanReport {
  version: 1;
  startedAt: string;
  finishedAt: string;
  findings: Finding[];
  /** Rules that could not look (permission, tool missing). */
  notChecked: ScanProblem[];
  /** Rules that looked and found nothing, and custom findings left to a global rule ("Left to ..."). */
  nothingFound: ScanProblem[];
  /** Bugs or refusals: a rule proposed something the scanner would not allow. */
  errors: ScanProblem[];
}

/**
 * A finding's ID: `<rule ID>:<candidate key>`. Removal finds the candidate again by this ID, and
 * the quarantine journal, action log and exclusions store it, so the format must not change.
 */
export function findingId(ruleId: string, key: string): string {
  return `${ruleId}:${key}`;
}

function baseFinding(rule: Rule, candidate: Candidate, home: string): Omit<Finding, 'bytes' | 'partial'> {
  const { group } = candidate;
  return {
    id: findingId(rule.id, candidate.key),
    ruleId: rule.id,
    ruleVersion: rule.version,
    list: rule.list,
    ...(rule.origin === undefined ? {} : { origin: rule.origin }),
    title: candidate.title ?? rule.title,
    facts: candidate.facts,
    blockedBy: candidate.blockedBy,
    warnings: [...(rule.risk === undefined ? [] : [rule.risk]), ...(candidate.warnings ?? [])],
    action: rule.action,
    ...(candidate.cleanup === undefined ? {} : { cleanup: candidate.cleanup }),
    ...(candidate.cleanupNote === undefined ? {} : { cleanupNote: candidate.cleanupNote }),
    why: rule.why,
    after: rule.after,
    sources: rule.sources,
    evidence: rule.evidence,
    ...(rule.reasoning === undefined ? {} : { reasoning: rule.reasoning }),
    ...(candidate.countedElsewhere === undefined ? {} : { countedElsewhere: true as const }),
    ...(group === undefined
      ? {}
      : { group: { id: `${rule.id}#${group.key}`, title: group.title, displayPath: tildify(group.path, home) } }),
  };
}

/** What is wrong with a candidate's cleanup options (they must be the rule's declared ones), or null. */
function cleanupProblem(rule: Rule, candidate: Candidate): string | null {
  const ids = new Set<string>();
  for (const option of candidate.cleanup ?? []) {
    const declared = rule.cleanup?.find((o) => o.id === option.template);
    if (declared?.effect !== option.effect) {
      return `${option.id} is not one of the rule's cleanup options`;
    }
    if (ids.has(option.id)) {
      return `${option.id} is there twice`;
    }
    ids.add(option.id);
  }
  return null;
}

/** Hard-linked bytes shared with outside an item, above which its finding warns about them. */
const SHARED_WARNING_BYTES = 10_000_000;

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** What one candidate adds to the report; kept per candidate so the report keeps the rule's order. */
type Entry =
  | { to: 'findings'; value: Finding }
  | { to: 'errors' | 'notChecked'; value: ScanProblem };

/** The rule ID of a "not checked" line that names a skipped folder instead of a rule. */
export const SKIPPED_FOLDER_ID = 'skipped-folder';

/** Why a rule that met a skipped folder offers nothing. */
const BLOCKED_REASON = 'macOS did not answer for a folder it needs, so nothing is offered from it';

/**
 * Names every folder the scan gave up on, and drops findings that are, hold or lie in one (their size
 * was measured before macOS stopped answering). Called once everything was read.
 */
export function reportSkippedFolders(report: ScanReport, ctx: ScanContext): void {
  const session = readSession();
  if (session === null || session.skipped.length === 0) {
    return;
  }
  report.findings = report.findings.filter((finding) => {
    if (finding.path === undefined || session.overlap(finding.path) === null) {
      return true;
    }
    report.notChecked.push({ ruleId: finding.ruleId, message: blockedMessage(finding.path, ctx) });
    return false;
  });
  for (const { path, waitedMs } of session.skipped) {
    const seconds = Math.max(1, Math.round(waitedMs / 1000));
    report.notChecked.push({
      ruleId: SKIPPED_FOLDER_ID,
      message: `${tildify(path, ctx.home)}: macOS did not answer within ${plural(seconds, 'second', 'seconds')}`,
    });
  }
}

function blockedMessage(path: string, ctx: ScanContext): string {
  return `${tildify(path, ctx.home)} is not offered: macOS did not answer for it or for a folder inside or around it`;
}

type Measurer = (root: string, signal?: AbortSignal) => Promise<Measurement>;

async function measuredEntry(
  rule: Rule,
  candidate: Candidate,
  check: { real: string; device: number; inode: number },
  ctx: ScanContext,
  measureRoot: Measurer,
): Promise<Entry> {
  try {
    const size = await measureRoot(check.real, ctx.signal);
    const base = baseFinding(rule, candidate, ctx.home);
    if (candidate.sharedWarningGiven !== true && size.sharedBytes >= Math.max(SHARED_WARNING_BYTES, size.bytes / 10)) {
      base.warnings = [...base.warnings, `About ${formatBytes(size.sharedBytes)} of it is hard-linked from outside `
      + 'this folder (for example a package store); removing it frees only the rest'];
    }
    return {
      to: 'findings',
      value: {
        ...base,
        path: check.real,
        displayPath: tildify(check.real, ctx.home),
        device: check.device,
        inode: check.inode,
        bytes: size.bytes,
        files: size.files,
        ...(size.newestChangeMs > 0
          ? { newestChange: new Date(size.newestChangeMs).toISOString(), newestChangeMs: size.newestChangeMs }
          : {}),
        ...(size.createdMs > 0 ? { created: new Date(size.createdMs).toISOString(), createdMs: size.createdMs } : {}),
        partial: size.unreadable > 0,
        ...(privacyProtectedPlace(check.real, ctx.home) === null ? {} : { privacyProtected: true as const }),
      },
    };
  } catch (error: unknown) {
    if (ctx.signal?.aborted === true) {
      throw error;
    }
    if (error instanceof ScanTimeoutError) {
      return { to: 'notChecked', value: { ruleId: rule.id, message: blockedMessage(check.real, ctx) } };
    }
    return {
      to: 'notChecked',
      value: {
        ruleId: rule.id,
        message: `Could not measure ${tildify(check.real, ctx.home)}: ${scrubHome(errorText(error), ctx.home)}`,
      },
    };
  }
}

/** The size of a finding without a path, as its rule gives it: exact, a lower bound, or unknown. */
function pathlessSize(candidate: Candidate): Pick<Finding, 'bytes' | 'partial' | 'sizeUnknown'> {
  return candidate.bytes === undefined
    ? { bytes: 0, partial: false, sizeUnknown: true }
    : { bytes: candidate.bytes, partial: candidate.bytesPartial === true };
}

async function findingsForRule(
  rule: Rule,
  ctx: ScanContext,
  report: ScanReport,
  pool: MeasurePool | null,
  globalFolders: GlobalFolder[],
): Promise<void> {
  const session = readSession();
  const hitsBefore = session?.hits ?? 0;
  // Rules often read a failed look as "not there", which can make an item look unused, or a place
  // look empty. So a rule that met a folder macOS did not answer for offers nothing, and says so.
  const metSkipped = (): boolean => session !== null && session.hits > hitsBefore;
  const outcome = await rule.find(ctx);
  if (metSkipped()) {
    report.notChecked.push({ ruleId: rule.id, message: BLOCKED_REASON });
    return;
  }
  if (outcome.status === 'none') {
    report.nothingFound.push({ ruleId: rule.id, message: outcome.reason });
    return;
  }
  if (outcome.status === 'not-checked') {
    report.notChecked.push({ ruleId: rule.id, message: outcome.reason });
    return;
  }
  const roots = await resolveRoots(rule, ctx);
  if (metSkipped()) {
    report.notChecked.push({ ruleId: rule.id, message: BLOCKED_REASON });
    return;
  }
  const inProcess: Measurer = (root, signal) => measure(root, { beside: true, ...(signal ? { signal } : {}) });
  const entries: Promise<Entry>[] = [];
  for (const proposed of outcome.candidates) {
    ctx.signal?.throwIfAborted();
    let candidate = proposed;
    const problem = cleanupProblem(rule, proposed);
    if (problem !== null) {
      // The item stays; only its commands are left out.
      report.errors.push({ ruleId: rule.id, message: `Left out the cleanup commands of ${proposed.key}: ${problem}` });
      candidate = { ...proposed, cleanup: [] };
    }
    // A tool command's folder (uv, pnpm) has no path on the finding. Custom rules stay out of it
    // through the rule's `claims` (every command rule has them, also when it offers nothing), and
    // through this folder when it found something (custom-overlaps.ts).
    if (rule.origin === undefined && candidate.measuredPath !== undefined) {
      globalFolders.push({ ruleId: rule.id, path: candidate.measuredPath });
    }
    if (candidate.path === undefined) {
      entries.push(Promise.resolve(rule.action.kind === 'quarantine'
        ? { to: 'errors', value: { ruleId: rule.id, message: `Candidate ${candidate.key} has no path` } }
        : { to: 'findings', value: { ...baseFinding(rule, candidate, ctx.home), ...pathlessSize(candidate) } }));
      continue;
    }
    const check = await checkCandidatePath(candidate.path, roots, ctx, rule.list);
    if (!check.ok) {
      entries.push(Promise.resolve({
        to: 'errors',
        value: { ruleId: rule.id, message: `Refused ${tildify(candidate.path, ctx.home)}: it ${check.reason}` },
      }));
      continue;
    }
    const entry = measuredEntry(rule, candidate, check, ctx, pool === null ? inProcess : pool.measure);
    if (pool === null) {
      // In this process: one folder at a time, as the measuring itself already runs 32 calls at once.
      await entry;
    } else {
      // Awaited below; this only keeps a cancelled scan from leaving rejections nobody handles.
      entry.catch(() => undefined);
    }
    entries.push(entry);
  }
  for (const entry of await Promise.all(entries)) {
    if (entry.to === 'findings') {
      report.findings.push(entry.value);
    } else {
      report[entry.to].push(entry.value);
    }
  }
}

export interface ScanHooks {
  /** Called before each rule runs, and once more with `rule` null when all are done. */
  onProgress?: (progress: { done: number; total: number; rule: Rule | null }) => void;
  /**
   * Starts a measuring process (forkMeasureWorker in the CLI, Electron's utilityProcess in the
   * app). With it, the folders a rule found are measured in up to `measureWorkers` processes at
   * once, with the same results; without it, one at a time in this process.
   */
  spawnMeasureWorker?: SpawnMeasureWorker;
  measureWorkers?: number;
}

/** Runs the rules and returns what they found. Only reads: nothing on disk is changed. */
export async function scan(rules: readonly Rule[], ctx: ScanContext, hooks: ScanHooks = {}): Promise<ScanReport> {
  const report: ScanReport = {
    version: 1,
    startedAt: new Date().toISOString(),
    finishedAt: '',
    findings: [],
    notChecked: [],
    nothingFound: [],
    errors: [],
  };
  const ids = new Set<string>();
  for (const rule of rules) {
    if (ids.has(rule.id)) {
      throw new Error(`Duplicate rule ID: ${rule.id}`);
    }
    ids.add(rule.id);
  }
  const globalFolders: GlobalFolder[] = [];
  const pool = hooks.spawnMeasureWorker === undefined
    ? null
    : createMeasurePool(hooks.spawnMeasureWorker, hooks.measureWorkers);
  try {
    await runRules(rules, ctx, hooks, report, pool, globalFolders);
  } finally {
    pool?.close();
  }
  hooks.onProgress?.({ done: rules.length, total: rules.length, rule: null });
  const overlaps = await noticingSkipped(() => leaveOverlapsToGlobalRules(report, rules, ctx, globalFolders));
  if (overlaps.skipped) {
    // What the global rules speak for is not known completely: no custom item is offered.
    for (const ruleId of new Set(report.findings.filter((f) => f.origin === 'custom').map((f) => f.ruleId))) {
      report.notChecked.push({ ruleId, message: BLOCKED_REASON });
    }
    report.findings = report.findings.filter((f) => f.origin !== 'custom');
  }
  report.findings.sort((a, b) => b.bytes - a.bytes);
  report.finishedAt = new Date().toISOString();
  return report;
}

async function runRules(
  rules: readonly Rule[],
  ctx: ScanContext,
  hooks: ScanHooks,
  report: ScanReport,
  pool: MeasurePool | null,
  globalFolders: GlobalFolder[],
): Promise<void> {
  for (const [index, rule] of rules.entries()) {
    ctx.signal?.throwIfAborted();
    hooks.onProgress?.({ done: index, total: rules.length, rule });
    try {
      await findingsForRule(rule, ctx, report, pool, globalFolders);
    } catch (error: unknown) {
      if (ctx.signal?.aborted === true) {
        throw error;
      }
      const code = (error as NodeJS.ErrnoException | null)?.code;
      if (error instanceof ScanTimeoutError) {
        report.notChecked.push({ ruleId: rule.id, message: BLOCKED_REASON });
      } else if (code === 'EACCES' || code === 'EPERM') {
        // A folder the rule needed is protected: not a bug, and nothing is offered from it.
        report.notChecked.push({
          ruleId: rule.id,
          message: `No permission to read what it needs (Full Disk Access may help): ${scrubHome(errorText(error), ctx.home)}`,
        });
      } else {
        report.errors.push({ ruleId: rule.id, message: scrubHome(errorText(error), ctx.home) });
      }
    }
  }
}
