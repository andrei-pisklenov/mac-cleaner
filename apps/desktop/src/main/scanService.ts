import { applyExclusions, localScanRunner, RULES, RULES_VERSION, scrubHome, SKIPPED_FOLDER_ID, tildify } from '@mac-cleaner/core';
import type { AppEntry, Exclusion, Finding, JobContext, Rule, ScanProblem, ScanReport, ScanRunner } from '@mac-cleaner/core';

import type {
  AppView,
  CleanupOptionView,
  ExclusionTargetView,
  FindingView,
  FullDiskAccess,
  HiddenView,
  ListName,
  ProblemView,
  ScanProgress,
  ScanReportView,
  ScanResult,
} from '../shared/api.ts';
import { groupNoun } from './nouns.ts';

export interface ScanServiceOptions {
  home: string;
  env: Readonly<Record<string, string | undefined>>;
  uid: number;
  ownPid: number;
  rules?: readonly Rule[];
  /** Where apps are installed; defaults to /Applications and ~/Applications. */
  appFolders?: readonly string[];
  /**
   * Where Homebrew's casks are looked up for the Apps list; defaults to this Mac's Caskroom
   * folders. App removal must get the same folders, so the dialog's "Homebrew uninstalls it" and
   * what removal does agree.
   */
  caskroomRoots?: readonly string[];
  /** The folder that stands for `/` in System rules; defaults to `/`. A fixture in the smoke test. */
  systemRoot?: string;
  checkFullDiskAccess: () => Promise<FullDiskAccess>;
  /** Scans in a process of its own (scanProcess.ts in the app); without it, in this process. */
  runner?: ScanRunner;
  /** "Inactive projects after N days" from Settings, read at the start of each scan. */
  staleProjectDays?: () => number;
  /** The same for projects in a linked git worktree. */
  staleWorktreeDays?: () => number;
  /** "Never suggest this" from Settings, read every time the report is used. */
  exclusions?: () => readonly Exclusion[];
  /** A fake home (smoke and end-to-end tests): the probe asks nothing outside it. */
  isolated?: boolean;
  /** With `isolated`: tools inside the fake home may run (never in the packaged app; RunMode.homeTools). */
  homeTools?: boolean;
}

/** How many items and bytes the exclusions hide, per list. */
function hiddenByList(hidden: readonly Finding[]): HiddenView[] {
  const totals = new Map<ListName, HiddenView>();
  for (const finding of hidden) {
    const entry = totals.get(finding.list) ?? { list: finding.list, items: 0, bytes: 0 };
    entry.items += 1;
    entry.bytes += finding.countedElsewhere === true ? 0 : finding.bytes;
    totals.set(finding.list, entry);
  }
  return [...totals.values()];
}

/** Every URL a rule lists as a source: the only links the window may ask to open. */
export function sourceUrlAllowlist(rules: readonly Rule[]): ReadonlySet<string> {
  return new Set(rules.flatMap((rule) => rule.sources.map((source) => source.url)));
}

export function toFindingView(finding: Finding): FindingView {
  return {
    id: finding.id,
    ruleId: finding.ruleId,
    ruleVersion: finding.ruleVersion,
    list: finding.list,
    title: finding.title,
    displayPath: finding.displayPath ?? null,
    bytes: finding.bytes,
    files: finding.files ?? null,
    newestChange: finding.newestChange ?? null,
    created: finding.created ?? null,
    partial: finding.partial,
    sizeUnknown: finding.sizeUnknown === true,
    facts: finding.facts,
    blockedBy: finding.blockedBy,
    warnings: finding.warnings,
    command: finding.action.kind === 'report' ? finding.action.command ?? null : null,
    toolCommand: finding.action.kind === 'command' ? [...finding.action.tool, ...finding.action.args].join(' ') : null,
    removal: finding.action.kind === 'quarantine' ? 'quarantine' : finding.action.kind === 'command' ? 'permanent' : 'report',
    why: finding.why,
    after: finding.after,
    sources: finding.sources.map((source) => ({ kind: source.kind, title: source.title, url: source.url })),
    evidence: finding.evidence,
    custom: finding.origin === 'custom',
    reasoning: finding.reasoning ?? null,
    group: finding.group === undefined
      ? null
      : {
          id: finding.group.id,
          title: finding.group.title,
          displayPath: finding.group.displayPath,
          noun: groupNoun(finding.group.id),
        },
    privacyProtected: finding.privacyProtected === true,
    countedElsewhere: finding.countedElsewhere === true,
    cleanup: (finding.cleanup ?? []).map((option): CleanupOptionView => {
      const { id, group, title, command } = option;
      const base = { id, group, title, command, replace: option.replace ?? null };
      return option.effect === 'lists'
        ? { ...base, effect: 'lists', shows: option.shows }
        : {
            ...base,
            effect: 'deletes',
            deletes: option.deletes,
            stays: option.stays,
            asksFirst: option.asksFirst,
            getBack: option.getBack,
            warning: option.warning ?? null,
            ...(option.frees === undefined ? {} : { frees: option.frees }),
          };
    }),
    cleanupNote: finding.cleanupNote ?? null,
  };
}

