// The requests the window sends to remove, restore and purge, checked here before RemovalService
// trusts any part of them. The window's own checks are never trusted: every parser returns null
// when any part is malformed, and RemovalService refuses such a request at once.
import { isRunId } from '@mac-cleaner/core';

import { idString } from './ipc/validate.ts';

/** IDs one request may name: finding IDs, tool commands, items of one run, runs of one purge. */
const MAX_IDS = 500;

/**
 * Items one purge request may name in all. Each run holds at most MAX_IDS items (one removal
 * request), and Select all in Quarantine sends every run in one request, so the total is higher.
 */
const MAX_PURGE_ITEMS = 20_000;

/** A list of IDs (at most MAX_IDS, each an idString), or null. */
function idList(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > MAX_IDS) {
    return null;
  }
  const ids = value.map(idString).filter((id) => id !== null);
  return ids.length === value.length ? ids : null;
}

/**
 * Item numbers of a quarantine run (whole numbers from 1, at most MAX_IDS): undefined when left
 * out (all items), null when malformed.
 */
export function itemNumbers(value: unknown): number[] | null | undefined {
  if (value === undefined) {
    return undefined;
  }
  const valid = Array.isArray(value) && value.length <= MAX_IDS
    && value.every((v) => Number.isInteger(v) && (v as number) > 0);
  if (!valid) {
    return null;
  }
  return value as number[];
}

/**
 * A purge request from the window: runs with item numbers, checked here before it is trusted.
 * No run twice, no item twice, at most MAX_IDS items per run and MAX_PURGE_ITEMS in all.
 */
export function selectionList(value: unknown): { runId: string; items: number[] }[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_IDS) {
    return null;
  }
  const runs: { runId: string; items: number[] }[] = [];
  let count = 0;
  for (const entry of value as unknown[]) {
    const raw = (typeof entry === 'object' && entry !== null ? entry : {}) as Record<string, unknown>;
    const { runId } = raw;
    const items = itemNumbers(raw['items']);
    if (typeof runId !== 'string' || !isRunId(runId) || items === null || items === undefined || items.length === 0
      || new Set(items).size !== items.length || runs.some((r) => r.runId === runId)) {
      return null;
    }
    count += items.length;
    if (count > MAX_PURGE_ITEMS) {
      return null;
    }
    runs.push({ runId, items });
  }
  return runs;
}

/** A remove request from the window, checked by parseRemovalRequest. */
export interface RemovalRequest {
  findingIds: string[];
  mode: 'quarantine' | 'trash' | 'permanent';
  /** The window's "cannot be undone" tick; only `true` counts. */
  irreversible: boolean;
  /** Tool-command items the user chose to run; empty unless the window names one. */
  runCommands: string[];
  /** The Needs review confirmation: the typed word ('' when none) and the items ticked as read. */
  typed: string;
  acknowledged: string[];
}

/** A remove request from the window, or null when any part of it is malformed. */
export function parseRemovalRequest(input: unknown): RemovalRequest | null {
  if (typeof input !== 'object' || input === null) {
    return null;
  }
  const raw = input as Record<string, unknown>;
  const findingIds = idList(raw['findingIds']);
  const runCommands = raw['runCommands'] === undefined ? [] : idList(raw['runCommands']);
  const { mode, confirmation } = raw;
  if (findingIds === null || runCommands === null || (mode !== 'quarantine' && mode !== 'trash' && mode !== 'permanent')) {
    return null;
  }
  const request: Omit<RemovalRequest, 'typed' | 'acknowledged'> = { findingIds, mode, irreversible: raw['irreversible'] === true, runCommands };
  if (confirmation === undefined) {
    return { ...request, typed: '', acknowledged: [] };
  }
  if (typeof confirmation !== 'object' || confirmation === null) {
    return null;
  }
  const { typed } = confirmation as Record<string, unknown>;
  const acknowledged = idList((confirmation as Record<string, unknown>)['acknowledged']);
  if (acknowledged === null || (typed !== undefined && typeof typed !== 'string')) {
    return null;
  }
  return { ...request, typed: typed ?? '', acknowledged };
}

/**
 * A Remove app request from the window: the app's ID, the ticked data folders by their `~`
 * display path (core matches them only against a fresh look at that app), the typed word and the
 * "cannot be undone" tick, checked by core.
 */
export interface AppRemovalRequest {
  appId: string;
  parts: string[];
  typed: string;
  acknowledged: boolean;
}

/** A Remove app request from the window, or null when any part of it is malformed. */
export function parseAppRemovalRequest(input: unknown): AppRemovalRequest | null {
  if (typeof input !== 'object' || input === null) {
    return null;
  }
  const raw = input as Record<string, unknown>;
  const appId = idString(raw['appId']);
  const parts = idList(raw['parts']);
  const { typed, acknowledged } = raw;
  if (appId === null || parts === null || typeof typed !== 'string' || typeof acknowledged !== 'boolean') {
    return null;
  }
  return { appId, parts, typed, acknowledged };
}
