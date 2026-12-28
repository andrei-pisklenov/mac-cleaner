import { useCallback, useEffect, useRef, useState } from 'react';
import type { JSX } from 'react';

import type {
  LargeFolderEntryView,
  LargeFoldersProgress,
  LargeFolderView,
  ListName,
  ScanReportView,
} from '../../../shared/api.ts';
import { Icon } from '../components/icons.tsx';
import { InspectorHead } from '../components/InspectorHead.tsx';
import { ItemDate, RowDates, SortHeader } from '../components/ItemDate.tsx';
import { ScanOutcomeLine } from '../components/ScanControls.tsx';
import type { Sort, SortKey } from '../model/dates.ts';
import { formatBytes, formatSize, formatWhen, plural } from '../model/format.ts';
import { orderedFolders } from '../model/largeFolders.ts';
import { LIST_TITLE } from '../model/lists.ts';
import { largeProgressText, progressText, waitingText } from '../model/progress.ts';
import type { ScanControl } from '../model/scan.ts';

export type LargeFoldersState =
  | { kind: 'idle' }
  | { kind: 'running'; progress: LargeFoldersProgress | null; previous: LargeFolderView | null }
  | { kind: 'done'; view: LargeFolderView }
  | { kind: 'failed'; message: string; previous: LargeFolderView | null };

const ACCESS_NOTE: Record<LargeFolderEntryView['access'], string | null> = {
  'enter': null,
  'size-only': 'Protected: its size is shown, its contents are not opened',
  'closed': 'Protected: not opened, size not measured',
  'synced': 'Synced with a cloud service: not opened, size not measured',
};

function sizeText(entry: LargeFolderEntryView): string {
  if (entry.access === 'closed' || entry.access === 'synced') {
    return '–';
  }
  return formatSize(entry.bytes, entry.partial);
}

/** What the rules say about a folder: the finding for it, or how much of it they cover. */
function Coverage({ entry, scanned, onOpenFinding }: {
  entry: LargeFolderEntryView;
  scanned: boolean;
  onOpenFinding: (id: string, list: ListName) => void;
}): JSX.Element | null {
  const { finding } = entry;
  if (finding !== null) {
    return (
      <button
        type="button"
        className="link small"
        onClick={() => { onOpenFinding(finding.id, finding.list); }}
        title={`In ${LIST_TITLE[finding.list]}: ${finding.title}`}
        data-testid="large-finding"
      >
        {`In ${LIST_TITLE[finding.list]}: ${finding.title}`}
      </button>
    );
  }
  if (!scanned || entry.covered.items === 0) {
    return null;
  }
  return (
    <span className="muted small" title={`Rules found ${plural(entry.covered.items, 'item', 'items')} inside · ${formatBytes(entry.covered.bytes)}`}>
      {`Rules found ${plural(entry.covered.items, 'item', 'items')} inside · ${formatBytes(entry.covered.bytes)}`}
    </span>
  );
}

function FolderRow({ entry, total, scanned, onOpen, onOpenFinding }: {
  entry: LargeFolderEntryView;
  total: number;
  scanned: boolean;
  onOpen: (id: string) => void;
  onOpenFinding: (id: string, list: ListName) => void;
}): JSX.Element {
  const canOpen = entry.access === 'enter';
  const share = total > 0 && entry.bytes > 0 ? Math.max(0.5, (entry.bytes / total) * 100) : 0;
  const note = ACCESS_NOTE[entry.access];
  // The row opens the folder; the link to a finding sits beside it, never inside the row's button.
  return (
    <div className="row-wrap">
      <span className="cb-space" />
      <button
        type="button"
        className="row large-row"
        disabled={!canOpen}
        onClick={() => { onOpen(entry.id); }}
        title={canOpen ? 'Open' : note ?? undefined}
        data-testid="large-row"
      >
        <span className={`tile ${canOpen ? 'tone-apps' : 'tone-plain'}`}><Icon name={canOpen ? 'folder' : 'system'} size={14} /></span>
        <span className="row-main">
          <span className="row-title">{entry.name}</span>
          <span className="bar large-bar"><span style={{ width: `${share.toFixed(1)}%` }} /></span>
          {note !== null && <span className="row-note">{note}</span>}
          {entry.partial && <span className="row-note">Some folders inside could not be read</span>}
        </span>
      </button>
      <span className="large-cov"><Coverage entry={entry} scanned={scanned} onOpenFinding={onOpenFinding} /></span>
      <span className="row-size num large-size">{sizeText(entry)}</span>
      <RowDates created={entry.created} updated={entry.newestChange} />
    </div>
  );
}

/**
 * The biggest folders of the home folder, level by level. Read only: nothing can be removed here.
 * A folder a rule covers links to its finding, where it can be removed with the usual checks.
 */
