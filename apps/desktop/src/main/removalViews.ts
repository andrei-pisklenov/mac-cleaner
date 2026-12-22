// What the window gets back from removal, quarantine and History: core's records field by field,
// with `~` for the home folder in every path and every message that may quote one.
import path from 'node:path';

import { privacyProtectedPlace, realPathSync, scrubHome, tildify } from '@mac-cleaner/core';
import type { ActionLogEntry, AppRemovalResult, Manifest, RemovalResult } from '@mac-cleaner/core';

import type { AppRemovalResultView, HistoryEntryView, QuarantineRunView, RemovalResultView } from '../shared/api.ts';
import { groupNoun } from './nouns.ts';

type ItemResult = RemovalResult['items'][number];

/** Resolves a folder's real path (macOS's, `realpath.native`); throws when it does not exist. */
export type ResolveFolder = (folder: string) => string;

/**
 * The recorded place as the disk spells it: the deepest folder above it that exists, resolved by
 * macOS (links followed, letter case and Unicode folded as APFS does), with the rest of the path
 * after it. A record another program edited (`~/Library/Containerſ/...`, or a linked folder on the
 * way) still lands on the protected place it names; restore's own check does the same. It starts
 * at the parent: what stands at the place itself now says nothing about where the item came from.
 * `known` keeps each folder's answer for one page read, so items of the same folders cost one
 * lookup per folder (a run of 10,000 node_modules folders took about 420 ms per read before).
 */
function onDiskPath(recorded: string, resolve: ResolveFolder, known: Map<string, string | null>): string {
  const rest = [path.basename(recorded)];
  for (let current = path.dirname(recorded); ; current = path.dirname(current)) {
    let real = known.get(current);
    if (real === undefined) {
      try {
        real = resolve(current);
      } catch {
        real = null;
      }
      known.set(current, real);
    }
    if (real !== null) {
      return path.join(real, ...rest);
    }
    if (path.dirname(current) === current) {
      return recorded;
    }
    rest.unshift(path.basename(current));
  }
}

/**
 * The on-disk answer for each recorded place already resolved, by its recorded spelling (and home).
 * The Quarantine page is read on every focus and after every removal, so a run is resolved once,
 * not on every read. A record edited to another spelling is a new key and is resolved again, so a
 * respelled record still cannot hide the mark. Cleared when it grows past a bound.
 */
const resolvedMarks = new Map<string, boolean>();
const RESOLVED_MARKS_LIMIT = 100_000;

/** For tests: forgets every resolved place. */
export function forgetResolvedMarks(): void {
  resolvedMarks.clear();
}

/**
 * The page's mark: the recorded place, as written or as the disk resolves it, is privacy
 * protected. The page marks only items still held (QuarantinePage), so only those are resolved.
 */
function isPrivacyProtected(
  item: Manifest['items'][number],
  home: string,
  resolve: ResolveFolder,
  known: Map<string, string | null>,
): boolean {
  if (privacyProtectedPlace(item.originalPath, home) !== null) {
    return true;
  }
  if (item.state !== 'moved') {
    return false;
  }
  const key = `${home}\0${item.originalPath}`;
  let marked = resolvedMarks.get(key);
  if (marked === undefined) {
    marked = privacyProtectedPlace(onDiskPath(item.originalPath, resolve, known), home) !== null;
    if (resolvedMarks.size >= RESOLVED_MARKS_LIMIT) {
      resolvedMarks.clear();
    }
    resolvedMarks.set(key, marked);
  }
  return marked;
}

function itemView(home: string, item: ItemResult): RemovalResultView['items'][number] {
  return {
    findingId: item.findingId,
    title: item.title,
    status: item.status,
    reason: item.reason === undefined ? null : scrubHome(item.reason, home),
    detail: item.detail === undefined ? null : scrubHome(item.detail, home),
    bytes: item.bytes,
  };
}

export function toRunView(home: string, manifest: Manifest, resolve: ResolveFolder = realPathSync): QuarantineRunView {
  const known = new Map<string, string | null>();
  return {
    runId: manifest.runId,
    createdAt: manifest.createdAt,
    purgeAfter: manifest.purgeAfter,
    mode: manifest.mode,
    heldBytes: manifest.items.filter((i) => i.state === 'moved').reduce((sum, i) => sum + i.bytes, 0),
    items: manifest.items.map((item) => ({
      n: item.n,
      title: item.title,
      displayPath: tildify(item.originalPath, home),
      list: item.list,
      bytes: item.bytes,
      state: item.state,
      origin: item.origin,
      reason: item.reason === undefined ? null : scrubHome(item.reason, home),
      group: item.group === undefined
        ? null
        : {
            id: item.group.id,
            title: scrubHome(item.group.title, home),
            displayPath: scrubHome(item.group.displayPath, home),
            noun: groupNoun(item.group.id),
          },
      // From the recorded path, as written and as the disk resolves it (never stored), so a
      // respelled record cannot hide the mark; matching more only warns more.
      privacyProtected: isPrivacyProtected(item, home, resolve, known),
    })),
  };
}

export function toResultView(home: string, result: RemovalResult): RemovalResultView {
  return {
    runId: result.runId,
    aborted: result.aborted === undefined ? null : scrubHome(result.aborted, home),
    items: result.items.map((item) => itemView(home, item)),
  };
}

export function toAppResultView(home: string, result: AppRemovalResult): AppRemovalResultView {
  return {
    aborted: result.aborted === undefined ? null : scrubHome(result.aborted, home),
    needsFinder: result.needsFinder === true,
    app: result.app,
    runId: result.runId,
    parts: result.parts.map((item) => itemView(home, item)),
  };
}

/**
 * A History entry. Core writes paths with `~` already; scrubbing every text again keeps a line
 * written by an earlier build, or edited by hand, from showing the user name.
 */
export function toHistoryView(home: string, entry: ActionLogEntry): HistoryEntryView {
  const scrub = (text: string | null): string | null => (text === null ? null : scrubHome(text, home));
  return {
    at: scrubHome(entry.at, home),
    event: scrubHome(entry.event, home),
    runId: scrub(entry.runId),
    findingId: scrub(entry.findingId),
    path: scrub(entry.path),
    bytes: entry.bytes,
    reason: scrub(entry.reason),
    group: entry.group === null
      ? null
      : {
          id: scrubHome(entry.group.id, home),
          title: scrubHome(entry.group.title, home),
          noun: groupNoun(entry.group.id),
        },
    source: entry.source,
    freeGain: entry.freeGain,
  };
}
