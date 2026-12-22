import { useEffect, useState } from 'react';
import type { JSX } from 'react';

import type { HistoryEntryView } from '../../../shared/api.ts';
import { hasActivity, StatsBand } from '../components/StatsBand.tsx';
import { useCleanupStats } from '../hooks/useCleanupStats.ts';
import { bunch, commonFolder, insideLabel } from '../model/bunch.ts';
import type { Bunch } from '../model/bunch.ts';
import { formatBytes, formatWhen } from '../model/format.ts';
import { countOf } from '../model/nouns.ts';

const EVENT_LABEL: Record<string, string> = {
  request: 'Confirmed',
  quarantine: 'To quarantine',
  trash: 'To the Trash',
  command: 'Tool command',
  restore: 'Restored',
  // Written only by versions before specs/20261219-235718-restore-safety/.
  replaced: 'Moved aside on restore',
  purge: 'Deleted for good',
  skip: 'Skipped',
  error: 'Problem',
  abort: 'Stopped',
};

/** Neighbouring log lines of one action on one group (a project's folders) become one entry. */
function historyEntries(entries: readonly HistoryEntryView[]): Bunch<HistoryEntryView>[] {
  return bunch(
    entries,
    (e) => (e.group === null ? null : `${e.event}|${e.runId ?? ''}|${e.group.id}`),
    (e) => e.group,
    { adjacent: true },
  );
}

export function HistoryPage(): JSX.Element {
  const [entries, setEntries] = useState<HistoryEntryView[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const stats = useCleanupStats();
  useEffect(() => {
    void window.macCleaner.history().then(setEntries).catch((error: unknown) => {
      setLoadError(`History could not be read: ${String(error)}`);
    });
  }, []);
  return (
    <main className="main">
      <header className="toolbar">
        <div>
          <h1>History</h1>
          <p className="sub">Every confirmation, move, restore and deletion, newest first. Stored in ~/Library/Logs/MacCleaner/actions.jsonl.</p>
        </div>
      </header>
      <div className="content">
        {stats !== null && hasActivity(stats) && <StatsBand stats={stats} />}
        {loadError !== null && <p className="error" role="alert">{loadError}</p>}
        {entries === null && loadError === null && <p className="muted">Loading…</p>}
        {entries?.length === 0 && <p className="muted">Nothing has been removed yet.</p>}
        {entries !== null && entries.length > 0 && (
          <ul className="mini-list history">
            {historyEntries(entries).map((entry) => {
              const e = entry.members[0];
              if (e === undefined) {
                return null;
              }
              const sizes = entry.members.map((m) => m.bytes).filter((b) => b !== null);
              const bytes = sizes.length === 0 ? null : sizes.reduce((sum, b) => sum + b, 0);
              const chip = (
                <span className={e.event === 'purge' ? 'chip danger' : e.event === 'error' ? 'chip review' : 'chip plain'}>
                  {EVENT_LABEL[e.event] ?? e.event}
                  {e.source === 'cli' ? ' · command line' : ''}
                </span>
              );
              const gains = entry.members.map((m) => m.freeGain).filter((g) => g !== null);
              const gain = gains.length === 0
                ? null
                : <span className="muted small num">{` · macOS: +${formatBytes(Math.max(0, gains.reduce((sum, g) => sum + g, 0)))} free`}</span>;
              if (entry.group !== null) {
                // One action on a project's folders: one line, the folders listed when opened.
                const base = commonFolder(entry.members.map((m) => m.path ?? ''));
                return (
                  <li key={entry.key} className="bunch">
                    <span className="num muted when">{formatWhen(e.at)}</span>
                    {chip}
                    <details className="grow">
                      <summary>
                        {`${entry.group.title} · ${countOf(entry.members.length, entry.group.noun)}`}
                        {base !== undefined && <span className="mono muted">{` ${base}`}</span>}
                        {gain}
                      </summary>
                      <ul className="members">
                        {entry.members.map((m, index) => (
                          <li key={`${m.at}-${String(index)}`}>
                            <span className="grow mono">{m.path === null ? '' : insideLabel(base, m.path)}</span>
                            <span className="num">{m.bytes === null ? '' : formatBytes(m.bytes)}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                    <span className="num">{bytes === null ? '' : formatBytes(bytes)}</span>
                  </li>
                );
              }
              return (
                <li key={entry.key}>
                  <span className="num muted when">{formatWhen(e.at)}</span>
                  {chip}
                  <span className="grow">
                    {e.path !== null && <span className="mono">{e.path}</span>}
                    {e.reason !== null && <span className="muted small">{` ${e.reason}`}</span>}
                    {gain}
                  </span>
                  <span className="num">{e.bytes === null ? '' : formatBytes(e.bytes)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </main>
  );
}
