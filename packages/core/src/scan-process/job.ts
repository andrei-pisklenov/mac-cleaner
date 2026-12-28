// What a scan process is asked to do (scan-process/), and doing it. The same code runs in this
// process for tests and wherever no process can be started (localScanRunner).
import { freshApp, scanApps } from '../apps/inventory.ts';
import type { AppEntry, FreshApp } from '../apps/inventory.ts';
import { resolveRoots } from '../candidate-path.ts';
import type { SpawnMeasureWorker } from '../measure/protocol.ts';
import { measureTree } from '../measure/tree.ts';
import type { FolderNode, TreeProgress } from '../measure/tree.ts';
import { readSession } from '../reads.ts';
import { realPath } from '../realpath.ts';
import type { Rule, RuleOutcome, ScanContext } from '../rules/types.ts';
import { reportSkippedFolders, scan } from '../scanner.ts';
import type { ScanReport } from '../scanner.ts';
import type { SystemProbe } from '../system/probe.ts';

/** A scan context without its probe and signal: plain data, which can go to another process. */
export type JobContext = Omit<ScanContext, 'system' | 'signal'>;

export type ScanJob =
  /** Runs the rules and, with `apps`, lists the installed apps after them. */
  | { kind: 'scan'; ruleIds: readonly string[]; context: JobContext; apps: { caskroomRoots?: readonly string[] } | null }
  /** Runs these rules once more, right before a removal. */
  | { kind: 'find-again'; ruleIds: readonly string[]; context: JobContext }
  /** Looks at one app again, right before it is removed. */
  | { kind: 'app-again'; appPath: string; context: JobContext; caskroomRoots?: readonly string[] }
  /** Measures a folder of the home folder, level by level (Large folders). */
  | { kind: 'tree'; root: string; home: string; depth?: number };

export interface ScanOutcome {
  report: ScanReport;
  /** Null when the job did not ask for them. */
  apps: AppEntry[] | null;
}

/** A rule's fresh answer and its checked roots, or why it could not be asked. */
export type AgainOutcome =
  | { outcome: RuleOutcome; roots: string[] }
  | { error: string };

export interface TreeOutcome {
  tree: FolderNode;
  /** Folders macOS did not answer for: real paths. */
  skipped: string[];
}

export type JobResult =
  | ({ kind: 'scan' } & ScanOutcome)
  | { kind: 'find-again'; rules: Record<string, AgainOutcome> }
  | { kind: 'app-again'; app: FreshApp }
  | ({ kind: 'tree' } & TreeOutcome);

export type JobProgress =
  | { phase: 'rules'; done: number; total: number; ruleId: string | null }
  | { phase: 'apps'; done: number; total: number; app: string }
  | ({ phase: 'tree' } & TreeProgress);

export interface JobTools {
  rules: readonly Rule[];
  system: (home: string) => SystemProbe;
  spawnMeasureWorker?: SpawnMeasureWorker;
  onProgress?: (progress: JobProgress) => void;
  signal?: AbortSignal;
}

/** What a rule could not be asked for because macOS did not answer; shown as why an item was skipped. */
const AGAIN_BLOCKED = 'macOS did not answer for a folder this rule needs';

function rulesOf(ids: readonly string[], rules: readonly Rule[]): Rule[] {
  return ids.map((id) => {
    const rule = rules.find((r) => r.id === id);
    if (rule === undefined) {
      throw new Error(`Unknown rule: ${id}`);
    }
    return rule;
  });
}

async function askAgain(rule: Rule, ctx: ScanContext): Promise<AgainOutcome> {
  const session = readSession();
  const before = session?.hits ?? 0;
  try {
    const outcome = await rule.find(ctx);
    const roots = await resolveRoots(rule, ctx);
    return session !== null && session.hits > before
      ? { outcome: { status: 'not-checked', reason: AGAIN_BLOCKED }, roots: [] }
      : { outcome, roots };
  } catch (error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

export async function runScanJob(job: ScanJob, tools: JobTools): Promise<JobResult> {
  const { signal, onProgress } = tools;
  if (job.kind === 'tree') {
    // The folder must still be what was measured: same real path, not replaced by a link.
    if (await realPath(job.root) !== job.root) {
      throw new FolderMovedError();
    }
    const tree = await measureTree(job.root, {
      home: job.home,
      ...(job.depth === undefined ? {} : { depth: job.depth }),
      ...(signal === undefined ? {} : { signal }),
      onProgress: (progress) => onProgress?.({ phase: 'tree', ...progress }),
    });
    return { kind: 'tree', tree, skipped: (readSession()?.skipped ?? []).map((s) => s.path) };
  }
  const ctx: ScanContext = {
    ...job.context,
    system: tools.system(job.context.home),
    ...(signal === undefined ? {} : { signal }),
  };
  if (job.kind === 'app-again') {
    const app = await freshApp(ctx, job.appPath, job.caskroomRoots);
    // Whether another app shares its folders, or what it keeps, may be incomplete then.
    if ((readSession()?.hits ?? 0) > 0) {
      throw new Error('macOS did not answer for a folder this app uses, so nothing was removed');
    }
    return { kind: 'app-again', app };
  }
  const rules = rulesOf(job.ruleIds, tools.rules);
  if (job.kind === 'find-again') {
    const answers: Record<string, AgainOutcome> = {};
    for (const rule of rules) {
      signal?.throwIfAborted();
      answers[rule.id] = await askAgain(rule, ctx);
    }
    return { kind: 'find-again', rules: answers };
  }
  const report = await scan(rules, ctx, {
    onProgress: ({ done, total, rule }) => onProgress?.({ phase: 'rules', done, total, ruleId: rule?.id ?? null }),
    ...(tools.spawnMeasureWorker === undefined ? {} : { spawnMeasureWorker: tools.spawnMeasureWorker }),
  });
  const apps = job.apps === null
    ? null
    : await scanApps(ctx, {
        ...job.apps,
        onProgress: (done, total, app) => onProgress?.({ phase: 'apps', done, total, app }),
      });
  reportSkippedFolders(report, ctx);
  // An app in a skipped folder was not measured: it is not listed as if it were empty.
  const session = readSession();
  return { kind: 'scan', report, apps: apps?.filter((app) => session?.overlap(app.path) == null) ?? null };
}

/** The folder a Large folders walk was asked for is not where it was. */
export class FolderMovedError extends Error {
  constructor() {
    super('This folder moved or changed. Measure again from Home.');
    this.name = 'FolderMovedError';
  }
}
