// Removing a whole app: the app bundle goes to the Trash (or Homebrew uninstalls it), and the
// app's own data folders go to quarantine as Needs review items. Every part is checked again here,
// against a fresh look at the app, before anything moves. See specs/20261127-160314-guarded-removal/.
import { access, constants, lstat } from 'node:fs/promises';
import path from 'node:path';

import { defaultAppFolders } from '../apps/folders.ts';
import { freshApp } from '../apps/inventory.ts';
import type { AppEntry, AppPart, FreshApp } from '../apps/inventory.ts';
import { checkCandidatePath } from '../candidate-path.ts';
import { measure } from '../measure/measure.ts';
import { isInUse } from '../paths.ts';
import { realPathOrNull } from '../realpath.ts';
import type { ScanContext } from '../rules/types.ts';
import type { ToolResult } from '../system/probe.ts';
import { CONFIRM_WORD } from './guard.ts';
import { APP_REMOVAL_RULE_ID, DEFAULT_RETENTION_DAYS, realIo } from './journal.ts';
import type { JournalIo } from './journal.ts';
import { logEvent } from './log.ts';
import { CHANGED, errorText, quarantineEntries } from './quarantine.ts';
import type { ItemOutcome, QuarantineEntry } from './quarantine.ts';
import { readyForTrash, TRASH_OTHER, trashedAsChecked } from './trash-check.ts';

export interface AppRemovalRequest {
  appId: string;
  /** The data parts the user kept ticked, by their ~ path from the scan. */
  parts: readonly string[];
  /** The word the user typed; must be "delete". */
  typed: string;
  /** The user ticked that they understand the warnings. */
  acknowledged: boolean;
}

export interface AppRemovalEnvironment {
  /** A fresh context with a fresh system probe. */
  ctx: ScanContext;
  /** The latest app inventory; the app is looked up here by ID. */
  apps: readonly AppEntry[];
  /** Finder's Trash (the app's injected trasher). */
  trash: (target: string) => Promise<void>;
  retentionDays?: number;
  io?: JournalIo;
  /** Bundle IDs that are never removed, such as Mac Cleaner itself. */
  protectedBundleIds?: readonly string[];
  /**
   * Homebrew's Caskroom folders (CASKROOMS by default); tests and the smoke test pass their own.
   * The inventory that listed the app must have used the same ones, or the app reads as changed.
   */
  caskroomRoots?: readonly string[];
  /**
   * Takes the fresh look at the app in a scan process (the app does), so a folder macOS does not
   * answer for cannot hold up the removal for good. Without it, the look is taken here.
   */
  lookAgain?: (appPath: string) => Promise<FreshApp>;
}

export interface AppRemovalResult {
  /** Set when nothing was removed, with the reason. */
  aborted?: string;
  /** macOS needs an admin password for the app itself: drag it to the Trash in Finder. */
  needsFinder?: boolean;
  app: 'trashed' | 'uninstalled' | 'kept';
  runId: string | null;
  parts: ItemOutcome[];
}

/** Where brew is looked for (Apple silicon, then Intel); never through PATH. */
const BREW = ['/opt/homebrew/bin/brew', '/usr/local/bin/brew'];
/** A cask's own uninstall steps (a pkg uninstaller, launch agents) can take a while. */
const BREW_TIMEOUT_MS = 10 * 60_000;

/** The ID a data part of an app has in the journal and the action log: `<app ID>:<~ path>`. */
function partId(appId: string, displayPath: string): string {
  return `${appId}:${displayPath}`;
}

/**
 * What stands at the app's place after its move: nothing (`gone`, the only answer that lets the
 * data follow), the bundle checked right before the move (`same`), another object, or a place
 * `lstat` could not read for another reason than ENOENT.
 */
async function appPlace(appPath: string, checked: { device: number; inode: number }): Promise<'gone' | 'same' | 'other' | { error: string }> {
  try {
    const now = await lstat(appPath);
    return !now.isSymbolicLink() && now.dev === checked.device && now.ino === checked.inode ? 'same' : 'other';
  } catch (error: unknown) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'gone' : { error: errorText(error) };
  }
}

