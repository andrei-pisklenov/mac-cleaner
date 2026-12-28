import { useEffect, useState } from 'react';
import type { JSX } from 'react';

import type { AppInfo, AppView, DiskSpace, FindingView, HeldSpace, ListName, RemovalMode } from '../../shared/api.ts';
import { Icon } from './components/icons.tsx';
import { DateFormContext } from './components/ItemDate.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import type { View } from './components/Sidebar.tsx';
import { RemovalDialog } from './dialogs/RemovalDialog.tsx';
import { RemoveAppDialog } from './dialogs/RemoveAppDialog.tsx';
import { useExclusions } from './hooks/useExclusions.ts';
import { useFilters } from './hooks/useFilters.ts';
import { useFolds } from './hooks/useFolds.ts';
import { useScan } from './hooks/useScan.ts';
import { useSettings } from './hooks/useSettings.ts';
import { useSorts } from './hooks/useSorts.ts';
import { fullDiskAccessOf } from './model/access.ts';
import { NO_FILTER, shownIds } from './model/filters.ts';
import { canRunCommand, isSelectable } from './model/findings.ts';
import { sectionOf } from './model/sections.ts';
import { setAll, toggle } from './model/selection.ts';
import { AppsList } from './pages/AppsList.tsx';
import type { AppFilter } from './pages/AppsList.tsx';
import { FindingList } from './pages/FindingList.tsx';
import type { ListActions } from './pages/listActions.ts';
import { HistoryPage } from './pages/HistoryPage.tsx';
import { LargeFolders } from './pages/LargeFolders.tsx';
import type { LargeFoldersState } from './pages/LargeFolders.tsx';
import { Overview } from './pages/Overview.tsx';
import { QuarantinePage } from './pages/QuarantinePage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';

/** The removal the user asked for from a list, waiting for its confirmation dialog. */
interface RemovalRequest {
  list: 'safe' | 'review';
  /** The footer button pressed; `permanent` for a tool command. */
  mode: RemovalMode;
  findings: FindingView[];
  /** One tool-command item (Docker build cache), run on its own. */
  command: boolean;
}

/** "Show in Finder" for a finding or an app's part, by ID. */
function reveal(id: string): void {
  void window.macCleaner.revealFinding(id);
}

