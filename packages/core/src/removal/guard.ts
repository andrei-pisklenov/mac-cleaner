// The removal guard: the only entry point that moves findings out of their place.
// Every re-check of the guarded removal spec (FR-007 to FR-011 in
// specs/20261127-160314-guarded-removal/spec.md) happens at the moment of removal: here for path
// findings, in commands.ts for tool commands, and in quarantine.ts right before each rename.
import { lstat } from 'node:fs/promises';

import { checkCandidatePath, resolveRoots } from '../candidate-path.ts';
import { measure } from '../measure/measure.ts';
import { isInUse } from '../paths.ts';
import type { Rule, ScanContext } from '../rules/types.ts';
import type { Finding, ScanReport } from '../scanner.ts';
import { recheckCommand, runCommand } from './commands.ts';
import { findElsewhere, findOncePerRule } from './find-again.ts';
import type { AskAgain, FindAgain } from './find-again.ts';
import type { AcceptedCommand } from './commands.ts';
import { DEFAULT_RETENTION_DAYS, realIo } from './journal.ts';
import type { JournalIo, RemovalMode } from './journal.ts';
import { groupFields, logEvent } from './log.ts';
import { CHANGED, errorText, quarantineEntries, skip, stillInPlace } from './quarantine.ts';
import type { ItemOutcome, RemovalProgress, RemovalResult } from './quarantine.ts';
import { readyForTrash, TRASH_OTHER, trashedAsChecked } from './trash-check.ts';

/**
 * The word a Needs review removal and an app removal must be confirmed with. The desktop window
 * and main process share their own copy (no core import in the window); a desktop test checks
 * that the two match.
 */
export const CONFIRM_WORD = 'delete';

/** Where an item goes: quarantine (restorable here), the Trash (Finder's Put Back), or deleted for good. */
export type RequestMode = RemovalMode | 'trash';

export interface RemovalRequest {
  findingIds: readonly string[];
  mode: RequestMode;
  /**
   * Findings whose rule runs the owning tool's command (Docker build cache). The tool deletes
   * for good, so each one runs only when it is named here as well, whatever the mode says.
   */
  runCommands?: readonly string[];
  /** Needs review items: the word the user typed, and the finding IDs whose warnings they ticked. */
  confirmation?: { typed: string; acknowledged: readonly string[] };
}

export interface RemovalEnvironment {
  /**
   * A fresh context with a fresh system probe: nothing cached from the scan may be reused. One
   * documented exception gives the same answer: the project rules reuse the last walk of the
   * projects folder by folder where device, inode and ctime are unchanged (`lastWalk` in
   * rules/shared/projects/walk.ts; specs/20261127-160314-guarded-removal/research.md, "Re-running the rule reuses
   * the project walk").
   */
  ctx: ScanContext;
  rules: readonly Rule[];
  /** The latest scan; findings are looked up here by ID. */
  report: ScanReport;
  retentionDays?: number;
  io?: JournalIo;
  /**
   * Moves one path to the Trash (Electron's shell.trashItem in the app). Without it, Trash mode is
   * refused: the core package does not know how to talk to Finder.
   */
  trash?: (path: string) => Promise<void>;
  /**
   * Runs the rules again in a scan process, with a context as fresh as `ctx` (the app and the command
   * line). Without it, they run here.
   */
  findAgain?: AskAgain;
  /** Called before each item of each phase; titles only, never paths. */
  onProgress?: (progress: RemovalProgress) => void;
}

interface Accepted {
  finding: Finding;
  rule: Rule;
  real: string;
  device: number;
  inode: number;
  bytes: number;
  kind: 'folder' | 'file';
}

/**
 * Checks that need nothing from the disk: is this request allowed for this finding at all?
 * The list and the action come from the rule itself, never from the report, which may come from
 * a file (a CLI plan) and must not be able to turn a Review item into a Safe one.
 */
