// Removal, restore and purge for the window, one request at a time. Requests are parsed in
// removalRequests.ts, answers built in removalViews.ts; core does the moving and deleting.
import {
  isRunId,
  listRuns,
  logRefused,
  purgeExpiredRuns,
  purgeItems,
  readActionLog,
  removeApp,
  removeFindings,
  restoreItems,
  restorePreview,
  scrubHome,
} from '@mac-cleaner/core';
import type { RestoreConfirmation, ScanContext, SystemProbe } from '@mac-cleaner/core';

import type {
  AppRemovalResultView,
  HistoryEntryView,
  QuarantineView,
  RemovalProgressView,
  RemovalResultView,
  RestorePreviewView,
} from '../shared/api.ts';
import { CONFIRM_WORD } from '../shared/confirm.ts';
import { itemNumbers, parseAppRemovalRequest, parseRemovalRequest, selectionList } from './removalRequests.ts';
import type { AppRemovalRequest, RemovalRequest } from './removalRequests.ts';
import { toAppResultView, toHistoryView, toResultView, toRunView } from './removalViews.ts';
import type { ScanService } from './scanService.ts';
import type { Trasher } from './trash.ts';
import type { SettingsStore } from './settings.ts';
import { newSystemProbe } from './systemProbe.ts';

type ProgressListener = (progress: RemovalProgressView) => void;

/** How long a restore question's answer stays valid (restore-protected-places FR-011). */
const PREVIEW_VALID_MS = 10 * 60 * 1000;

/**
 * Mac Cleaner's own bundle ID (appId in electron-builder.yml, checked by a test): it never
 * removes itself.
 */
export const OWN_BUNDLE_ID = 'local.maccleaner.app';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface RemovalServiceOptions {
  home: string;
  uid: number;
  env: Readonly<Record<string, string | undefined>>;
  ownPid: number;
  scanner: ScanService;
  settings: SettingsStore;
  /** Finder's Trash in the app; a stand-in in the smoke test. */
  trash: Trasher;
  /** Homebrew's Caskroom folders; none in the smoke test, so it can never run a real brew uninstall. */
  caskroomRoots?: readonly string[];
  /** A fake home (smoke and end-to-end tests): the probe asks nothing outside it. */
  isolated?: boolean;
  /** With `isolated`: tools inside the fake home may run (never in the packaged app; RunMode.homeTools). */
  homeTools?: boolean;
  /** Where apps are installed, as the scan used it (a fake folder in the tests). */
  appFolders?: readonly string[];
  /**
   * A smoke run on the real home (screenshots): every request that moves, deletes or restores is
   * refused here, before core is reached, so nothing is written, not even a log line.
   */
  readOnly?: boolean;
}

const READ_ONLY = 'Removal is off in a smoke run on the real home folder';

/** Core's guard refuses the same request with the same words (removal/guard.ts). */
const MIXED_REQUEST = 'Needs review items are removed in a run of their own';

/** The action log lines History shows, newest first. */
const HISTORY_LINES = 300;

/**
 * Everything the window may ask about removal. Every request is validated here again; the
 * window's own checks are not trusted. The window names findings by ID and quarantine items by
 * run and number; what goes back has `~` display paths only (removalViews.ts).
 */
export class RemovalService {
  private readonly options: RemovalServiceOptions;

  /** A new probe each time: nothing cached from the scan or an earlier removal is reused. */
  private probe(): SystemProbe {
    const { home, ownPid, isolated, homeTools } = this.options;
    return newSystemProbe(home, { isolated, homeTools }, ownPid);
  }

  /** The end of the queue of requests that move or delete: one at a time, in order. */
  private queue: Promise<unknown> = Promise.resolve();
  /** Requests in the queue, the running one included. */
  private pending = 0;
  /** The last restore question shown per run: the tokens a yes binds to (FR-011). */
  private readonly previews = new Map<string, { at: number; tokens: Map<number, string> }>();

  constructor(options: RemovalServiceOptions) {
    this.options = options;
  }

