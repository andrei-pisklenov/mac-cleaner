import path from 'node:path';

import { defaultAppFolders } from '../apps/folders.ts';
import { deniedReason } from '../deny.ts';
import { formatNumber, plural } from '../format.ts';
import { measure } from '../measure/measure.ts';
import type { Measurement } from '../measure/measure.ts';
import { expandHome, isStrictlyInside, tildify } from '../paths.ts';
import { lstat, readdir, readFile, rememberReads } from '../reads.ts';
import { realPathOrNull } from '../realpath.ts';
import type { ProcessInfo } from '../system/probe.ts';
import { DAY_MS } from '../time.ts';
import type { ToolCandidates } from './shared/tool-paths.ts';
import type { RuleOutcome, ScanContext } from './types.ts';

/** True when `p` exists and is a real folder (not a symbolic link). */
export async function isRealFolder(p: string): Promise<boolean> {
  return await folderState(p) === 'folder';
}

/** True for the errors that mean "nothing is there", as opposed to "it could not be looked at". */
export function isMissingError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}

/**
 * What is at `p`, without following a symbolic link: a real folder, nothing (`missing`), something
 * that could not be looked at (`unreadable`, for example no permission), or anything else (a file,
 * a symbolic link). Rules report `unreadable` as "not checked", never as "none" (constitution V).
 */
export async function folderState(p: string): Promise<'folder' | 'missing' | 'unreadable' | 'other'> {
  try {
    const stats = await lstat(p);
    return stats.isDirectory() && !stats.isSymbolicLink() ? 'folder' : 'other';
  } catch (error) {
    return isMissingError(error) ? 'missing' : 'unreadable';
  }
}

/**
 * Reads one `key = value` setting from an ini-style config file such as `~/.npmrc`.
 * Only the matching line is looked at; nothing else from the file is kept, because such files
 * also hold credentials.
 */
export async function readConfigValue(file: string, key: string): Promise<string | null> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch {
    return null;
  }
  const pattern = new RegExp(`^\\s*${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*=\\s*(.*?)\\s*$`);
  for (const line of text.split('\n')) {
    const match = pattern.exec(line);
    if (match?.[1] !== undefined && match[1] !== '') {
      return match[1].replace(/^["']|["']$/g, '');
    }
  }
  return null;
}

/**
 * Reads one top-level string setting (`key = "value"` or `key = 'value'`) from a TOML file such as
 * Poetry's `config.toml`. Unlike readConfigValue, a `#` comment after the value is dropped, and a
 * key below a table header (`[repositories.x]`) is another setting. A value that is not a plain
 * one-line string (no quotes, escapes, a multi-line string) gives null, so the tool's default place
 * is used. Only the matching line is looked at.
 */
export async function readTomlString(file: string, key: string): Promise<string | null> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch {
    return null;
  }
  const name = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`^\\s*${name}\\s*=\\s*(?:"([^"\\\\]*)"|'([^']*)')\\s*(?:#.*)?$`);
  for (const line of text.split(/\r?\n/)) {
    if (line.trimStart().startsWith('[')) {
      return null; // The top-level settings come before the first table.
    }
    const match = pattern.exec(line);
    if (match !== null) {
      const value = match[1] ?? match[2] ?? '';
      return value === '' ? null : value;
    }
  }
  return null;
}

export interface ResolvedLocation {
  path: string;
  facts: string[];
}

/**
 * Decides where a tool's cache is. A configured location (environment variable or config file)
 * is untrusted input: it is used only when it is strictly inside the home folder, not on the
 * deny-list, and (if it exists) contains one of the tool's own marker entries. Otherwise the
 * documented default is used and the reason is reported.
 */
export async function resolveToolLocation(
  ctx: ScanContext,
  options: { configured: { value: string | null; origin: string }[]; fallback: string; markers: readonly string[] },
): Promise<ResolvedLocation> {
  const facts: string[] = [];
  for (const { value, origin } of options.configured) {
    if (value === null) {
      continue;
    }
    let expanded: string;
    try {
      expanded = expandHome(value, ctx.home);
    } catch {
      facts.push(`Ignored the location set in ${origin}: not an absolute path`);
      continue;
    }
    const real = (await realPathOrNull(expanded)) ?? expanded;
    if (!isStrictlyInside(real, ctx.home)) {
      facts.push(`Ignored the location set in ${origin}: outside your home folder`);
      continue;
    }
    if (deniedReason(real, ctx.home) !== null) {
      facts.push(`Ignored the location set in ${origin}: protected folder`);
      continue;
    }
    if (await isRealFolder(real) && !(await hasAnyMarker(real, options.markers))) {
      facts.push(`Ignored the location set in ${origin}: it does not look like this tool's cache`);
      continue;
    }
    facts.push(`Location from ${origin}: ${tildify(real, ctx.home)}`);
    return { path: real, facts };
  }
  return { path: expandHome(options.fallback, ctx.home), facts };
}

type ToolFolder =
  | { status: 'ok'; path: string }
  | { status: 'missing' }
  | { status: 'refused'; reason: string };