/**
 * The window gets display paths only. Show in Finder names a part by its ID ("<app id>#<index>");
 * Remove app names the ticked data folders by their display path (see AppRemovalRequestView).
 */
function toAppView(entry: AppEntry): AppView {
  return {
    id: entry.id,
    name: entry.name,
    bundleId: entry.bundleId,
    version: entry.version,
    displayPath: entry.displayPath,
    origin: entry.origin,
    homebrewCask: entry.homebrewCask,
    lastUsed: entry.lastUsed,
    useCount: entry.useCount,
    running: entry.running,
    hasExtensions: entry.hasExtensions,
    partOfMacOS: entry.partOfMacOS,
    appBytes: entry.appBytes,
    dataBytes: entry.dataBytes,
    possibleBytes: entry.possibleBytes,
    totalBytes: entry.totalBytes,
    dataNewestChange: entry.dataNewestChange,
    parts: entry.parts.map((part, index) => ({
      id: `${entry.id}#${String(index)}`,
      displayPath: part.displayPath,
      label: part.label,
      match: part.match,
      strong: part.strong,
      bytes: part.bytes,
      newestChange: part.newestChange,
      created: part.created,
      // The note names other apps with ~ already (inventory.ts).
      sharedWith: part.sharedWith ?? null,
      privacyProtected: part.privacyProtected === true,
      holds: part.holds ?? null,
    })),
  };
}

/** Problem messages often quote an error that names a path: the window gets it with "~". */
function toProblemViews(problems: readonly ScanProblem[], rules: readonly Rule[], home: string): ProblemView[] {
  return problems.map((problem) => ({
    ruleId: problem.ruleId,
    ruleTitle: problem.ruleId === SKIPPED_FOLDER_ID
      ? 'Skipped folder'
      : rules.find((rule) => rule.id === problem.ruleId)?.title ?? problem.ruleId,
    message: scrubHome(problem.message, home),
  }));
}

/**
 * Owns scanning in the main process: one scan at a time, cancellable, and the latest report
 * kept here so the window can refer to findings by ID only.
 */
export class ScanService {
  private readonly options: ScanServiceOptions;

  private readonly rulesList: readonly Rule[];
  /** Also runs the re-check before a removal and the Large folders walks. */
  readonly runner: ScanRunner;
  private running: AbortController | null = null;
  /** The latest scan as the rules found it, before the exclusions. Never leaves this class. */
  private raw: ScanReport | null = null;
  private latestApps: AppEntry[] = [];
  private latestMeta: { durationMs: number; fullDiskAccess: FullDiskAccess } | null = null;

  constructor(options: ScanServiceOptions) {
    this.options = options;
    this.rulesList = options.rules ?? RULES;
    this.runner = options.runner ?? localScanRunner({
      rules: this.rulesList,
      ownPid: options.ownPid,
      isolated: options.isolated === true,
      homeTools: options.homeTools === true,
    });
  }

  /**
   * The latest scan's report without what the user excluded, with absolute paths (main process
   * only), or null. The exclusions are applied on every read, so an item excluded after the scan
   * can no longer be revealed or removed.
   */
  get latestReport(): ScanReport | null {
    return this.raw === null ? null : applyExclusions(this.raw, this.exclusions()).report;
  }

  /** True while a scan runs. */
  get busy(): boolean {
    return this.running !== null;
  }

  private exclusions(): readonly Exclusion[] {
    return this.options.exclusions?.() ?? [];
  }

  /** The latest scan for the window, with the current exclusions applied; null before the first scan. */
  reportView(): ScanReportView | null {
    if (this.raw === null || this.latestMeta === null) {
      return null;
    }
    const { report, hidden } = applyExclusions(this.raw, this.exclusions());
    return {
      startedAt: report.startedAt,
      finishedAt: report.finishedAt,
      durationMs: this.latestMeta.durationMs,
      rulesVersion: RULES_VERSION,
      ruleCount: this.rulesList.length,
      customRuleCount: this.rulesList.filter((rule) => rule.origin === 'custom').length,
      findings: report.findings.map(toFindingView),
      hidden: hiddenByList(hidden),
      notChecked: toProblemViews(report.notChecked, this.rulesList, this.options.home),
      nothingFound: toProblemViews(report.nothingFound, this.rulesList, this.options.home),
      errors: toProblemViews(report.errors, this.rulesList, this.options.home),
      fullDiskAccess: this.latestMeta.fullDiskAccess,
      apps: this.latestApps.map(toAppView),
    };
  }

