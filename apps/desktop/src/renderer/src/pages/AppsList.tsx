import type { JSX } from 'react';

import type { AppPartView, AppView, MatchKind, ScanReportView } from '../../../shared/api.ts';
import { SETTING_RANGES } from '../../../shared/settings.ts';
import { Icon } from '../components/icons.tsx';
import { InspectorHead } from '../components/InspectorHead.tsx';
import { ItemDate } from '../components/ItemDate.tsx';
import { ListScanState, ScanButton, ScanOutcomeLine } from '../components/ScanControls.tsx';
import { appRemovalBlock, appStatus, daysSince, lastUsedAgo, partsOf } from '../model/apps.ts';
import type { AppStatus } from '../model/apps.ts';
import { formatBytes, formatDate, formatNumber, plural } from '../model/format.ts';
import type { ScanControl } from '../model/scan.ts';
import { saveOnRelease } from '../model/slider.ts';

export type AppFilter = 'all' | 'unused' | 'unknown';

const MATCH_TEXT: Record<MatchKind, string> = {
  'app': 'The app',
  'bundle-id': 'Bundle ID',
  'known': 'Known folder',
  'jetbrains': 'IDE data',
  'name': 'Name only',
};

const STATUS_CHIP: Record<AppStatus, { label: string; className: string }> = {
  'running': { label: 'Running', className: 'chip plain' },
  'macos': { label: 'Part of macOS', className: 'chip plain' },
  'unknown': { label: 'Unknown', className: 'chip review' },
  'unused': { label: 'Unused', className: 'chip apps' },
  'in-use': { label: 'In use', className: 'chip plain' },
};

function signal(app: AppView): string {
  if (app.running === true) {
    return 'Running now';
  }
  if (app.partOfMacOS) {
    return 'Ships with macOS';
  }
  if (app.hasExtensions) {
    return 'Has extensions that can work without opening it';
  }
  if (app.origin === 'app-store') {
    return 'From the App Store';
  }
  if (app.homebrewCask !== null) {
    return `Installed with Homebrew (${app.homebrewCask})`;
  }
  return app.dataNewestChange === null ? app.displayPath : `Data last changed ${formatDate(app.dataNewestChange)}`;
}

function lastUsedLabel(app: AppView): { when: string; ago: string } {
  if (app.lastUsed === null) {
    return { when: 'Not known', ago: 'no Spotlight date' };
  }
  return { when: formatDate(app.lastUsed), ago: lastUsedAgo(app.lastUsed) };
}

function PartRow({ part, onReveal }: { part: AppPartView; onReveal: (id: string) => void }): JSX.Element {
  return (
    <li className={part.strong ? 'part' : 'part weak'}>
      <div className="part-main">
        <div>
          <strong>{part.label}</strong>
          {part.match !== 'app' && (
            <>
              {' '}
              <span className={part.strong ? 'chip apps' : 'chip review'}>{part.sharedWith === null ? MATCH_TEXT[part.match] : 'Shared'}</span>
            </>
          )}
        </div>
        <div className="mono muted">{part.displayPath}</div>
        {part.holds !== null && <div className="small" data-testid="part-holds">{part.holds}</div>}
        <div className="muted small" data-testid="part-dates">
          {'Created '}
          <ItemDate iso={part.created} label="Created" />
          {part.match !== 'app' && (
            <>
              {' · updated '}
              <ItemDate iso={part.newestChange} label="Updated" />
            </>
          )}
        </div>
        {part.sharedWith !== null && <div className="muted small">{part.sharedWith}</div>}
      </div>
      <span className="num part-size">{formatBytes(part.bytes)}</span>
      <button type="button" className="btn sm" onClick={() => { onReveal(part.id); }} aria-label={`Show ${part.displayPath} in Finder`}>
        <Icon name="folder" size={12} />
      </button>
    </li>
  );
}