function kept(aborted: string, extra: Partial<AppRemovalResult> = {}): AppRemovalResult {
  return { aborted, app: 'kept', runId: null, parts: [], ...extra };
}

/**
 * The bundle must be a plain .app folder in one of the scan's app folders (or one level below):
 * the folders the inventory listed it from, /Applications and ~/Applications by default.
 */
async function bundleProblem(appPath: string, ctx: ScanContext): Promise<string | null> {
  const folders = ctx.appFolders ?? defaultAppFolders(ctx.home);
  const parent = path.dirname(appPath);
  const allowed = folders.some((f) => parent === f || path.dirname(parent) === f);
  if (!path.isAbsolute(appPath) || !appPath.endsWith('.app') || !allowed) {
    return 'Only apps in Applications can be removed';
  }
  const stats = await lstat(appPath).catch(() => null);
  if (stats === null) {
    return 'The app is gone already; scan again';
  }
  if (stats.isSymbolicLink() || !stats.isDirectory() || await realPathOrNull(appPath) !== appPath) {
    return 'The app is a link or not a plain app folder';
  }
  return null;
}

/** Other installed copies of the app share its data folders, so the data must stay. */
async function otherCopies(ctx: ScanContext, app: AppEntry, apps: readonly AppEntry[]): Promise<string | null> {
  if (app.bundleId === null) {
    return null;
  }
  // Compared without case, as the volume compares the folder names made from them.
  const id = app.bundleId.toLowerCase();
  if (apps.some((a) => a.id !== app.id && a.bundleId?.toLowerCase() === id)) {
    return 'Another copy of this app uses these folders; they stay';
  }
  const found = await ctx.system.appsWithBundleId(app.bundleId);
  if (found === null) {
    return 'Could not check for other copies of the app (Spotlight), so its folders stay';
  }
  const trash = path.join(ctx.home, '.Trash');
  const others = found.filter((p) => p !== app.path && !p.startsWith(`${trash}/`));
  return others.length > 0 ? 'Another copy of this app uses these folders; they stay' : null;
}

/** Can this user move the bundle without an admin password? */
async function movableByUser(appPath: string, uid: number): Promise<boolean> {
  const stats = await lstat(appPath).catch(() => null);
  if (stats?.uid !== uid) {
    return false;
  }
  return access(path.dirname(appPath), constants.W_OK).then(() => true, () => false);
}

interface CheckedPart {
  part: AppPart;
  entry: QuarantineEntry;
}

/** The same checks a finding gets: path, owner, deny-list, size and change time against the scan. */
async function checkPart(
  ctx: ScanContext,
  app: AppEntry,
  scanned: AppPart,
  fresh: AppPart | undefined,
): Promise<CheckedPart | string> {
  if (fresh === undefined || !fresh.strong || fresh.match === 'app') {
    return 'The app no longer keeps it there; scan again';
  }
  const check = await checkCandidatePath(fresh.path, [ctx.home], ctx, 'review');
  if (!check.ok) {
    return `Refused: it ${check.reason}`;
  }
  const size = await measure(check.real, ctx.signal ? { signal: ctx.signal } : {});
  if (size.unreadable > 0 || size.otherDisks > 0) {
    return 'Parts of it cannot be read, so it cannot be checked completely';
  }
  const scannedNewest = scanned.newestChange === null ? 0 : Date.parse(scanned.newestChange);
  // The inventory keeps change times as ISO dates (whole milliseconds); compare at that precision.
  if (size.bytes !== scanned.bytes || Math.floor(size.newestChangeMs) > scannedNewest) {
    return CHANGED;
  }
  const stats = await lstat(check.real);
  return {
    part: fresh,
    entry: {
      id: partId(app.id, scanned.displayPath),
      title: `${app.name}: ${scanned.label}`,
      ruleId: APP_REMOVAL_RULE_ID,
      ruleVersion: 1,
      // Needs review: never purged automatically, only when the user confirms it.
      list: 'review',
      real: check.real,
      device: check.device,
      inode: check.inode,
      bytes: size.bytes,
      kind: stats.isDirectory() ? 'folder' : 'file',
    },
  };
}