function requestCheck(finding: Finding, rule: Rule, request: RemovalRequest): string | null {
  if (rule.list !== finding.list || rule.action.kind !== finding.action.kind) {
    return 'Its rule changed since the scan; scan again';
  }
  if (rule.action.kind === 'command') {
    if (rule.list !== 'safe' || finding.path !== undefined) {
      return 'Only Safe tool commands run';
    }
    if (!(request.runCommands ?? []).includes(finding.id)) {
      return 'The tool deletes it for good, so it runs only when you choose it on its own';
    }
    return null;
  }
  if (rule.action.kind === 'report') {
    return 'It is shown only; you remove it yourself';
  }
  if (rule.list === 'system') {
    return 'System items are shown only; you remove them yourself';
  }
  if (finding.path === undefined) {
    // The scanner never reports a quarantine finding without a path; only an edited report could.
    return 'It is shown only; you remove it yourself';
  }
  if (request.mode === 'permanent' && rule.list !== 'safe') {
    return 'Only items from the Safe list can be deleted for good';
  }
  if (rule.list === 'review') {
    if (request.confirmation?.typed !== CONFIRM_WORD) {
      return `Needs the typed confirmation "${CONFIRM_WORD}"`;
    }
    // Review items always need their warnings acknowledged, whatever the report says about them.
    if (!request.confirmation.acknowledged.includes(finding.id)) {
      return 'Its warnings were not acknowledged';
    }
  }
  return null;
}

/**
 * Rules about the request as a whole (FR-006, FR-022). The app's main process checks them before
 * it calls the guard; they are repeated here so that no caller can skip them.
 */
function requestProblem(request: RemovalRequest, env: RemovalEnvironment): string | null {
  const ids = [...new Set(request.findingIds)];
  const commands = request.runCommands ?? [];
  if (commands.length > 0 && (commands.length !== 1 || ids.length !== 1 || ids[0] !== commands[0])) {
    return 'A tool command runs only on its own';
  }
  // As in requestCheck, the list and the action come from the rule, never from the report.
  const rules = ids.flatMap((id) => {
    const finding = env.report.findings.find((f) => f.id === id);
    const rule = env.rules.find((r) => r.id === finding?.ruleId);
    return rule === undefined ? [] : [rule];
  });
  const moves = rules.filter((r) => r.action.kind === 'quarantine');
  const review = moves.filter((r) => r.list === 'review').length;
  if (review > 0 && review < moves.length) {
    return 'Needs review items are removed in a run of their own';
  }
  return null;
}

/** Runs the rule again and the scanner's path checks again; compares with what was scanned. */
async function recheck(
  finding: Finding,
  rule: Rule,
  ctx: ScanContext,
  findAgain: FindAgain,
): Promise<Accepted | string> {
  const { outcome, candidate, roots: foundRoots } = await findAgain(finding, rule);
  if (outcome.status === 'not-checked') {
    // The rule cannot look now (no permission, a tool missing): scanning again would not help.
    return `${outcome.reason}; nothing to remove now`;
  }
  if (candidate?.path === undefined) {
    return 'The rule no longer finds it; scan again';
  }
  const waits = candidate.blockedBy[0];
  if (waits !== undefined) {
    return waits;
  }
  const roots = foundRoots ?? await resolveRoots(rule, ctx);
  const check = await checkCandidatePath(candidate.path, roots, ctx, rule.list);
  if (!check.ok) {
    return `Refused: it ${check.reason}`;
  }
  if (check.real !== finding.path || check.device !== finding.device || check.inode !== finding.inode) {
    return CHANGED;
  }
  const size = await measure(check.real, ctx.signal ? { signal: ctx.signal } : {});
  if (size.unreadable > 0 || size.otherDisks > 0) {
    return 'Parts of it cannot be read, so it cannot be checked completely';
  }
  const changed = size.bytes !== finding.bytes
    || size.files !== finding.files
    || size.newestChangeMs > (finding.newestChangeMs ?? 0);
  if (changed) {
    return CHANGED;
  }
  const stats = await lstat(check.real);
  return {
    finding,
    rule,
    real: check.real,
    device: check.device,
    inode: check.inode,
    bytes: finding.bytes,
    kind: stats.isDirectory() ? 'folder' : 'file',
  };
}

/**
 * Moves the requested findings to quarantine (and, for "permanent", purges them right after), or
 * to the Trash, and runs the tool commands named in `runCommands`. In this order:
 *
 * 1. Each request is checked (requestCheck), then its rule runs again with the scanner's path
 *    checks (recheck; recheckCommand for tool commands). These are the slow checks.
 * 2. For the path items that passed: one snapshot of the files programs have open; an item with
 *    anything open inside it is skipped, and without the snapshot nothing moves (removePaths).
 * 3. The quarantine journal is written before anything moves (quarantineEntries). The Trash keeps
 *    no journal: a log line is written instead, and without it nothing moves (moveToTrash).
 * 4. Each item is moved. To quarantine: one rename on the same disk, its device and inode checked
 *    right before and after. To the Trash: Finder's move, checked right before, and afterwards
 *    that it left its place.
 * 5. For "permanent", what was just moved is purged.
 * 6. The chosen tool command runs. A tool command always runs on its own (FR-022, requestProblem),
 *    so a request holds either one tool command or path items, never both.
 *
 * A failed check skips that finding and says why; every skip, and a stop as a whole, is logged.
 */
