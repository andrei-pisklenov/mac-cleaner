import { statfs } from 'node:fs/promises';
import path from 'node:path';

import { isStrictlyInside, retotal, scrubHome, tildify } from '@mac-cleaner/core';
import type { Finding, FolderNode, ScanReport, ScanRunner } from '@mac-cleaner/core';

import type { LargeFolderEntryView, LargeFoldersProgress, LargeFoldersResult, LargeFolderView } from '../shared/api.ts';
import { expectedEntries, inodesUsed, TimeLeftEstimator } from './timeLeft.ts';
import type { WalkCount } from './walkCountStore.ts';

interface LargeFoldersOptions {
  home: string;
  /** The scan service: the latest report (with exclusions applied) links folders to findings. */
  scanner: {
    readonly busy: boolean;
    readonly latestReport: ScanReport | null;
    /** Walks run where the scans run: in a process of their own in the app. */
    readonly runner: Pick<ScanRunner, 'measureTree'>;
  };
  /** Levels measured per walk; deeper folders are measured when opened. */
  depth?: number;
  /**
   * Keeps the count of the last walk of the home folder across restarts, for the time-left
   * estimate of the first walk after a start. Without it, that walk shows no estimate.
   */
  walkCounts?: { load: () => Promise<WalkCount | null>; save: (count: WalkCount) => Promise<void> };
  /** The disk's used inodes now, or null; reads statfs of the home folder by default. */
  readInodes?: () => Promise<number | null>;
  /** Milliseconds for the elapsed time; performance.now() by default. */
  clock?: () => number;
}

/** What a walk leaves for the next walk's estimate: used inodes at its start and its average speed. */
interface WalkFacts {
  inodes: number | null;
  /** Entries per millisecond, or null when unknown. */
  rate: number | null;
}

interface PreviousWalk extends WalkFacts {
  entries: number;
}

async function statfsInodes(dir: string): Promise<number | null> {
  try {
    return inodesUsed(await statfs(dir));
  } catch {
    return null;
  }
}

interface ViewContext {
  home: string;
  idFor: (realPath: string) => string;
  /** Findings with a path, or null before the first scan. */
  findings: readonly Finding[] | null;
  measuredAt: string;
  /** Folders macOS did not answer for in the latest walks: real paths. */
  skipped: readonly string[];
}

function entryView(node: FolderNode, context: ViewContext): LargeFolderEntryView {
  const findings = context.findings ?? [];
  const exact = findings.find((f) => f.path === node.path);
  const inside = findings.filter((f) => f.path !== undefined
    && (f.path === node.path || isStrictlyInside(f.path, node.path)));
  return {
    id: context.idFor(node.path),
    name: node.name,
    displayPath: tildify(node.path, context.home),
    access: node.access,
    bytes: node.bytes,
    files: node.files,
    partial: node.unreadable > 0,
    closedInside: node.closedInside,
    notOnDisk: node.notOnDisk,
    newestChange: node.newestChangeMs > 0 ? new Date(node.newestChangeMs).toISOString() : null,
    created: node.createdMs > 0 ? new Date(node.createdMs).toISOString() : null,
    finding: exact === undefined ? null : { id: exact.id, list: exact.list, title: exact.title },
    covered: {
      items: inside.length,
      // Findings never nest in practice; the cap keeps a rounding or a nested pair from showing more than the folder.
      bytes: Math.min(node.bytes, inside.reduce((sum, f) => sum + f.bytes, 0)),
    },
  };
}