/**
 * Removes an app: checks everything again, then moves the bundle to the Trash (or runs
 * `brew uninstall --cask`), and only after that moves the chosen data folders to quarantine.
 * If the app itself cannot go, nothing else moves.
 *
 * History explains every refusal, as for findings: one `skip` line per data folder that stayed,
 * and an `abort` line when the request stopped before its `request` line or its data did not move.
 * Logging only: these lines are written after the work and never change what moves.
 */
export async function removeApp(env: AppRemovalEnvironment, request: AppRemovalRequest): Promise<AppRemovalResult> {
  const io = env.io ?? realIo;
  const home = env.ctx.home;
  const steps = { requested: false };
  const result = await removeAppChecked(env, request, steps);
  // The app's ID only when the scan knows it: the window's request is not written to the log.
  const scanned = env.apps.find((a) => a.id === request.appId);
  const app = scanned === undefined ? {} : { findingId: scanned.id, path: scanned.path };
  // A data folder the scan does not list keeps its ID out of the log too.
  const known = new Set(scanned?.parts.map((p) => partId(scanned.id, p.displayPath)) ?? []);
  for (const part of result.parts.filter((p) => p.status === 'skipped')) {
    const id = known.has(part.findingId) ? { findingId: part.findingId } : {};
    await logEvent(home, io, 'skip', { ...id, reason: part.reason ?? 'skipped' }).catch(() => undefined);
  }
  // After the request line, an app that stayed already has its `error` line.
  if (result.aborted !== undefined && !(steps.requested && result.app === 'kept')) {
    await logEvent(home, io, 'abort', { ...app, reason: result.aborted }).catch(() => undefined);
  }
  return result;
}