export function App(): JSX.Element {
  const [info, setInfo] = useState<AppInfo | null>(null);
  /** Fresh numbers arrive after every removal, restore and purge and when the window comes back. */
  const [disk, setDisk] = useState<DiskSpace | null>(null);
  /** What the Trash and quarantine hold, refreshed at the same moments as the disk numbers. */
  const [held, setHeld] = useState<HeldSpace | null>(null);
  const [view, setView] = useState<View>('overview');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedAppId, setSelectedAppId] = useState<string | null>(null);
  const [appFilter, setAppFilter] = useState<AppFilter>('all');
  const [dialog, setDialog] = useState<RemovalRequest | null>(null);
  const [appDialog, setAppDialog] = useState<AppView | null>(null);
  /** A problem the user should see that belongs to no page, for example a scan that could not start. */
  const [alert, setAlert] = useState<string | null>(null);
  const [largeState, setLargeState] = useState<LargeFoldersState>({ kind: 'idle' });
  const { settings, preview: previewSettings, save: saveSettings, toggleDateForm } = useSettings(setAlert);
  const { sorts, sortBy } = useSorts();
  const { filters, setFilter } = useFilters();
  const { folds, toggleFold, openFold } = useFolds();
  const {
    scan,
    report,
    checked,
    setChecked,
    skipped,
    markRemoved,
    markSkipped,
    markRestored,
    replaceReport,
  } = useScan(setAlert);
  const { exclusions, hiddenNotice, exclude, unexclude, dismissNotice } = useExclusions({
    settingsOpen: view === 'settings',
    onReport: replaceReport,
    onError: setAlert,
  });

  useEffect(() => {
    void window.macCleaner.info().then((next) => {
      setInfo(next);
      // A push that came in while info() was on its way is newer: keep it.
      setDisk((current) => current ?? next.disk);
    }).catch((error: unknown) => {
      setAlert(`The app could not read its status (Full Disk Access, disk space): ${String(error)}`);
    });
  }, []);

  useEffect(() => window.macCleaner.onDiskSpace(setDisk), []);

  useEffect(() => {
    const stop = window.macCleaner.onHeldSpace(setHeld);
    // Measuring a big Trash takes a moment; a push that came in meanwhile is newer: keep it.
    void window.macCleaner.heldSpace().then((next) => {
      setHeld((current) => current ?? next);
    }).catch(() => {
      // The lines stay hidden; the next push brings them.
    });
    return stop;
  }, []);

  // A removal takes only what the user sees: whatever a list's filter hides is unticked, after a
  // filter change and after every scan (which ticks every Safe item). Clearing a filter ticks nothing.
  useEffect(() => {
    if (report === null) {
      return;
    }
    const now = new Date();
    const shown = new Set([
      ...shownIds(report.findings, 'safe', filters.safe, now),
      ...shownIds(report.findings, 'review', filters.review, now),
    ]);
    const hidden = report.findings.filter((f) => (f.list === 'safe' || f.list === 'review') && !shown.has(f.id)).map((f) => f.id);
    if (hidden.length > 0) {
      setChecked((current) => (hidden.some((id) => current.has(id)) ? setAll(current, hidden, false) : current));
    }
  }, [report, filters, setChecked]);

  const fullDiskAccess = fullDiskAccessOf(report, info);
  /** A click on any item date switches every date between "3 months ago" and the date. */
  const dateForm = { form: settings.dateForm, toggle: toggleDateForm };

  const listActions = (kind: ListName): ListActions => ({
    onSelect: setSelectedId,
    onToggle: (id) => {
      setChecked((current) => toggle(current, id));
    },
    onToggleAll: (ids, on) => {
      setChecked((current) => setAll(current, ids, on));
    },
    onRemove: (mode) => {
      // System items are shown only: the list has no removal buttons.
      if (report === null || kind === 'system') {
        return;
      }
      // Only what the list shows, also in the moment before the effect above unticks a hidden item.
      const shown = shownIds(report.findings, kind, filters[kind]);
      const findings = report.findings.filter((f) => (
        f.list === kind && checked.has(f.id) && shown.has(f.id) && isSelectable(f)
      ));
      if (findings.length > 0) {
        setDialog({ list: kind, mode, findings, command: false });
      }
    },
    onRunCommand: (id) => {
      const finding = report?.findings.find((f) => f.id === id && f.list === kind && canRunCommand(f));
      if (finding !== undefined && kind !== 'system') {
        setDialog({ list: kind, mode: 'permanent', findings: [finding], command: true });
      }
    },
    onReveal: reveal,
    onOpenSource: (url) => { void window.macCleaner.openSource(url); },
    onCopyCommand: (id, optionId) => window.macCleaner.copyCommand(id, optionId),
    onExclude: exclude,
    onOpenExclusions: () => { setView('settings'); },
  });

  const page = (): JSX.Element => {
    switch (view) {
      case 'overview':
        return (
          <Overview
            fullDiskAccess={fullDiskAccess}
            scan={scan}
            report={report}
            onOpenList={setView}
            onOpenSettings={() => { void window.macCleaner.openFullDiskAccessSettings(); }}
            onOpenHistory={() => { setView('history'); }}
            thresholdDays={settings.unusedAfterDays}
          />
        );
      case 'safe':
      case 'review':
      case 'system':
        return (
          <FindingList
            key={view}
            kind={view}
            report={report}
            scan={scan}
            selectedId={selectedId}
            checkedIds={checked}
            skipped={skipped}
            actions={listActions(view)}
            sort={sorts[view]}
            onSort={sortBy(view)}
            filtering={view === 'system' ? null : { filter: filters[view], onFilter: setFilter(view) }}
            closed={folds[view]}
            onToggleSection={toggleFold(view)}
          />
        );
      case 'apps':
        return (
          <AppsList
            report={report}
            scan={scan}
            selectedId={selectedAppId}
            filter={appFilter}
            thresholdDays={settings.unusedAfterDays}
            onSelect={setSelectedAppId}
            onFilter={setAppFilter}
            onThreshold={(days) => { previewSettings({ ...settings, unusedAfterDays: days }); }}
            onThresholdSave={(days) => { saveSettings({ ...settings, unusedAfterDays: days }); }}
            onReveal={reveal}
            onRemove={setAppDialog}
          />
        );
      case 'large':
        return (
          <LargeFolders
            state={largeState}
            setState={setLargeState}
            report={report}
            scan={scan}
            sort={sorts.large}
            onSort={sortBy('large')}
            onOpenFinding={(id, list) => {
              // A finding the list's filter hides would not show: the filter goes, so it does.
              if (list !== 'system' && report !== null && !shownIds(report.findings, list, filters[list]).has(id)) {
                setFilter(list)(NO_FILTER);
              }
              // Nor would one in a section the user closed: that section opens.
              const finding = report?.findings.find((f) => f.id === id);
              if (finding !== undefined) {
                openFold(list, sectionOf(finding));
              }
              setSelectedId(id);
              setView(list);
            }}
          />
        );
      case 'quarantine':
        return <QuarantinePage />;
      case 'history':
        return <HistoryPage />;
      case 'settings':
        return (
          <SettingsPage
            settings={settings}
            info={info}
            fullDiskAccess={fullDiskAccess}
            exclusions={exclusions}
            onPreview={previewSettings}
            onSave={saveSettings}
            onUnexclude={unexclude}
          />
        );
    }
  };

  return (
    <div className="app">
      <Sidebar
        view={view}
        onSelect={setView}
        report={report}
        disk={disk}
        held={held}
        retentionDays={settings.retentionDays}
        onOpenTrash={() => { void window.macCleaner.openTrash(); }}
        thresholdDays={settings.unusedAfterDays}
      />
      {/* Only the pages show item dates. */}
      <DateFormContext.Provider value={dateForm}>{page()}</DateFormContext.Provider>
      <div data-testid="app-ready" hidden />
      {report !== null && <div data-testid="scan-done" hidden />}
      {alert !== null && (
        <div className="banner warn app-alert" role="alert">
          <Icon name="review" />
          <div className="grow">{alert}</div>
          <button type="button" className="btn sm" onClick={() => { setAlert(null); }}>Dismiss</button>
        </div>
      )}
      {hiddenNotice !== null && alert === null && (
        <div className="banner info app-alert" role="status" data-testid="hidden-notice">
          <Icon name="info" />
          <div className="grow">
            {hiddenNotice.kind === 'rule'
              ? 'Nothing this rule finds will be suggested again.'
              : 'It will not be suggested again.'}
            {' Settings lists everything you hid.'}
          </div>
          <button type="button" className="btn sm" onClick={() => { unexclude(hiddenNotice); }} data-testid="hidden-undo">Undo</button>
          <button type="button" className="btn sm" onClick={dismissNotice}>Dismiss</button>
        </div>
      )}
      {appDialog !== null && (
        <RemoveAppDialog
          app={appDialog}
          sharedWithCopy={appDialog.bundleId !== null
            && (report?.apps ?? []).some((a) => a.id !== appDialog.id && a.bundleId === appDialog.bundleId)}
          settings={settings}
          onClose={() => { setAppDialog(null); }}
          onDone={(id) => { markRemoved([id]); }}
          onReveal={reveal}
        />
      )}
      {dialog !== null && (
        <RemovalDialog
          list={dialog.list}
          mode={dialog.mode}
          command={dialog.command}
          findings={dialog.findings}
          settings={settings}
          onClose={() => { setDialog(null); }}
          onDone={markRemoved}
          onSkipped={markSkipped}
          onRestored={markRestored}
        />
      )}
    </div>
  );
}