/**
 * Checks the folder a tool reports as its cache or store (`uv cache dir`, `pnpm store path`).
 * A tool command has no path for the scanner to check, so the rule checks the folder the command
 * will work on: an absolute path, a real folder (not a symbolic link), strictly inside the home
 * folder and not protected. Anything else is refused, never replaced by a default the command
 * would not use.
 */
export async function toolFolderInHome(ctx: ScanContext, reported: string): Promise<ToolFolder> {
  const value = reported.trim();
  if (!path.isAbsolute(value)) {
    return { status: 'refused', reason: 'the tool did not report an absolute path' };
  }
  try {
    if ((await lstat(value)).isSymbolicLink()) {
      return { status: 'refused', reason: 'it is a symbolic link' };
    }
  } catch (error) {
    return isMissingError(error) ? { status: 'missing' } : { status: 'refused', reason: 'it could not be read' };
  }
  const real = await realPathOrNull(value);
  if (real === null) {
    return { status: 'refused', reason: 'it could not be read' };
  }
  if (!isStrictlyInside(real, ctx.home)) {
    return { status: 'refused', reason: 'it is outside your home folder' };
  }
  if (deniedReason(real, ctx.home) !== null) {
    return { status: 'refused', reason: 'it is a protected folder' };
  }
  if (!(await isRealFolder(real))) {
    return { status: 'refused', reason: 'it is not a folder' };
  }
  return { status: 'ok', path: real };
}

/**
 * Asks a tool where its cache or store is (`uv cache dir`, `pnpm store path`) and checks the
 * answer with toolFolderInHome. Without a tool to ask, a folder at the default place means "not
 * checked", never "none": the rule must not guess the folder the tool's own command would use.
 */
export async function toolReportedFolder(
  ctx: ScanContext,
  options: {
    /** The tool's name, and what its folder is called ("cache", "store"), for the reasons. */
    tool: string;
    folder: string;
    candidates: ToolCandidates;
    args: readonly string[];
    timeoutMs: number;
    /** Where the folder usually is, only to tell "not installed" from "not found". */
    usual: string;
    /** The reason when the tool reports a folder that does not exist. */
    missing: string;
  },
): Promise<{ status: 'ok'; path: string } | Exclude<RuleOutcome, { status: 'found' }>> {
  const { tool, folder: noun } = options;
  const result = await ctx.system.runTool(await options.candidates(ctx.home), options.args, options.timeoutMs);
  if (result === null) {
    return await isRealFolder(options.usual)
      ? { status: 'not-checked', reason: `${tool}'s ${noun} exists, but the ${tool} command was not found where Mac Cleaner looks for it` }
      : { status: 'none', reason: `${tool} is not installed` };
  }
  const reported = result.exitCode === 0 ? firstPathLine(result.stdout) : null;
  if (reported === null) {
    return { status: 'not-checked', reason: `${tool} did not say where its ${noun} is` };
  }
  const folder = await toolFolderInHome(ctx, reported);
  if (folder.status === 'missing') {
    return { status: 'none', reason: options.missing };
  }
  if (folder.status === 'refused') {
    return { status: 'not-checked', reason: `${tool}'s ${noun} is not offered: ${folder.reason}` };
  }
  return folder;
}

/** The first line of a tool's output that is an absolute path, for `uv cache dir` and the like. */
export function firstPathLine(stdout: string): string | null {
  return stdout.split('\n').map((line) => line.trim()).find((line) => path.isAbsolute(line)) ?? null;
}

/** True when the folder contains at least one of the given names. */
export async function hasAnyMarker(folder: string, markers: readonly string[]): Promise<boolean> {
  try {
    const names = new Set(await readdir(folder));
    return markers.some((marker) => names.has(marker));
  } catch {
    return false;
  }
}

/** Names of the markers present, for the evidence shown to the user. */
export async function presentMarkers(folder: string, markers: readonly string[]): Promise<string[]> {
  try {
    const names = new Set(await readdir(folder));
    return markers.filter((marker) => names.has(marker));
  } catch {
    return [];
  }
}

/**
 * A label as the start of a sentence: "a JetBrains IDE" becomes "A JetBrains IDE". Names keep their
 * own case ("uv is running", "pnpm is running").
 */
function sentenceStart(label: string): string {
  return /^(a|an|the) /.test(label) ? `${label.charAt(0).toUpperCase()}${label.slice(1)}` : label;
}

/**
 * Blocks a candidate while matching processes run. When processes cannot be listed, the answer
 * is "unknown" and the candidate is blocked too: never assume nothing is running. `label` reads
 * as it would in the middle of a sentence ("uv", "a JetBrains IDE").
 */
export async function blockWhileRunning(
  ctx: ScanContext,
  label: string,
  matches: (proc: ProcessInfo) => boolean,
): Promise<string[]> {
  const list = await ctx.system.processes();
  if (list === null) {
    return [`Could not check whether ${label} is running`];
  }
  const count = list.filter(matches).length;
  if (count === 0) {
    return [];
  }
  return [`${sentenceStart(label)} is running (${plural(count, 'process', 'processes')}); quit it first`];
}