export function LargeFolders({ state, setState, report, scan, sort, onSort, onOpenFinding }: {
  /** The order of the subfolders, kept by the app while it runs. */
  sort: Sort;
  onSort: (key: SortKey) => void;
  /** Kept by the app, so the measurement stays when you open a finding and come back. */
  state: LargeFoldersState;
  /** The scan as the lists show it (without hidden and removed items): links only to what is in it. */
  report: ScanReportView | null;
  setState: (update: LargeFoldersState | ((current: LargeFoldersState) => LargeFoldersState)) => void;
  /** The app's scan: it adds the links to the lists, and no walk can start while it runs. */
  scan: ScanControl;
  onOpenFinding: (id: string, list: ListName) => void;
}): JSX.Element {
  useEffect(() => window.macCleaner.onLargeFoldersProgress((progress) => {
    setState((current) => (current.kind === 'running' ? { ...current, progress } : current));
  }), [setState]);

  const shown = state.kind === 'done' ? state.view : state.kind === 'idle' ? null : state.previous;
  /** A request is on its way: nothing else may start until it is answered. */
  const [pending, setPending] = useState(false);

  const open = useCallback((id: string | null, fresh: boolean) => {
    const previous = shown;
    setPending(true);
    // A folder the last walk covers comes back at once; only a real walk shows the progress bar,
    // so opening a measured folder does not flash it.
    const showRunning = setTimeout(() => {
      setState({ kind: 'running', progress: null, previous });
    }, fresh ? 0 : 150);
    void window.macCleaner.largeFolders(id, fresh).then((result) => {
      clearTimeout(showRunning);
      setPending(false);
      switch (result.status) {
        case 'done':
          setState({ kind: 'done', view: result.view });
          break;
        case 'cancelled':
          setState(previous === null ? { kind: 'idle' } : { kind: 'done', view: previous });
          break;
        case 'busy':
          setState({ kind: 'failed', message: 'A scan or another measurement is running. Try again when it has finished.', previous });
          break;
        case 'failed':
          setState({ kind: 'failed', message: result.message, previous });
          break;
      }
    }).catch((error: unknown) => {
      clearTimeout(showRunning);
      setPending(false);
      setState({ kind: 'failed', message: String(error), previous });
    });
  }, [shown, setState]);

  // Coming back to the page, and after every new scan or exclusion: the folder shown is read again
  // from the last walk (no new walk), so its links and the "run a scan" note follow the latest scan.
  const shownId = useRef<string | null>(null);
  const currentId = shown?.folder.id ?? null;
  // Before the effect below (effects run in order), without making it run on every folder change.
  useEffect(() => {
    shownId.current = currentId;
  }, [currentId]);
  useEffect(() => {
    const id = shownId.current;
    if (id === null) {
      return;
    }
    void window.macCleaner.largeFolders(id, false).then((result) => {
      if (result.status === 'done') {
        setState((current) => (current.kind !== 'running' && current.kind !== 'idle'
          && (current.kind === 'done' ? current.view : current.previous)?.folder.id === id
          ? { kind: 'done', view: result.view }
          : current));
      }
    }).catch(() => undefined);
  }, [report, setState]);

  const running = state.kind === 'running';
  const scanning = scan.state.kind === 'running';
  /** Rows, the path bar and Measure wait while a request is answered or a scan runs. */
  const blocked = running || pending || scanning;
  // Items removed since the scan are still in the main process's report: link only to listed ones.
  const listed = new Set(report?.findings.map((f) => f.id) ?? []);
  const linkable = (entry: LargeFolderEntryView): LargeFolderEntryView => (
    entry.finding !== null && !listed.has(entry.finding.id) ? { ...entry, finding: null } : entry
  );

  return (
    <main className="main">
      <header className="toolbar">
        <div>
          <h1>Large folders</h1>
          <p className="sub">What takes space in your home folder. Read only: remove things from the lists.</p>
        </div>
        <span className="grow" />
        {running
          ? <button type="button" className="btn" onClick={() => { void window.macCleaner.cancelLargeFolders(); }}>Stop</button>
          : (
              <button
                type="button"
                className={shown === null ? 'btn primary' : 'btn'}
                disabled={pending || scanning}
                title={scanning ? 'Waits until the scan has finished' : undefined}
                onClick={() => { open(shown === null ? null : shown.folder.id, true); }}
                data-testid="large-measure"
              >
                {shown === null ? 'Measure' : 'Measure again'}
              </button>
            )}
      </header>

      <ScanOutcomeLine state={scan.state} />
      {state.kind === 'failed' && (
        <div className="content"><div className="banner warn" role="alert"><Icon name="review" /><div>{state.message}</div></div></div>
      )}

      {running && (
        <div className="content large-progress">
          {/* Indeterminate until the share is known: no value, so it is not read out as 0%. */}
          {state.progress?.fraction == null
            ? <div className="bar indeterminate" role="progressbar" aria-label="Measuring"><div /></div>
            : (
                <div
                  className="bar"
                  role="progressbar"
                  aria-label="Measuring"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(state.progress.fraction * 100)}
                >
                  <div style={{ width: `${(state.progress.fraction * 100).toFixed(1)}%` }} />
                </div>
              )}
          <span className="muted small num">{largeProgressText(state.progress)}</span>
          {state.progress?.waitingFor != null && (
            <span className="muted small" data-testid="large-waiting">{waitingText(state.progress.waitingFor)}</span>
          )}
        </div>
      )}

      {shown === null && !running && state.kind !== 'failed' && (
        <div className="content">
          <section className="card empty">
            <h2>See what takes space</h2>
            <p className="muted">
              Measures every folder in your home folder from file sizes only; no file is opened and nothing is
              changed. A large home folder can take a few minutes. Protected folders such as Mail, Messages and
              iCloud Drive are not opened; Photos libraries and .git folders show only their total size.
            </p>
          </section>
        </div>
      )}

      {shown !== null && (
        <div className="body">
          <section className="list" aria-label="Folders">
            <nav className="large-trail" aria-label="Path">
              {shown.trail.map((step) => (
                <span key={step.id}>
                  <button type="button" className="link" disabled={blocked} onClick={() => { open(step.id, false); }}>{step.name}</button>
                  <span className="muted">{' › '}</span>
                </span>
              ))}
              <strong>{shown.folder.name}</strong>
              <span className="muted num">{` · ${formatBytes(shown.folder.bytes)}`}</span>
            </nav>
            <div className="group">
              {`${shown.folder.displayPath} · measured ${formatWhen(shown.measuredAt)}`}
              {scan.state.kind === 'running'
                ? (
                    <span>
                      {` · scanning, ${progressText(scan.state.progress).toLowerCase()} · `}
                      <button type="button" className="link" onClick={scan.stop}>Stop scan</button>
                    </span>
                  )
                : !shown.scanned && (
                    <>
                      {' · '}
                      <button type="button" className="link" disabled={blocked} onClick={scan.start}>
                        Scan this Mac
                      </button>
                      {' to see which folders the rules cover'}
                    </>
                  )}
            </div>
            {shown.skipped.length > 0 && (
              <p className="muted small large-skipped" data-testid="large-skipped">
                {`Skipped because macOS did not answer: ${shown.skipped.join(', ')}. Sizes here are without ${shown.skipped.length === 1 ? 'it' : 'them'}.`}
              </p>
            )}
            <div className="list-head">
              <span className="grow" />
              <SortHeader sort={sort} onSort={onSort} />
            </div>
            {orderedFolders(shown.children, sort).map((entry) => (
              <FolderRow
                key={entry.id}
                entry={linkable(entry)}
                total={shown.folder.bytes}
                scanned={shown.scanned}
                onOpen={(id) => {
                  if (!blocked) {
                    open(id, false);
                  }
                }}
                onOpenFinding={onOpenFinding}
              />
            ))}
            {shown.looseFiles.items > 0 && (
              <div className="row-wrap">
                <span className="cb-space" />
                <div className="row large-row">
                  <span className="tile tone-plain"><Icon name="info" size={14} /></span>
                  <span className="row-main"><span className="row-title">{`Files in ${shown.folder.name}`}</span></span>
                </div>
                <span className="large-cov muted small">{plural(shown.looseFiles.items, 'file', 'files')}</span>
                <span className="row-size num large-size">{formatBytes(shown.looseFiles.bytes)}</span>
                {/* Loose files have no dates of their own; empty cells keep the columns in line. */}
                <span className="row-dates"><span /><span /></span>
              </div>
            )}
          </section>
          <aside className="insp" aria-label="Details">
            <InspectorHead
              tile={{ content: <Icon name="folder" />, className: 'tone-apps' }}
              title={shown.folder.name}
              summary={`${formatSize(shown.folder.bytes, shown.folder.partial)} · ${plural(shown.folder.files, 'file', 'files')}`}
            />
            {shown.folder.partial && (
              <div className="banner warn">
                <Icon name="review" />
                <div>
                  Some folders inside could not be read, so the size is at least this much. Full Disk Access may help.
                </div>
              </div>
            )}
            {shown.folder.closedInside > 0 && (
              <p className="muted small">
                {shown.folder.closedInside === 1
                  ? '1 protected or synced folder inside was not opened and is not counted.'
                  : `${plural(shown.folder.closedInside, 'folder', 'folders')} inside are protected or synced: not opened and not counted.`}
              </p>
            )}
            {shown.folder.notOnDisk > 0 && (
              <p className="muted small">
                {`${plural(shown.folder.notOnDisk, 'file is', 'files are')} in the cloud only and use no space here.`}
              </p>
            )}
            <section>
              <h3>Nothing is removed here</h3>
              <p className="muted small">
                This view only measures. Folders a rule covers link to their item in Safe to remove or Needs review,
                where you remove them with the usual checks. Everything else is yours to judge in Finder.
              </p>
            </section>
            <dl className="kv">
              <dt>Location</dt>
              <dd className="mono">{shown.folder.displayPath}</dd>
              <dt>Created</dt>
              <dd data-testid="detail-created"><ItemDate iso={shown.folder.created} label="Created" /></dd>
              <dt>Updated</dt>
              <dd data-testid="detail-updated"><ItemDate iso={shown.folder.newestChange} label="Updated" /></dd>
            </dl>
            <div>
              <button type="button" className="btn sm" onClick={() => { void window.macCleaner.revealLargeFolder(shown.folder.id); }}>
                Show in Finder
              </button>
            </div>
          </aside>
        </div>
      )}
    </main>
  );
}