/** The window's view of a listed folder: names, sizes and ~ paths only, never absolute paths. */
function largeFolderView(node: FolderNode, context: ViewContext): LargeFolderView {
  const trail: LargeFolderView['trail'] = [];
  if (node.path !== context.home) {
    trail.push({ id: context.idFor(context.home), name: 'Home' });
    const parts = path.relative(context.home, node.path).split(path.sep).slice(0, -1);
    let current = context.home;
    for (const part of parts) {
      current = path.join(current, part);
      trail.push({ id: context.idFor(current), name: part });
    }
  }
  const folder = entryView(node, context);
  return {
    folder: node.path === context.home ? { ...folder, name: 'Home' } : folder,
    trail,
    children: (node.children ?? []).map((child) => entryView(child, context)),
    looseFiles: { items: node.ownFiles, bytes: node.ownBytes },
    measuredAt: context.measuredAt,
    scanned: context.findings !== null,
    skipped: context.skipped
      .filter((p) => p === node.path || isStrictlyInside(p, node.path))
      .map((p) => tildify(p, context.home)),
  };
}

/**
 * Owns the Large folders view in the main process: one measurement at a time, never during a
 * scan, cancellable. The window refers to folders by opaque IDs that map to real paths from an
 * earlier walk, so no path ever comes from the window. Read only: nothing here changes a file.
 */
export class LargeFoldersService {
  private readonly options: LargeFoldersOptions;
  private running: AbortController | null = null;
  private readonly paths = new Map<string, string>();
  private readonly idsByPath = new Map<string, string>();
  /** The latest measured node of each folder, by real path. */
  private readonly nodes = new Map<string, FolderNode>();
  private readonly measured = new WeakMap<FolderNode, string>();
  /** Folders macOS did not answer for, as the latest walk of each place found them. */
  private skipped: readonly string[] = [];
  /** The disk's used inodes when the walk that measured a node started, and that walk's speed. */
  private readonly walkFacts = new WeakMap<FolderNode, WalkFacts>();

  constructor(options: LargeFoldersOptions) {
    this.options = options;
  }

  get busy(): boolean {
    return this.running !== null;
  }

  private idFor(realPath: string): string {
    let id = this.idsByPath.get(realPath);
    if (id === undefined) {
      id = `f${String(this.idsByPath.size + 1)}`;
      this.idsByPath.set(realPath, id);
      this.paths.set(id, realPath);
    }
    return id;
  }

  /**
   * Keeps a new walk of a folder. A walk of a folder below the measured levels (opening it) leaves
   * the folders above as they were: their totals come from their own walk, and a second walk counts
   * hard links again. Only "Measure again" (`fresh`) puts the new walk into the folder above and works
   * out the totals above again from their subfolders.
   */
  private keep(tree: FolderNode, measuredAt: string, fresh: boolean, facts: WalkFacts): void {
    if (fresh) {
      // Up from the new walk: each folder above takes the newer node of the folder below it, by path
      // (an earlier opening may have walked that one again), and works out its totals again.
      let current = tree;
      while (current.path !== this.options.home) {
        const parent = this.nodes.get(path.dirname(current.path));
        const index = parent?.children?.findIndex((c) => c.path === current.path) ?? -1;
        if (parent?.children == null || index === -1) {
          break;
        }
        parent.children[index] = current;
        retotal(parent);
        current = parent;
      }
    }
    this.remember(tree, measuredAt, facts);
  }

  private remember(node: FolderNode, measuredAt: string, facts: WalkFacts): void {
    this.nodes.set(node.path, node);
    this.measured.set(node, measuredAt);
    this.walkFacts.set(node, facts);
    for (const child of node.children ?? []) {
      this.remember(child, measuredAt, facts);
    }
  }

  /**
   * What the last walk found in a folder: from this run's walks (a folder measured as part of a
   * larger walk has its counts, and that walk's speed), or for the home folder from the count kept
   * across restarts.
   */
  private async previousCount(target: string): Promise<PreviousWalk | null> {
    const node = this.nodes.get(target);
    if (node !== undefined) {
      const facts = this.walkFacts.get(node);
      return { entries: node.files + node.folders, inodes: facts?.inodes ?? null, rate: facts?.rate ?? null };
    }
    if (target === this.options.home && this.options.walkCounts !== undefined) {
      try {
        const kept = await this.options.walkCounts.load();
        return kept === null ? null : { ...kept, rate: kept.ms === null ? null : kept.entries / kept.ms };
      } catch {
        return null;
      }
    }
    return null;
  }