  /**
   * What an exclusion of this target records, taken from the latest scan or the rules, never
   * from the window; null when the target is unknown. `now` is the time it is added.
   */
  describeExclusion(target: ExclusionTargetView, now: Date): Exclusion | null {
    const addedAt = now.toISOString();
    if (target.kind === 'rule') {
      const rule = this.rulesList.find((r) => r.id === target.id);
      return rule === undefined
        ? null
        : { kind: 'rule', id: rule.id, title: rule.title, displayPath: null, ruleId: rule.id, ruleTitle: rule.title, addedAt };
    }
    const findings = this.raw?.findings ?? [];
    const finding = target.kind === 'finding'
      ? findings.find((f) => f.id === target.id)
      : findings.find((f) => f.group?.id === target.id);
    if (finding === undefined) {
      return null;
    }
    const ruleTitle = this.rulesList.find((r) => r.id === finding.ruleId)?.title ?? finding.ruleId;
    const { group } = finding;
    return target.kind === 'group' && group !== undefined
      ? { kind: 'group', id: group.id, title: group.title, displayPath: group.displayPath, ruleId: finding.ruleId, ruleTitle, addedAt }
      : {
          kind: 'finding',
          id: finding.id,
          title: finding.title,
          displayPath: finding.displayPath ?? null,
          ruleId: finding.ruleId,
          ruleTitle,
          addedAt,
        };
  }

  /** The latest app inventory, with absolute paths (main process only). */
  get apps(): readonly AppEntry[] {
    return this.latestApps;
  }

  get rules(): readonly Rule[] {
    return this.rulesList;
  }

  get allowedSourceUrls(): ReadonlySet<string> {
    return sourceUrlAllowlist(this.rulesList);
  }

  async run(onProgress: (progress: ScanProgress) => void): Promise<ScanResult> {
    if (this.running !== null) {
      return { status: 'busy' };
    }
    const controller = new AbortController();
    this.running = controller;
    const context: JobContext = {
      home: this.options.home,
      env: this.options.env,
      uid: this.options.uid,
      now: new Date(),
      ...(this.options.staleProjectDays ? { staleProjectDays: this.options.staleProjectDays() } : {}),
      ...(this.options.staleWorktreeDays ? { staleWorktreeDays: this.options.staleWorktreeDays() } : {}),
      ...(this.options.systemRoot === undefined ? {} : { systemRoot: this.options.systemRoot }),
      // The JetBrains rules and the Apps list look for IDEs here too (a fake folder in the tests).
      ...(this.options.appFolders === undefined ? {} : { appFolders: this.options.appFolders }),
    };
    const started = Date.now();
    let latest: ScanProgress = { phase: 'rules', done: 0, total: this.rulesList.length, current: null, waitingFor: null };
    const tell = (change: Partial<ScanProgress>): void => {
      latest = { ...latest, ...change };
      onProgress(latest);
    };
    try {
      const [{ report, apps }, fullDiskAccess] = await Promise.all([
        this.runner.scan(
          this.rulesList.map((rule) => rule.id),
          context,
          this.options.caskroomRoots === undefined ? {} : { caskroomRoots: this.options.caskroomRoots },
          {
            signal: controller.signal,
            onProgress: (progress) => {
              if (progress.phase === 'rules') {
                const { done, total, ruleId } = progress;
                const current = this.rulesList.find((rule) => rule.id === ruleId)?.title ?? null;
                tell({ phase: 'rules', done, total, current });
              } else if (progress.phase === 'apps') {
                tell({ phase: 'apps', done: progress.done, total: progress.total, current: progress.app });
              }
            },
            onWaiting: (folder) => {
              tell({ waitingFor: folder === null ? null : tildify(folder, this.options.home) });
            },
          },
        ),
        this.options.checkFullDiskAccess(),
      ]);
      this.raw = report;
      this.latestApps = apps ?? [];
      this.latestMeta = { durationMs: Date.now() - started, fullDiskAccess };
      const view = this.reportView();
      return view === null ? { status: 'failed', message: 'The scan left no report' } : { status: 'done', report: view };
    } catch (error: unknown) {
      if (controller.signal.aborted) {
        return { status: 'cancelled' };
      }
      // Error messages often name a path: the window gets it with "~" for the home folder.
      const message = error instanceof Error ? error.message : String(error);
      return { status: 'failed', message: scrubHome(message, this.options.home) };
    } finally {
      this.running = null;
    }
  }

  cancel(): void {
    this.running?.abort();
  }

  /**
   * A command of a finding in the latest scan, or null: its cleanup option with this ID, or without
   * one a report-only finding's single command.
   */
  commandOf(findingId: string, optionId: string | null): string | null {
    const finding = this.latestReport?.findings.find((f) => f.id === findingId);
    if (optionId !== null) {
      return finding?.cleanup?.find((option) => option.id === optionId)?.command ?? null;
    }
    return finding?.action.kind === 'report' ? finding.action.command ?? null : null;
  }

  /** Absolute path of a finding or an app part ("<app id>#<index>") in the latest scan, or null. */
  pathOf(id: string): string | null {
    const finding = this.latestReport?.findings.find((f) => f.id === id);
    if (finding !== undefined) {
      return finding.path ?? null;
    }
    // Only the part IDs toAppView hands out: "<app id>#" and a plain index.
    const part = /^(.*)#(\d+)$/.exec(id);
    if (part === null) {
      return null;
    }
    const app = this.latestApps.find((a) => a.id === part[1]);
    return app?.parts[Number(part[2])]?.path ?? null;
  }
}