export async function removeFindings(env: RemovalEnvironment, request: RemovalRequest): Promise<RemovalResult> {
  const result = await removeChecked(env, request);
  // History explains every refusal: one line per skipped item, and one for a stop as a whole.
  const io = env.io ?? realIo;
  const home = env.ctx.home;
  for (const item of result.items.filter((i) => i.status === 'skipped')) {
    await logEvent(home, io, 'skip', { findingId: item.findingId, reason: item.reason ?? 'skipped' }).catch(() => undefined);
  }
  if (result.aborted !== undefined) {
    await logEvent(home, io, 'abort', { reason: result.aborted }).catch(() => undefined);
  }
  return result;
}

async function removeChecked(env: RemovalEnvironment, request: RemovalRequest): Promise<RemovalResult> {
  if (request.mode === 'trash' && env.trash === undefined) {
    return { runId: null, aborted: 'Moving to the Trash works only in the app', items: [] };
  }
  const refused = requestProblem(request, env);
  if (refused !== null) {
    return { runId: null, aborted: refused, items: [] };
  }
  const io = env.io ?? realIo;
  const items: ItemOutcome[] = [];
  const accepted: Accepted[] = [];
  const commands: AcceptedCommand[] = [];

  // Step 1: the request itself, then the slow re-checks (rule, path, walk).
  const ids = [...new Set(request.findingIds)];
  const ruleIds = new Set(ids.map((id) => env.report.findings.find((f) => f.id === id)?.ruleId));
  const findAgain = env.findAgain === undefined
    ? findOncePerRule(env.ctx)
    : findElsewhere(env.findAgain, env.rules.map((r) => r.id).filter((id) => ruleIds.has(id)));
  for (const [index, id] of ids.entries()) {
    const finding = env.report.findings.find((f) => f.id === id);
    env.onProgress?.({ phase: 'checking', done: index, total: ids.length, title: finding?.title ?? id });
    if (finding === undefined) {
      items.push({ findingId: id, title: id, status: 'skipped', reason: 'Not in the latest scan', bytes: 0 });
      continue;
    }
    const rule = env.rules.find((r) => r.id === finding.ruleId);
    // Also true for a rule that is gone: `undefined` never equals the finding's version.
    if (rule?.version !== finding.ruleVersion) {
      items.push(skip(finding, 'Its rule changed since the scan; scan again'));
      continue;
    }
    const refused = requestCheck(finding, rule, request);
    if (refused !== null) {
      items.push(skip(finding, refused));
      continue;
    }
    try {
      if (rule.action.kind === 'command') {
        const result = await recheckCommand(finding, rule, env.ctx, findAgain);
        if (typeof result === 'string') {
          items.push(skip(finding, result));
        } else {
          commands.push(result);
        }
        continue;
      }
      const result = await recheck(finding, rule, env.ctx, findAgain);
      if (typeof result === 'string') {
        items.push(skip(finding, result));
      } else {
        accepted.push(result);
      }
    } catch (error: unknown) {
      items.push(skip(finding, `Could not check it again: ${error instanceof Error ? error.message : String(error)}`));
    }
  }

  const paths = await removePaths(env, request, accepted, io);
  if (paths.aborted !== undefined) {
    return { runId: null, aborted: paths.aborted, items: [...items, ...paths.items] };
  }
  const commandItems: ItemOutcome[] = [];
  for (const [index, command] of commands.entries()) {
    env.onProgress?.({ phase: 'running', done: index, total: commands.length, title: command.finding.title });
    try {
      commandItems.push(await runCommand(command, env.ctx, io));
    } catch (error: unknown) {
      commandItems.push({
        findingId: command.finding.id,
        title: command.finding.title,
        status: 'failed',
        reason: error instanceof Error ? error.message : String(error),
        bytes: 0,
      });
    }
  }
  return { runId: paths.runId, items: [...items, ...paths.items, ...commandItems] };
}