  private view(node: FolderNode): LargeFolderView {
    const report = this.options.scanner.latestReport;
    return largeFolderView(node, {
      home: this.options.home,
      idFor: (p) => this.idFor(p),
      findings: report === null ? null : report.findings.filter((f) => f.path !== undefined),
      measuredAt: this.measured.get(node) ?? new Date().toISOString(),
      skipped: this.skipped,
    });
  }

  /** The real path behind an ID from an earlier view, or null. */
  pathOf(id: unknown): string | null {
    return typeof id === 'string' && id.length <= 100 ? this.paths.get(id) ?? null : null;
  }

  async open(
    id: unknown,
    fresh: unknown,
    onProgress: (progress: LargeFoldersProgress) => void,
  ): Promise<LargeFoldersResult> {
    if (id !== null && typeof id !== 'string') {
      return { status: 'failed', message: 'Unknown folder' };
    }
    const target = id === null ? this.options.home : this.pathOf(id);
    if (target === null) {
      return { status: 'failed', message: 'This folder is not known any more. Measure again from Home.' };
    }
    const cached = this.nodes.get(target);
    if (fresh !== true && cached?.children != null) {
      return { status: 'done', view: this.view(cached) };
    }
    if (this.running !== null || this.options.scanner.busy) {
      return { status: 'busy' };
    }
    const controller = new AbortController();
    this.running = controller;
    try {
      const clock = this.options.clock ?? (() => performance.now());
      const started = clock();
      const previous = await this.previousCount(target);
      const inodes = await (this.options.readInodes ?? (() => statfsInodes(this.options.home)))();
      const estimator = previous === null
        ? new TimeLeftEstimator(null)
        : new TimeLeftEstimator(expectedEntries(previous, inodes), previous.rate);
      // At once, so the window shows the filling bar from the start when the count is known.
      let counts = { files: 0, folders: 0, bytes: 0 };
      let waitingFor: string | null = null;
      onProgress({ ...counts, elapsedMs: 0, waitingFor, ...estimator.update(0, 0) });
      const tell = (): void => {
        const elapsedMs = Math.max(0, clock() - started);
        onProgress({ ...counts, elapsedMs, waitingFor, ...estimator.update(elapsedMs, counts.files + counts.folders) });
      };
      // The walk also checks that the folder is still what was measured, not replaced by a link.
      const { tree, skipped } = await this.options.scanner.runner.measureTree(target, {
        home: this.options.home,
        ...(this.options.depth === undefined ? {} : { depth: this.options.depth }),
      }, {
        signal: controller.signal,
        onProgress: (progress) => {
          if (progress.phase === 'tree') {
            counts = { files: progress.files, folders: progress.folders, bytes: progress.bytes };
            tell();
          }
        },
        onWaiting: (folder) => {
          waitingFor = folder === null ? null : tildify(folder, this.options.home);
          tell();
        },
      });
      this.skipped = [
        ...this.skipped.filter((p) => p !== target && !isStrictlyInside(p, target)),
        ...skipped,
      ];
      // In the same clock and units as the estimate's own speed.
      const ms = Math.round(clock() - started);
      const entries = tree.files + tree.folders;
      const measuredAt = new Date().toISOString();
      this.keep(tree, measuredAt, fresh === true, { inodes, rate: ms > 0 && entries > 0 ? entries / ms : null });
      if (target === this.options.home) {
        // Only the counts; a failed write costs the estimate of the next first walk, nothing else.
        const count = { entries, inodes, ms: ms > 0 ? ms : null, measuredAt };
        await this.options.walkCounts?.save(count).catch(() => undefined);
      }
      return { status: 'done', view: this.view(tree) };
    } catch (error: unknown) {
      if (controller.signal.aborted) {
        return { status: 'cancelled' };
      }
      const message = error instanceof Error ? error.message : String(error);
      return { status: 'failed', message: scrubHome(message, this.options.home) };
    } finally {
      this.running = null;
    }
  }

  cancel(): void {
    this.running?.abort();
  }
}
