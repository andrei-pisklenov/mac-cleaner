// The removal port backed by the core removal module. The module does every check again at the
// moment of removal (rule, path, size, open files) and writes the quarantine journal; this file
// only translates between it and the CLI, and turns absolute paths into ~ paths.
import { listRuns, purgeExpiredRuns, readManifest, removeFindings, restoreItems, tildify } from '@mac-cleaner/core';
import type { Manifest } from '@mac-cleaner/core';

import type { MovedItem, PurgeOutcome, QuarantineRun, RemovalPort, SkippedItem } from './removal-port.ts';
import { RETENTION_DAYS } from './removal-port.ts';

function run(manifest: Manifest, home: string): QuarantineRun {
  return {
    runId: manifest.runId,
    createdAt: manifest.createdAt,
    purgeAfter: manifest.purgeAfter,
    mode: manifest.mode,
    items: manifest.items.map((item) => ({
      id: item.findingId,
      n: item.n,
      title: item.title,
      displayPath: tildify(item.originalPath, home),
      bytes: item.bytes,
      state: item.state,
      ...(item.group === undefined ? {} : { group: { ...item.group } }),
    })),
  };
}

export const coreRemoval: RemovalPort = {
  removeFindings: async (request) => {
    const { ctx, report } = request;
    const result = await removeFindings(
      {
        ctx,
        rules: request.rules,
        report,
        retentionDays: RETENTION_DAYS,
        ...(request.findAgain === undefined ? {} : { findAgain: request.findAgain }),
      },
      { findingIds: request.ids, mode: request.mode },
    );
    const where = new Map(report.findings.map((f) => [f.id, f.displayPath ?? f.id]));
    const moved: MovedItem[] = [];
    const deleted: MovedItem[] = [];
    const skipped: SkippedItem[] = [];
    for (const item of result.items) {
      const displayPath = where.get(item.findingId) ?? item.findingId;
      if (item.status === 'moved') {
        moved.push({ id: item.findingId, displayPath, bytes: item.bytes });
      } else if (item.status === 'deleted') {
        deleted.push({ id: item.findingId, displayPath, bytes: item.bytes });
      } else {
        const reason = item.reason ?? 'no reason given';
        skipped.push({ id: item.findingId, displayPath, reason: item.status === 'failed' ? `failed: ${reason}` : reason });
      }
    }
    return {
      runId: result.runId,
      ...(result.aborted === undefined ? {} : { aborted: result.aborted }),
      moved,
      deleted,
      skipped,
    };
  },

  listQuarantine: async (ctx) => {
    const listing = await listRuns(ctx.home);
    return { runs: listing.manifests.map((m) => run(m, ctx.home)), unrecorded: listing.unrecorded };
  },

  restore: async (ctx, runId, items) => {
    const { home } = ctx;
    const manifest = await readManifest(home, runId);
    if (manifest === null) {
      return { restored: [], replaced: [], skipped: [{ id: runId, reason: 'There is no quarantine run with this ID' }] };
    }
    const numbers: number[] = [];
    const skipped: SkippedItem[] = [];
    for (const wanted of items) {
      // A finding ID or number names one item; a group ID names all of its items.
      const matches = manifest.items.filter((i) => i.findingId === wanted || String(i.n) === wanted
        || i.group?.id === wanted);
      if (matches.length === 0) {
        skipped.push({ id: wanted, reason: 'Not in this run' });
      } else {
        numbers.push(...matches.map((i) => i.n).filter((n) => !numbers.includes(n)));
      }
    }
    if (items.length > 0 && numbers.length === 0) {
      return { restored: [], replaced: [], skipped };
    }
    // No items named: the whole run, which takes only what the removal moved.
    const result = await restoreItems(home, runId, items.length === 0 ? {} : { items: numbers });
    const byId = new Map(manifest.items.map((i) => [i.findingId, i]));
    const display = (id: string): string => {
      const item = byId.get(id);
      return item === undefined ? id : tildify(item.originalPath, home);
    };
    return {
      restored: result.restored.map((id) => ({ id, displayPath: display(id), bytes: byId.get(id)?.bytes ?? 0 })),
      replaced: [],
      skipped: [
        ...skipped,
        ...result.skipped.map((s) => ({ id: s.findingId, displayPath: display(s.findingId), reason: s.reason })),
      ],
    };
  },

  purgeExpired: async (ctx, now) => {
    const { home } = ctx;
    // The same automatic purge as the app's at start: repair, then each expired run on its own.
    const outcome: PurgeOutcome = { purged: [], skipped: [] };
    for (const { manifest, result } of await purgeExpiredRuns(home, now)) {
      const byId = new Map(manifest.items.map((i) => [i.findingId, i]));
      const view = (id: string): { displayPath: string; bytes: number } => {
        const item = byId.get(id);
        return item === undefined
          ? { displayPath: id, bytes: 0 }
          : { displayPath: tildify(item.originalPath, home), bytes: item.bytes };
      };
      outcome.purged.push(...result.purged.map((id) => ({ id, ...view(id) })));
      outcome.skipped.push(...result.skipped.map((s) => ({
        id: s.findingId,
        displayPath: view(s.findingId).displayPath,
        reason: s.reason,
      })));
    }
    return outcome;
  },
};