/**
 * Blocks a candidate while an app (by bundle ID) runs, including its helper processes. Unknown
 * counts as running. Bundle IDs compare without case, as macOS compares them; the probe's set
 * keeps them as the apps spell them (the app inventory needs them exact). `label` as for
 * blockWhileRunning.
 */
export async function blockWhileAppRunning(ctx: ScanContext, bundleId: string, label: string): Promise<string[]> {
  const running = await ctx.system.runningBundleIds();
  if (running === null) {
    return [`Could not check whether ${label} is running`];
  }
  const wanted = bundleId.toLowerCase();
  return [...running].some((id) => id.toLowerCase() === wanted) ? [`${sentenceStart(label)} is running; quit it first`] : [];
}

/** Display name of the app with this bundle ID ("Cursor"), or null when none is installed. */
export async function appNameFor(ctx: ScanContext, bundleId: string): Promise<string | null> {
  const apps = await ctx.system.appsWithBundleId(bundleId);
  const first = apps?.[0];
  return first === undefined ? null : path.basename(first, '.app');
}

/** Newest modification time of a folder and its direct entries (a quick, shallow check). */
export async function shallowNewestChange(folder: string): Promise<number> {
  let newest = 0;
  try {
    newest = (await lstat(folder)).mtimeMs;
    for (const name of await readdir(folder)) {
      try {
        newest = Math.max(newest, (await lstat(path.join(folder, name))).mtimeMs);
      } catch {
        // Gone in the meantime: ignore.
      }
    }
  } catch {
    // Unreadable: report what we have.
  }
  return newest;
}

/** Matches an executable by its file name, for example `brew` or `Google Chrome`. */
export function executableNamed(...names: string[]): (proc: ProcessInfo) => boolean {
  return (proc) => names.includes(path.basename(proc.executable));
}

/**
 * Memoises one value per scan context, so roots() and find() agree on a location. A value that met a
 * folder macOS did not answer for counts as incomplete for every rule that uses it (rememberReads).
 */
export function perScan<T>(compute: (ctx: ScanContext) => Promise<T>): (ctx: ScanContext) => Promise<T> {
  const cache = new WeakMap<ScanContext, () => Promise<T>>();
  return (ctx) => {
    let value = cache.get(ctx);
    if (value === undefined) {
      value = rememberReads(compute(ctx));
      cache.set(ctx, value);
    }
    return value();
  };
}

/**
 * One key of a property list as text, read with plutil (XML and binary alike), or null when the
 * key is missing, empty or the file cannot be read. Only the key asked for is read: property lists
 * may also hold serial numbers or other private values.
 */
export async function plistValue(ctx: ScanContext, file: string, key: string): Promise<string | null> {
  const result = await ctx.system.runTool(['/usr/bin/plutil'], ['-extract', key, 'raw', '-o', '-', '--', file], 5_000);
  if (result?.exitCode !== 0) {
    return null;
  }
  const value = result.stdout.replace(/\n$/, '');
  return value === '' ? null : value;
}

/**
 * A path below the system root: `/` on a Mac, a fixture folder in tests and the smoke test, so
 * they never read the real `/Library` or `/etc`.
 */
export function systemPath(ctx: ScanContext, relative: string): string {
  return path.join(ctx.systemRoot ?? '/', relative);
}

/** The path as it is on the Mac ("/private/var/log"), also when the system root is a fixture. */
export function shownPath(relative: string): string {
  return `/${relative}`;
}

/** Whole days from `ms` (ms since the epoch) to the scan's time. */
export function daysSince(ctx: ScanContext, ms: number): number {
  return Math.floor((ctx.now.getTime() - ms) / DAY_MS);
}

/** The time `days` whole days before the scan's time, in ms since the epoch. */
export function daysBefore(ctx: ScanContext, days: number): number {
  return ctx.now.getTime() - days * DAY_MS;
}

/** The date part of a time ("2026-11-27", UTC), for facts. */
export function isoDay(time: number | Date): string {
  return new Date(time).toISOString().slice(0, 10);
}

/** Measures a path on disk, stopping when the scan is cancelled. */
export async function measureFor(ctx: ScanContext, target: string): Promise<Measurement> {
  return measure(target, ctx.signal ? { signal: ctx.signal } : {});
}

/** The folders installed apps are looked for in: the scan's own, or /Applications and ~/Applications. */
export function appFolders(ctx: ScanContext): readonly string[] {
  return ctx.appFolders ?? defaultAppFolders(ctx.home);
}

/** "1 model", "3 models": a count with the noun that fits it, in the locale of format.ts. */
export { plural };

/** "a, b, c and 4 more" */
export function shortList(names: readonly string[], max = 3): string {
  const shown = names.slice(0, max).join(', ');
  return names.length > max ? `${shown} and ${formatNumber(names.length - max)} more` : shown;
}