function AppInspector({ app, thresholdDays, onReveal, onRemove }: {
  app: AppView;
  thresholdDays: number;
  onReveal: (id: string) => void;
  onRemove: (app: AppView) => void;
}): JSX.Element {
  const blocked = appRemovalBlock(app);
  const status = appStatus(app, thresholdDays);
  const used = lastUsedLabel(app);
  const { strong, weak, shared } = partsOf(app);
  return (
    <aside className="insp" aria-label="App details">
      <InspectorHead
        tile={{ content: app.name.charAt(0), className: 'tone-apps letter' }}
        title={app.name}
        summary={`${formatBytes(app.totalBytes)} with its data${app.version === null ? '' : ` · version ${app.version}`}`}
      />

      {status === 'unused' && (
        <div className="banner info">
          <Icon name="info" />
          <div>
            <strong>{`Not opened for ${plural(daysSince(app.lastUsed ?? ''), 'day', 'days')}`}</strong>
            <div>
              {app.dataNewestChange === null
                ? 'Its data folders show no recent change either.'
                : `Its data last changed ${formatDate(app.dataNewestChange)}.`}
            </div>
            {app.hasExtensions && (
              <div>It has extensions that can work without opening the app; check before removing it.</div>
            )}
          </div>
        </div>
      )}
      {status === 'unknown' && (
        <div className="banner warn">
          <Icon name="review" />
          <div>Spotlight has no last-use date for this app. That does not mean it is unused.</div>
        </div>
      )}

      <dl className="kv">
        <dt>Last opened</dt>
        <dd>{`${used.when} (${used.ago})`}</dd>
        {app.useCount !== null && (
          <>
            <dt>Opened</dt>
            <dd>{plural(app.useCount, 'time', 'times')}</dd>
          </>
        )}
        <dt>Bundle ID</dt>
        <dd className="mono">{app.bundleId ?? 'none'}</dd>
        <dt>Origin</dt>
        <dd>
          {app.origin === 'app-store'
            ? 'App Store'
            : app.origin === 'macos'
              ? 'macOS'
              : app.homebrewCask === null ? 'Downloaded' : `Homebrew cask ${app.homebrewCask}`}
        </dd>
      </dl>

      <section>
        <h3>{`Belongs to ${app.name} · ${formatBytes(app.appBytes + app.dataBytes)}`}</h3>
        <ul className="parts">{strong.map((part) => <PartRow key={part.id} part={part} onReveal={onReveal} />)}</ul>
      </section>
      {weak.length > 0 && (
        <section>
          <h3>{`Matched by name only · ${formatBytes(app.possibleBytes)}`}</h3>
          <p className="muted small">Probably this app’s, but only the name matches. Not counted in the total.</p>
          <ul className="parts">{weak.map((part) => <PartRow key={part.id} part={part} onReveal={onReveal} />)}</ul>
        </section>
      )}
      {shared.length > 0 && (
        <section data-testid="shared-parts">
          <h3>{`Shared with another app · ${formatBytes(shared.reduce((sum, p) => sum + p.bytes, 0))}`}</h3>
          <p className="muted small">Another app uses these folders too, so they are not counted and never removed with this app.</p>
          <ul className="parts">{shared.map((part) => <PartRow key={part.id} part={part} onReveal={onReveal} />)}</ul>
        </section>
      )}
      {blocked === null
        ? (
            <div className="insp-actions">
              <button type="button" className="btn" onClick={() => { onRemove(app); }} data-testid="remove-app">
                {`Remove ${app.name}…`}
              </button>
              <p className="muted small">
                The app goes to the Trash (or Homebrew uninstalls it); the folders you tick go to quarantine.
              </p>
            </div>
          )
        : <p className="muted small">{blocked}</p>}
    </aside>
  );
}