  /**
   * Runs `work` after every earlier remove, restore and purge has finished. Two requests at once
   * (a double click, a purge while restoring) would otherwise work on the same entries.
   */
  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    this.pending += 1;
    const result = this.queue.then(work, work).finally(() => {
      this.pending -= 1;
    });
    this.queue = result.catch(() => undefined);
    return result;
  }

  /** True while a remove, restore or purge waits or runs: quitting now would stop it halfway. */
  get busy(): boolean {
    return this.pending > 0;
  }

  /** Resolves once the queue is empty, requests added meanwhile included. */
  async whenIdle(): Promise<void> {
    while (this.pending > 0) {
      await this.queue;
    }
  }

  private scrub(text: string): string {
    return scrubHome(text, this.options.home);
  }

  /**
   * Logs a request refused here (an `abort` line), so History says why nothing happened, then
   * answers with `view`. Only the fixed reason or the error's text is written, never the request.
   */
  private async refused<T>(view: T, reason: string, fields: { runId?: string } = {}): Promise<T> {
    await logRefused(this.options.home, reason, fields);
    return view;
  }

  /** A new context and probe for every removal: nothing cached from the scan is reused. */
  private freshContext(): ScanContext {
    return {
      home: this.options.home,
      env: this.options.env,
      uid: this.options.uid,
      system: this.probe(),
      now: new Date(),
      // The same threshold as the scan, or the rule's re-check would find other projects.
      staleProjectDays: this.options.settings.value.staleProjectDays,
      staleWorktreeDays: this.options.settings.value.staleWorktreeDays,
      // No systemRoot: System items are report only (specs/20261204-163144-system-list/). If they
      // ever become removable, pass ScanService's systemRoot here, or the re-check reads the real /.
      ...(this.options.appFolders === undefined ? {} : { appFolders: this.options.appFolders }),
    };
  }

  remove(input: unknown, onProgress?: ProgressListener): Promise<RemovalResultView> {
    if (this.options.readOnly === true) {
      return Promise.resolve({ runId: null, aborted: READ_ONLY, items: [] });
    }
    // A malformed request is refused at once: it neither waits behind a running removal nor
    // counts as busy.
    const request = parseRemovalRequest(input);
    if (request === null) {
      return this.refusedRemoval('The request was not valid');
    }
    return this.exclusive(() => this.removeGuarded(request, onProgress));
  }

  private async removeGuarded(request: RemovalRequest, onProgress?: ProgressListener): Promise<RemovalResultView> {
    try {
      return await this.removeChecked(request, onProgress);
    } catch (error: unknown) {
      return this.refusedRemoval(`Stopped: ${scrubHome(errorText(error), this.options.home)}. Check Quarantine and History.`);
    }
  }

  private refusedRemoval(aborted: string): Promise<RemovalResultView> {
    return this.refused({ runId: null, aborted, items: [] }, aborted);
  }

  private async removeChecked(request: RemovalRequest, onProgress?: ProgressListener): Promise<RemovalResultView> {
    const { findingIds: ids, mode: requestedMode, runCommands } = request;
    const report = this.options.scanner.latestReport;
    if (report === null) {
      return this.refusedRemoval('Scan first');
    }
    // A tool deletes for good, so its command runs only when it is the one item of the request.
    if (runCommands.length > 0 && (runCommands.length !== 1 || ids.length !== 1 || ids[0] !== runCommands[0])) {
      return this.refusedRemoval('A tool command runs only on its own');
    }
    // Deleting for good (by the guard or by a tool) needs the window's "cannot be undone" tick in
    // the request itself, never a stored setting.
    if ((requestedMode === 'permanent' || runCommands.length > 0) && !request.irreversible) {
      return this.refusedRemoval('Deleting for good needs the "cannot be undone" confirmation');
    }
    // Needs review items go in a run of their own (FR-006), so every request is one run with one
    // run ID, which Undo restores whole. The window never mixes them; core's guard refuses it too.
    const byId = new Map(report.findings.map((f) => [f.id, f]));
    const reviewCount = ids.filter((id) => byId.get(id)?.list === 'review').length;
    if (reviewCount > 0 && reviewCount < ids.length) {
      return this.refusedRemoval(MIXED_REQUEST);
    }
    const ctx = this.freshContext();
    const env = {
      ctx,
      // The rules run again in a scan process, which a folder macOS does not answer for cannot hold up for good.
      findAgain: (ruleIds: readonly string[]) => this.options.scanner.runner.findAgain(ruleIds, ctx),
      rules: this.options.scanner.rules,
      report,
      retentionDays: this.options.settings.value.retentionDays,
      trash: this.options.trash,
      ...(onProgress === undefined ? {} : { onProgress }),
    };
    // The button the user pressed decides the mode. The guard refuses "delete for good" for Needs
    // review items (quarantine or the Trash only) and runs no tool command for them.
    const result = reviewCount > 0
      ? await removeFindings(env, {
          findingIds: ids,
          mode: requestedMode,
          confirmation: { typed: request.typed, acknowledged: request.acknowledged },
        })
      : await removeFindings(env, { findingIds: ids, mode: requestedMode, runCommands });
    return toResultView(this.options.home, result);
  }

  /**
   * Removes a whole app. The window names the app and its ticked data folders; everything else is
   * checked here and in core. A malformed request is refused at once, like `remove`.
   */
  removeApp(input: unknown): Promise<AppRemovalResultView> {
    if (this.options.readOnly === true) {
      return Promise.resolve({ aborted: READ_ONLY, needsFinder: false, app: 'kept', runId: null, parts: [] });
    }
    const request = parseAppRemovalRequest(input);
    if (request === null) {
      return this.refusedAppRemoval('The request was not valid');
    }
    return this.exclusive(() => this.removeAppChecked(request));
  }

  private refusedAppRemoval(aborted: string): Promise<AppRemovalResultView> {
    return this.refused({ aborted, needsFinder: false, app: 'kept', runId: null, parts: [] }, aborted);
  }

  private async removeAppChecked(request: AppRemovalRequest): Promise<AppRemovalResultView> {
    try {
      const ctx = this.freshContext();
      const { caskroomRoots, scanner } = this.options;
      const result = await removeApp({
        ctx,
        lookAgain: (appPath) => scanner.runner.appAgain(appPath, ctx, caskroomRoots),
        apps: this.options.scanner.apps,
        trash: this.options.trash,
        retentionDays: this.options.settings.value.retentionDays,
        protectedBundleIds: [OWN_BUNDLE_ID],
        ...(this.options.caskroomRoots === undefined ? {} : { caskroomRoots: this.options.caskroomRoots }),
      }, request);
      return toAppResultView(this.options.home, result);
    } catch (error: unknown) {
      return this.refusedAppRemoval(`Stopped: ${this.scrub(errorText(error))}. Check Quarantine and History.`);
    }
  }

  async quarantine(): Promise<QuarantineView> {
    const { manifests, unrecorded } = await listRuns(this.options.home);
    const runs = manifests.map((m) => toRunView(this.options.home, m)).reverse();
    return { runs, unrecorded, heldBytes: runs.reduce((sum, r) => sum + r.heldBytes, 0) };
  }

  /**
   * The chosen items that would go back into a place macOS protects, decided by core from the run
   * itself (restore-protected-places FR-010). Read only; nothing in the request decides it.
   */
  async restorePreview(runId: unknown, items: unknown): Promise<RestorePreviewView> {
    const which = itemNumbers(items);
    const none = { asking: [], others: [] };
    if (this.options.readOnly === true || typeof runId !== 'string' || !isRunId(runId) || which === null) {
      return none;
    }
    // A failure to read reaches the window as an error, which says the app could not finish.
    const preview = await restorePreview(this.options.home, runId, which === undefined ? {} : { items: which });
    // Main keeps what the question shows, so a yes binds to it; the window gets no token.
    this.previews.set(runId, { at: Date.now(), tokens: new Map(preview.asking.map((a) => [a.n, a.token])) });
    return { asking: preview.asking.map(({ n, title, path }) => ({ n, title, path })), others: preview.others };
  }

  /**
   * The user's yes as core takes it: each confirmed number with the token of the record this
   * window was last shown for that run, if it was shown in the last ten minutes. A number the
   * question never showed carries no yes. Used once.
   */
  private confirmationsFor(runId: string, numbers: readonly number[] | undefined): RestoreConfirmation[] {
    const shown = this.previews.get(runId);
    this.previews.delete(runId);
    if (numbers === undefined || shown === undefined || Date.now() - shown.at > PREVIEW_VALID_MS) {
      return [];
    }
    return numbers.flatMap((n) => {
      const token = shown.tokens.get(n);
      return token === undefined ? [] : [{ n, token }];
    });
  }

  async restore(runId: unknown, items: unknown, confirmed?: unknown): Promise<{ restored: number; skipped: string[] }> {
    if (this.options.readOnly === true) {
      return { restored: 0, skipped: [READ_ONLY] };
    }
    const which = itemNumbers(items);
    // The user's yes for protected places, by item number, checked like the item numbers (FR-013).
    const yes = itemNumbers(confirmed);
    if (typeof runId !== 'string' || !isRunId(runId) || which === null || yes === null) {
      return this.refused({ restored: 0, skipped: ['The request was not valid'] }, 'The request was not valid');
    }
    return this.exclusive(() => this.restoreChecked(runId, which, yes));
  }

  private async restoreChecked(
    runId: string,
    which: number[] | undefined,
    confirmed: number[] | undefined,
  ): Promise<{ restored: number; skipped: string[] }> {
    try {
      // No items: the whole run, which takes only what the removal moved (Undo, Restore its data).
      const result = await restoreItems(this.options.home, runId, {
        ...(which === undefined ? {} : { items: which }),
        confirmed: this.confirmationsFor(runId, confirmed),
      });
      return { restored: result.restored.length, skipped: result.skipped.map((s) => this.scrub(s.reason)) };
    } catch (error: unknown) {
      const reason = scrubHome(errorText(error), this.options.home);
      return this.refused({ restored: 0, skipped: [reason] }, `Restore stopped: ${reason}`, { runId });
    }
  }

  async purge(
    selection: unknown,
    typed: unknown,
    onProgress?: ProgressListener,
  ): Promise<{ purged: number; skipped: string[] }> {
    if (this.options.readOnly === true) {
      return { purged: 0, skipped: [READ_ONLY] };
    }
    const runs = selectionList(selection);
    if (runs === null) {
      return this.refused({ purged: 0, skipped: ['The request was not valid'] }, 'The request was not valid');
    }
    if (typed !== CONFIRM_WORD) {
      const reason = `Needs the typed confirmation "${CONFIRM_WORD}"`;
      return this.refused({ purged: 0, skipped: [reason] }, reason);
    }
    return this.exclusive(() => this.purgeChecked(runs, onProgress));
  }

  private async purgeChecked(
    runs: readonly { runId: string; items: number[] }[],
    onProgress?: ProgressListener,
  ): Promise<{ purged: number; skipped: string[] }> {
    const total = runs.reduce((sum, r) => sum + r.items.length, 0);
    let offset = 0;
    let purged = 0;
    const skipped: string[] = [];
    for (const run of runs) {
      // The user typed "delete" for exactly these items, so Review items may go too, and partly
      // deleted items are tried again.
      try {
        const base = offset;
        const report = (p: { done: number; title: string }): void => {
          onProgress?.({ phase: 'deleting', done: base + p.done, total, title: p.title });
        };
        const result = await purgeItems(this.options.home, run.runId, {
          allowReview: true,
          reason: 'chosen',
          retryIncomplete: true,
          items: run.items,
          onProgress: report,
        });
        purged += result.purged.length;
        skipped.push(...result.skipped.map((s) => this.scrub(s.reason)));
      } catch (error: unknown) {
        const reason = this.scrub(errorText(error));
        skipped.push(reason);
        await logRefused(this.options.home, `Purge stopped: ${reason}`, { runId: run.runId });
      }
      offset += run.items.length;
    }
    return { purged, skipped };
  }

  /** Safe items whose retention ended; Review items wait for the user. Runs at app start. */
  purgeExpired(): Promise<number> {
    if (this.options.readOnly === true) {
      return Promise.resolve(0);
    }
    return this.exclusive(async () => {
      const runs = await purgeExpiredRuns(this.options.home, new Date());
      return runs.reduce((count, run) => count + run.result.purged.length, 0);
    });
  }

  /** The newest action log entries, newest first, with `~` for the home folder. */
  async history(): Promise<HistoryEntryView[]> {
    const entries = await readActionLog(this.options.home, { last: HISTORY_LINES });
    return entries.map((entry) => toHistoryView(this.options.home, entry));
  }
}