async function removeAppChecked(
  env: AppRemovalEnvironment,
  request: AppRemovalRequest,
  steps: { requested: boolean },
): Promise<AppRemovalResult> {
  const { ctx } = env;
  const io = env.io ?? realIo;
  if (request.typed !== CONFIRM_WORD || !request.acknowledged) {
    return kept(`Needs the typed confirmation "${CONFIRM_WORD}" and the ticked warning`);
  }
  const scanned = env.apps.find((a) => a.id === request.appId);
  if (scanned === undefined) {
    return kept('Not in the latest scan');
  }
  if (scanned.partOfMacOS || scanned.origin === 'macos') {
    return kept('Apps that are part of macOS are never removed');
  }
  if (scanned.bundleId !== null && (env.protectedBundleIds ?? []).includes(scanned.bundleId)) {
    return kept('Mac Cleaner does not remove itself');
  }
  const problem = await bundleProblem(scanned.path, ctx);
  if (problem !== null) {
    return kept(problem);
  }

  // A fresh look at the app: same bundle, same version, same Homebrew cask, not running.
  const look = await (env.lookAgain ?? ((appPath) => freshApp(ctx, appPath, env.caskroomRoots)))(scanned.path);
  const unknownRunning = `Could not check whether ${scanned.name} is running, so nothing was removed`;
  if (!look.runningKnown) {
    return kept(unknownRunning);
  }
  const fresh = look.entry;
  // Origin and cask decide the route the dialog promised (brew uninstall for a Homebrew app, else
  // the Trash), so a cask that appeared or went away counts as a change too.
  if (fresh.bundleId !== scanned.bundleId || fresh.version !== scanned.version
    || fresh.origin !== scanned.origin || fresh.homebrewCask !== scanned.homebrewCask) {
    return kept(CHANGED);
  }
  if (fresh.running === null) {
    // An app without a valid bundle ID: running apps are known only by it (FR-011).
    return kept(unknownRunning);
  }
  if (fresh.running) {
    return kept(`${scanned.name} is running; quit it first`);
  }
  // The same test as the remove dialog's: an App Store app that a cask links to still goes to the Trash.
  const brewCask = fresh.origin === 'homebrew' ? fresh.homebrewCask : null;
  if (brewCask !== null) {
    // `brew uninstall --cask` removes every app the cask installed, and the dialog names only this one.
    // Every bundle the cask links to, also one another cask links to as well. Only bundles still
    // there count: a link left over in an old version folder names nothing.
    const others: string[] = [];
    for (const bundle of look.caskBundles) {
      if (bundle !== scanned.path && await lstat(bundle).then(() => true, () => false)) {
        others.push(path.basename(bundle, '.app'));
      }
    }
    if (others.length > 0) {
      const names = others.join(', ');
      return kept(`Homebrew would also remove ${names} with the cask ${brewCask}, so nothing was removed. `
        + `To remove them all, run "brew uninstall --cask ${brewCask}" in Terminal.`);
    }
  }
  if (brewCask === null && !await movableByUser(scanned.path, ctx.uid)) {
    return kept('macOS needs your password to move this app; drag it to the Trash in Finder', { needsFinder: true });
  }

  // The chosen data parts: only folders matched by bundle ID or a known place, each checked again.
  const outcomes: ItemOutcome[] = [];
  const checked: CheckedPart[] = [];
  const shared = request.parts.length === 0 ? null : await otherCopies(ctx, scanned, env.apps);
  for (const wanted of [...new Set(request.parts)]) {
    const part = scanned.parts.find((p) => p.displayPath === wanted && p.match !== 'app');
    // Skipped parts read like the moved ones; a folder the scan does not list keeps its ~ path.
    const skipped = (reason: string): ItemOutcome => ({
      findingId: partId(scanned.id, wanted),
      title: `${scanned.name}: ${part?.label ?? wanted}`,
      status: 'skipped',
      reason,
      bytes: part?.bytes ?? 0,
    });
    if (shared !== null) {
      outcomes.push(skipped(shared));
      continue;
    }
    if (!part?.strong) {
      outcomes.push(skipped(part?.sharedWith ?? 'Only folders that clearly belong to the app are removed'));
      continue;
    }
    const result = await checkPart(ctx, scanned, part, fresh.parts.find((p) => p.displayPath === wanted));
    if (typeof result === 'string') {
      outcomes.push(skipped(result));
    } else {
      checked.push(result);
    }
  }

  // One snapshot of open files. Without it, nothing moves.
  const openFiles = await ctx.system.openFiles();
  if (openFiles === null) {
    return kept('Could not list the files programs have open, so nothing was removed');
  }
  if (isInUse(scanned.path, openFiles)) {
    return kept('A program has files open inside the app; quit it first');
  }
  // The bundle as it stands right before it goes: after the move, only this object counts as the app.
  const bundle = await lstat(scanned.path).catch(() => null);
  if (bundle === null || bundle.isSymbolicLink() || !bundle.isDirectory()) {
    return kept(CHANGED);
  }
  const identity = { device: bundle.dev, inode: bundle.ino };
  const ready: QuarantineEntry[] = [];
  for (const c of checked) {
    if (isInUse(c.entry.real, openFiles)) {
      outcomes.push({ findingId: c.entry.id, title: c.entry.title, status: 'skipped', reason: 'A program has files open inside it; quit it first', bytes: c.entry.bytes });
    } else {
      ready.push(c.entry);
    }
  }

  // The app itself first. If it does not go, nothing else moves.
  // The app goes to the Trash or through Homebrew, neither with a journal: log first, or stop.
  try {
    await logEvent(ctx.home, io, 'request', { findingId: scanned.id, path: scanned.path, count: ready.length, reason: 'remove app' });
    steps.requested = true;
  } catch {
    return kept('Could not write the action log, so nothing was removed');
  }
  // After the request line, every way the app can stay is logged too, so History never shows a
  // confirmed request without its outcome.
  const failed = async (reason: string, extra: Partial<AppRemovalResult> = {}): Promise<AppRemovalResult> => {
    await logEvent(ctx.home, io, 'error', { findingId: scanned.id, path: scanned.path, reason }).catch(() => undefined);
    return kept(reason, extra);
  };
  let app: AppRemovalResult['app'];
  if (brewCask !== null) {
    let result: ToolResult | null;
    try {
      result = await ctx.system.runTool(BREW, ['uninstall', '--cask', brewCask], BREW_TIMEOUT_MS);
    } catch (error: unknown) {
      // runTool answers every outcome (not found, exit code, timeout), so this is unexpected.
      return await failed(`Homebrew could not be started (${error instanceof Error ? error.message : String(error)}), so nothing was removed. `
        + `Try "brew uninstall --cask ${brewCask}" in Terminal.`);
    }
    if (result === null) {
      return await failed(`Homebrew was not found where Mac Cleaner looks for it (${BREW.join(', ')}), so nothing was removed. `
        + `Try "brew uninstall --cask ${brewCask}" in Terminal.`);
    }
    if (result.exitCode !== 0) {
      return await failed(`Homebrew could not finish uninstalling ${brewCask} (it may have removed part of it); the app's data was not touched. `
        + `Try "brew uninstall --cask ${brewCask}" in Terminal.`);
    }
    app = 'uninstalled';
  } else {
    // Right before Finder's move, with nothing in between (checked-moves FR-009).
    const problem = readyForTrash(scanned.path, identity);
    if (problem !== null) {
      return await failed(`The app was not moved to the Trash (${problem}); nothing else was removed`);
    }
    try {
      await env.trash(scanned.path);
    } catch (error: unknown) {
      // Finder can report an error (a timeout on a large bundle) and still finish the move. Only
      // nothing at all at its place means the app left; the check below says why it stayed.
      if (await appPlace(scanned.path, identity) === 'same') {
        const reason = errorText(error);
        await logEvent(ctx.home, io, 'error', { findingId: scanned.id, path: scanned.path, reason }).catch(() => undefined);
        return kept(`The app could not be moved to the Trash (${reason}); nothing else was removed`, { needsFinder: true });
      }
    }
    app = 'trashed';
  }
  // The data follows only when nothing stands at the app's place any more: another bundle there
  // (an updater replaced it) or a place that cannot be read keeps the data where it is.
  const place = await appPlace(scanned.path, identity);
  if (place === 'same') {
    return failed('The app is still in its place; nothing else was removed', { needsFinder: brewCask === null });
  }
  if (place === 'other') {
    return failed('Something else now stands at the app\'s place; its data was not touched', { needsFinder: brewCask === null });
  }
  if (place !== 'gone') {
    return failed(`Could not check the app's place (${place.error}); its data was not touched`, { needsFinder: brewCask === null });
  }
  if (app === 'trashed' && !await trashedAsChecked(ctx.home, scanned.path, identity)) {
    // Finder looked the path up itself: a swapped folder may have sent something else (FR-009).
    return failed(`${TRASH_OTHER}; the app's data was not touched`, { needsFinder: true });
  }
  await logEvent(ctx.home, io, app === 'trashed' ? 'trash' : 'command', {
    findingId: scanned.id,
    path: scanned.path,
    bytes: scanned.appBytes,
    ...(brewCask === null ? {} : { reason: `brew uninstall --cask ${brewCask}` }),
  }).catch(() => undefined);

  if (ready.length === 0) {
    return { app, runId: null, parts: outcomes };
  }
  const moved = await quarantineEntries(ctx, ready, { mode: 'quarantine', retentionDays: env.retentionDays ?? DEFAULT_RETENTION_DAYS, io });
  return {
    app,
    runId: moved.runId,
    parts: [...outcomes, ...moved.items],
    ...(moved.aborted === undefined ? {} : { aborted: `The app was removed, but its data was not: ${moved.aborted}` }),
  };
}