export function AppsList(props: {
  report: ScanReportView | null;
  /** Starts the scan from this list before the first one, or again later. */
  scan: ScanControl;
  selectedId: string | null;
  filter: AppFilter;
  thresholdDays: number;
  onSelect: (id: string) => void;
  onFilter: (filter: AppFilter) => void;
  /** While the slider moves. */
  onThreshold: (days: number) => void;
  /** When the slider is let go. */
  onThresholdSave: (days: number) => void;
  onReveal: (id: string) => void;
  onRemove: (app: AppView) => void;
}): JSX.Element {
  const { report, scan, selectedId, filter, thresholdDays, onSelect, onFilter, onReveal, onRemove } = props;
  const { onThreshold, onThresholdSave } = props;
  const apps = report?.apps ?? [];
  const unused = apps.filter((a) => appStatus(a, thresholdDays) === 'unused');
  const unknown = apps.filter((a) => appStatus(a, thresholdDays) === 'unknown');
  const shown = filter === 'unused' ? unused : filter === 'unknown' ? unknown : apps;
  const selected = shown.find((a) => a.id === selectedId) ?? shown[0] ?? null;
  const unusedBytes = unused.reduce((sum, a) => sum + a.totalBytes, 0);
  const filters: { key: AppFilter; label: string }[] = [
    { key: 'all', label: `All ${formatNumber(apps.length)}` },
    { key: 'unused', label: `Unused ${formatNumber(unused.length)}` },
    { key: 'unknown', label: `Last use unknown ${formatNumber(unknown.length)}` },
  ];

  return (
    <main className="main">
      <header className="toolbar">
        <div>
          <h1>Apps and folders</h1>
          <p className="sub">Each app with everything it keeps in your home folder. Largest first.</p>
        </div>
        <div className="grow" />
        <ScanButton scan={scan} primary={false} testId="list-scan-again" />
      </header>

      {report !== null && <ScanOutcomeLine state={scan.state} />}
      {report === null
        ? (
            <ListScanState
              scan={scan}
              title="No scan yet"
              text="A scan lists every app with everything it keeps in your home folder and when you last opened it."
            />
          )
        : (
            <>
              <div className="apps-toolbar">
                <div className="seg" role="group" aria-label="Filter">
                  {filters.map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      className={filter === f.key ? 'on' : ''}
                      aria-pressed={filter === f.key}
                      onClick={() => { onFilter(f.key); }}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <label className="slider">
                  <span>Unused after</span>
                  <input
                    type="range"
                    {...SETTING_RANGES.unusedAfterDays}
                    value={thresholdDays}
                    onChange={(e) => { onThreshold(Number(e.target.value)); }}
                    {...saveOnRelease(onThresholdSave)}
                  />
                  <span className="num">{`${formatNumber(thresholdDays)} days`}</span>
                </label>
                <span className="grow" />
                <span className="muted small num">{`${plural(unused.length, 'unused app', 'unused apps')} · ${formatBytes(unusedBytes)} with their data`}</span>
              </div>
              <div className="body">
                <section className="list" aria-label="Apps">
                  <div className="lhead apps-grid">
                    <span />
                    <span>App</span>
                    <span>Last opened</span>
                    <span>Status</span>
                    <span className="right">With data</span>
                  </div>
                  {shown.map((app) => {
                    const status = appStatus(app, thresholdDays);
                    const used = lastUsedLabel(app);
                    return (
                      <button
                        key={app.id}
                        type="button"
                        className={`row apps-grid${app.id === selected?.id ? ' on' : ''}`}
                        aria-current={app.id === selected?.id ? 'true' : undefined}
                        onClick={() => { onSelect(app.id); }}
                      >
                        <span className="tile tone-apps letter">{app.name.charAt(0)}</span>
                        <span className="row-main">
                          <span className="row-title">{app.name}</span>
                          <span className="row-note">{signal(app)}</span>
                        </span>
                        <span className="row-main">
                          <span>{used.when}</span>
                          <span className="row-note">{used.ago}</span>
                        </span>
                        <span><span className={STATUS_CHIP[status].className}>{STATUS_CHIP[status].label}</span></span>
                        <span className="row-size num">{formatBytes(app.totalBytes)}</span>
                      </button>
                    );
                  })}
                  {shown.length === 0 && <p className="muted pad">No apps match this filter.</p>}
                </section>
                {selected !== null && (
                  <AppInspector app={selected} thresholdDays={thresholdDays} onReveal={onReveal} onRemove={onRemove} />
                )}
              </div>
            </>
          )}
    </main>
  );
}