/** Steps 2 to 5 of removeFindings for the path findings: open files, then quarantine, the Trash or deletion. */
async function removePaths(
  env: RemovalEnvironment,
  request: RemovalRequest,
  accepted: readonly Accepted[],
  io: JournalIo,
): Promise<RemovalResult> {
  const { ctx } = env;
  const items: ItemOutcome[] = [];
  if (accepted.length === 0) {
    return { runId: null, items };
  }

  // Step 2: one snapshot of open files, after the slow checks. Without it, nothing moves.
  const openFiles = await ctx.system.openFiles();
  if (openFiles === null) {
    return {
      runId: null,
      aborted: 'Could not list the files programs have open, so nothing was removed',
      items: accepted.map((a) => skip(a.finding, 'Not checked for open files')),
    };
  }
  const ready: Accepted[] = [];
  for (const item of accepted) {
    if (isInUse(item.real, openFiles)) {
      items.push(skip(item.finding, 'A program has files open inside it; quit it first'));
    } else {
      ready.push(item);
    }
  }
  if (ready.length === 0) {
    return { runId: null, items };
  }
  if (request.mode === 'trash') {
    const trashed = await moveToTrash(env, ready, io);
    return { ...trashed, items: [...items, ...trashed.items] };
  }

  // Steps 3 to 5: the journaled quarantine run, then "delete for good" if asked.
  const result = await quarantineEntries(ctx, ready.map((a) => ({
    id: a.finding.id,
    title: a.finding.title,
    ruleId: a.rule.id,
    ruleVersion: a.rule.version,
    list: a.rule.list,
    real: a.real,
    device: a.device,
    inode: a.inode,
    bytes: a.bytes,
    kind: a.kind,
    ...(a.finding.group === undefined ? {} : { group: a.finding.group }),
  })), {
    mode: request.mode === 'permanent' ? 'permanent' : 'quarantine',
    retentionDays: env.retentionDays ?? DEFAULT_RETENTION_DAYS,
    io,
    ...(env.onProgress === undefined ? {} : { onProgress: env.onProgress }),
  });
  return { ...result, items: [...items, ...result.items] };
}

/**
 * The Trash: same re-checks, then Finder's own move. No quarantine journal; the Trash keeps the
 * items until it is emptied, and Finder's Put Back restores them. An item that never left its
 * place is skipped; one that may be gone after Finder reported an error is failed.
 */
async function moveToTrash(env: RemovalEnvironment, ready: readonly Accepted[], io: JournalIo): Promise<RemovalResult> {
  const home = env.ctx.home;
  const trash = env.trash;
  const items: ItemOutcome[] = [];
  if (trash === undefined) {
    return { runId: null, items: ready.map((a) => skip(a.finding, 'Moving to the Trash works only in the app')) };
  }
  // The Trash keeps no journal, so the log line comes first: without it, nothing moves.
  try {
    await logEvent(home, io, 'request', { count: ready.length, reason: 'trash' });
  } catch (error: unknown) {
    return {
      runId: null,
      aborted: `Could not write the action log, so nothing was moved to the Trash (${errorText(error)})`,
      items: ready.map((a) => skip(a.finding, 'Nothing was removed')),
    };
  }
  for (const [index, item] of ready.entries()) {
    env.onProgress?.({ phase: 'moving', done: index, total: ready.length, title: item.finding.title });
    const outcome = await trashOne(home, item, trash);
    if (outcome !== null) {
      items.push({ ...skip(item.finding, outcome.reason), status: outcome.status });
      if (outcome.status === 'failed') {
        await logEvent(home, io, 'error', { findingId: item.finding.id, path: item.real, reason: outcome.reason }).catch(() => undefined);
      }
      continue;
    }
    items.push({ findingId: item.finding.id, title: item.finding.title, status: 'trashed', bytes: item.bytes });
    await logEvent(home, io, 'trash', {
      findingId: item.finding.id,
      ruleId: item.rule.id,
      path: item.real,
      bytes: item.bytes,
      ...groupFields(item.finding.group),
    }).catch(() => undefined);
  }
  return { runId: null, items };
}

/** Moves one item to the Trash; null when it went, otherwise why it was skipped or failed. */
async function trashOne(
  home: string,
  item: Accepted,
  trash: (path: string) => Promise<void>,
): Promise<{ status: 'skipped' | 'failed'; reason: string } | null> {
  // Right before Finder's move, with nothing in between: still the checked object, in plain
  // folders. Nothing has moved yet, so any problem skips it.
  const problem = readyForTrash(item.real, item);
  if (problem !== null) {
    return { status: 'skipped', reason: problem };
  }
  try {
    await trash(item.real);
  } catch (error: unknown) {
    return { status: await stillInPlace(item.real, item) ? 'skipped' : 'failed', reason: errorText(error) };
  }
  // Finder looked the path up itself: a swapped folder may have sent something else (FR-009).
  if (!await trashedAsChecked(home, item.real, item)) {
    return { status: 'failed', reason: TRASH_OTHER };
  }
  return null;
}
