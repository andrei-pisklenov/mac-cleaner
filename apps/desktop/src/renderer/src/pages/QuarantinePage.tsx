import { useCallback, useEffect, useState } from 'react';
import type { JSX } from 'react';

import type { QuarantineItemView, QuarantineView, RestorePreviewView } from '../../../shared/api.ts';
import { Icon } from '../components/icons.tsx';
import { MasterCheckbox } from '../components/MasterCheckbox.tsx';
import { PickRow } from '../components/PickRow.tsx';
import { ProgressBar } from '../components/ProgressBar.tsx';
import { Modal } from '../dialogs/Modal.tsx';
import { ProtectedRestoreQuestion, restoreAfter } from '../dialogs/ProtectedRestore.tsx';
import type { RestoreChoice } from '../dialogs/ProtectedRestore.tsx';
import { PurgeDialog } from '../dialogs/PurgeDialog.tsx';
import { bunch, insideLabel } from '../model/bunch.ts';
import type { Bunch } from '../model/bunch.ts';
import { formatBytes, formatDate, formatNumber, formatWhen, plural } from '../model/format.ts';
import { countOf } from '../model/nouns.ts';
import { PROTECTED_ITEM_LINE, protectedRunNote } from '../model/protectedNote.ts';
import { bulkChoices, byRun, bytesOf, choiceKey, choicesOf, rowCount } from '../model/quarantine.ts';
import { countedText } from '../model/removalResult.ts';
import type { Choice } from '../model/quarantine.ts';
import { setAll, toggle } from '../model/selection.ts';

const STATE_LABEL: Record<QuarantineItemView['state'], { label: string; className: string }> = {
  'moved': { label: 'In quarantine', className: 'chip plain' },
  'restored': { label: 'Restored', className: 'chip safe' },
  'purged': { label: 'Deleted', className: 'chip plain' },
  'purge-incomplete': { label: 'Partly deleted', className: 'chip review' },
  'failed': { label: 'Not moved', className: 'chip review' },
  'pending': { label: 'Not moved', className: 'chip review' },
};

function stateChip(state: QuarantineItemView['state']): JSX.Element {
  return <span className={STATE_LABEL[state].className}>{STATE_LABEL[state].label}</span>;
}

/**
 * Still held here and from a place macOS privacy protection guards: other programs can read it
 * here. Restored, deleted and partly deleted items are not counted.
 */
function readableHere(item: QuarantineItemView): boolean {
  return item.privacyProtected && item.state === 'moved';
}

/** "5 in quarantine · 2 restored" when the folders of a group are in different states. */
function mixedStates(items: readonly QuarantineItemView[]): string {
  const counts = new Map<string, number>();
  for (const item of items) {
    const label = STATE_LABEL[item.state].label;
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts.entries()].map(([label, n]) => `${formatNumber(n)} ${label.toLowerCase()}`).join(' · ');
}

/**
 * A project's folders in one run: one row whose tick box ticks every folder that can be ticked
 * (half-ticked when only some are); opened, each folder has its own tick box.
 */
function QuarantineGroup({ entry, runId, keys, bulkKeys, checked, busy, onChecked }: {
  entry: Bunch<QuarantineItemView>;
  runId: string;
  /** Keys of the run's items that can be ticked. */
  keys: ReadonlySet<string>;
  /** Keys of those a group tick covers (bulkChoices). */
  bulkKeys: ReadonlySet<string>;
  checked: ReadonlySet<string>;
  busy: boolean;
  onChecked: (next: Set<string>) => void;
}): JSX.Element {
  const { members } = entry;
  const title = entry.group?.title ?? '';
  const states = new Set(members.map((m) => m.state));
  const keyOf = (m: QuarantineItemView): string => choiceKey(runId, m.n);
  const tickable = members.map(keyOf).filter((k) => bulkKeys.has(k));
  const on = tickable.filter((k) => checked.has(k)).length;
  return (
    <li className={`bunch${on > 0 ? ' on' : ''}`}>
      {tickable.length > 0
        ? (
            <MasterCheckbox
              total={tickable.length}
              checked={on}
              disabled={busy}
              label={`${title}, ${countOf(members.length, entry.group?.noun)}`}
              onChange={(next) => { onChecked(setAll(checked, tickable, next)); }}
            />
          )
        : <span className="cb-space" />}
      <details className="grow">
        <summary>
          <strong>{`${title} · ${countOf(members.length, entry.group?.noun)}`}</strong>
          <br />
          <span className="mono muted">{entry.group?.displayPath}</span>
          {states.size > 1 && <><br /><span className="small muted">{mixedStates(members)}</span></>}
        </summary>
        <ul className="members">
          {members.map((m) => {
            const key = keyOf(m);
            return (
              <li key={m.n} className="pick">
                <PickRow>
                  {keys.has(key)
                    ? (
                        <input
                          type="checkbox"
                          className="cb"
                          checked={checked.has(key)}
                          disabled={busy}
                          aria-label={`Select ${insideLabel(entry.group?.displayPath, m.displayPath)}`}
                          onChange={() => { onChecked(toggle(checked, key)); }}
                        />
                      )
                    : <span className="cb-space" />}
                  <span className="grow">
                    <span className="mono">{insideLabel(entry.group?.displayPath, m.displayPath)}</span>
                    {readableHere(m) && <><br /><span className="small warn-text" data-testid="protected-item">{PROTECTED_ITEM_LINE}</span></>}
                  </span>
                  <span className="num">{formatBytes(m.bytes)}</span>
                  {states.size > 1 && stateChip(m.state)}
                  {m.reason !== null && <span className="small muted">{m.reason}</span>}
                </PickRow>
              </li>
            );
          })}
        </ul>
      </details>
      <span className="num strong">{formatBytes(members.reduce((sum, m) => sum + m.bytes, 0))}</span>
      {states.size === 1 && members[0] !== undefined ? stateChip(members[0].state) : <span className="chip review">Mixed</span>}
    </li>
  );
}

export function QuarantinePage(): JSX.Element {
  const [now] = useState(() => Date.now());
  const [data, setData] = useState<QuarantineView | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  /** Runs whose items show; every run starts closed each time the page is shown. */
  const [open, setOpen] = useState<Set<string>>(new Set());
  /** The items the open purge dialog deletes, fixed when it opens; null while it is closed. */
  const [purging, setPurging] = useState<Choice[] | null>(null);
  const [restoring, setRestoring] = useState(false);
  /** The question about items going back into protected places, while it waits for the user. */
  const [asking, setAsking] = useState<{
    preview: RestorePreviewView;
    answer: (choice: RestoreChoice) => void;
  } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  /** Why the list could not be read, shown in place of "Loading…" or above the last list read. */
  const [loadError, setLoadError] = useState<string | null>(null);
  const reload = useCallback((): Promise<void> => window.macCleaner.quarantine().then((next) => {
    setData(next);
    setLoadError(null);
    // Keep only ticks of items that can still be ticked.
    const still = new Set(next.runs.flatMap(choicesOf).map((c) => c.key));
    setChecked((current) => new Set([...current].filter((k) => still.has(k))));
    // Runs that were open stay open; runs that are gone are dropped.
    const runIds = new Set(next.runs.map((r) => r.runId));
    setOpen((current) => new Set([...current].filter((id) => runIds.has(id))));
  }), []);
  const failed = useCallback((error: unknown): void => {
    setLoadError(`Quarantine could not be read: ${String(error)}`);
  }, []);
  useEffect(() => {
    void reload().catch(failed);
  }, [reload, failed]);

  const all = data?.runs.flatMap(choicesOf) ?? [];
  const chosen = all.filter((c) => checked.has(c.key));
  // What Select all covers: every choice but the "replaced on restore" entries.
  const bulk = bulkChoices(all);
  // Beside the select-all box and its accessible name, so both say the same (WCAG 2.5.3).
  const selectAllText = `Select all · ${plural(rowCount(bulk), 'item', 'items')}`;
  const restorable = chosen.filter((c) => c.item.state === 'moved');
  const busy = restoring || purging !== null;

  const restore = async (): Promise<void> => {
    setRestoring(true);
    let restored = 0;
    const skipped: string[] = [];
    try {
      for (const run of byRun(restorable)) {
        // Core decides which items go back into a protected place; the user sees their paths first.
        const preview = await window.macCleaner.restorePreview(run.runId, run.items);
        const choice = preview.asking.length === 0
          ? 'all'
          : await new Promise<RestoreChoice>((answer) => { setAsking({ preview, answer }); });
        setAsking(null);
        const r = await restoreAfter(run.runId, run.items, preview, choice);
        if (r === null) {
          skipped.push(`${plural(run.items.length, 'item stays', 'items stay')} in Quarantine: you cancelled`);
          continue;
        }
        restored += r.restored;
        skipped.push(...r.skipped);
      }
    } catch (error: unknown) {
      skipped.push(`The app could not finish: ${String(error)}`);
    }
    const partly = chosen.length - restorable.length;
    if (partly > 0) {
      skipped.push(`${plural(partly, 'partly deleted item stays', 'partly deleted items stay')}: they cannot be restored as a whole`);
    }
    const rows = rowCount(restorable);
    setNote(`${countedText(rows, restored, skipped.length === 0)} restored${skipped.length > 0 ? `; ${skipped.join('; ')}` : ''}`);
    // The buttons come back only with the new list, so nothing acts on the old rows.
    await reload().catch(failed);
    setRestoring(false);
  };

  return (
    <main className="main">
      <header className="toolbar">
        <div>
          <h1>Quarantine</h1>
          <p className="sub">Removed items wait here. Tick the ones to restore, or delete them for good to get the space back.</p>
        </div>
      </header>
      <div className="content">
        {note !== null && <div className="banner info" data-testid="quarantine-note"><Icon name="info" /><div>{note}</div></div>}
        {loadError !== null && <p className="error" role="alert">{loadError}</p>}
        {data === null && loadError === null && <p className="muted">Loading…</p>}
        {data !== null && data.runs.length === 0 && <p className="muted">Quarantine is empty.</p>}
        {data !== null && data.runs.length > 0 && (
          <p className="muted num">
            {`${formatBytes(data.heldBytes)} held · Safe items are deleted for good at the first start of the app after their time is up; items that needed review wait for you`}
          </p>
        )}
        {bulk.length > 0 && (
          <div className="card-head">
            <label className="check">
              <MasterCheckbox
                total={bulk.length}
                checked={bulk.filter((c) => checked.has(c.key)).length}
                disabled={busy}
                name={selectAllText}
                testId="select-all"
                onChange={(on) => { setChecked(setAll(checked, bulk.map((c) => c.key), on)); }}
              />
              {selectAllText}
            </label>
          </div>
        )}
        {data?.runs.map((run) => {
          const expired = Date.parse(run.purgeAfter) <= now;
          const waitingReview = expired && run.items.some((i) => i.state === 'moved' && i.list === 'review');
          const protectedNote = protectedRunNote(run.items.filter(readableHere).length);
          const choices = choicesOf(run);
          const keys = new Set(choices.map((c) => c.key));
          const runBulk = bulkChoices(choices);
          const bulkKeys = new Set(runBulk.map((c) => c.key));
          // Folders of one project, recorded with their group (runs before groups have none).
          const entries = bunch(run.items, (i) => i.group?.id ?? null, (i) => i.group);
          const isOpen = open.has(run.runId);
          const listId = `run-items-${run.runId}`;
          const ticked = choices.filter((c) => checked.has(c.key));
          // A closed run says how many of its items are ticked; an open one shows the ticks themselves.
          const selected = !isOpen && ticked.length > 0 ? ` · ${formatNumber(rowCount(ticked))} selected` : '';
          return (
            <section key={run.runId} className="card run" data-testid="quarantine-run">
              <div className="card-head">
                {runBulk.length > 0
                  ? (
                      <MasterCheckbox
                        total={runBulk.length}
                        checked={runBulk.filter((c) => checked.has(c.key)).length}
                        disabled={busy}
                        label={`the items of the cleanup of ${formatWhen(run.createdAt)}`}
                        onChange={(on) => { setChecked(setAll(checked, runBulk.map((c) => c.key), on)); }}
                      />
                    )
                  : <span className="cb-space" />}
                {/* The tick box stays outside the button, so ticking a run never opens or closes it. */}
                <button
                  type="button"
                  className="run-toggle grow"
                  aria-expanded={isOpen}
                  aria-controls={isOpen ? listId : undefined}
                  onClick={() => { setOpen((current) => toggle(current, run.runId)); }}
                  data-testid="quarantine-run-toggle"
                >
                  <span className="chev"><Icon name="chevron" /></span>
                  <span className="grow">
                    <span className="card-title">{`${formatWhen(run.createdAt)} · ${plural(entries.length, 'item', 'items')}${selected}`}</span>
                    <span className="muted small">
                      {run.heldBytes === 0
                        ? 'Nothing held'
                        : run.items.some((i) => i.state === 'moved' && i.list === 'safe')
                          ? `${formatBytes(run.heldBytes)} held · Safe items deleted at the first start after ${formatDate(run.purgeAfter)}`
                          : `${formatBytes(run.heldBytes)} held · waits for you; never deleted automatically`}
                    </span>
                  </span>
                </button>
              </div>
              {waitingReview && (
                <div className="banner warn small">
                  <Icon name="review" />
                  <div>
                    Its time is up, but it holds items that needed review. They are deleted only when you confirm.
                  </div>
                </div>
              )}
              {protectedNote !== null && (
                <div className="banner warn small" data-testid="protected-run">
                  <Icon name="review" />
                  <div>{protectedNote}</div>
                </div>
              )}
              {isOpen && (
                <ul className="mini-list" id={listId}>
                  {entries.map((entry) => {
                    const item = entry.members[0];
                    if (entry.group !== null || item === undefined) {
                      return (
                        <QuarantineGroup
                          key={entry.key}
                          entry={entry}
                          runId={run.runId}
                          keys={keys}
                          bulkKeys={bulkKeys}
                          checked={checked}
                          busy={busy}
                          onChecked={setChecked}
                        />
                      );
                    }
                    const key = choiceKey(run.runId, item.n);
                    return (
                      <li key={entry.key} className={checked.has(key) ? 'pick on' : 'pick'}>
                        <PickRow>
                          {keys.has(key)
                            ? (
                                <input
                                  type="checkbox"
                                  className="cb"
                                  checked={checked.has(key)}
                                  disabled={busy}
                                  aria-label={`Select ${item.title}`}
                                  onChange={() => { setChecked(toggle(checked, key)); }}
                                  data-testid="quarantine-item"
                                />
                              )
                            : <span className="cb-space" />}
                          <span className="grow">
                            <strong>{item.title}</strong>
                            <br />
                            <span className="mono muted">{item.displayPath}</span>
                            {readableHere(item) && <><br /><span className="small warn-text" data-testid="protected-item">{PROTECTED_ITEM_LINE}</span></>}
                            {item.reason !== null && <><br /><span className="small muted">{item.reason}</span></>}
                          </span>
                          <span className="num strong">{formatBytes(item.bytes)}</span>
                          {stateChip(item.state)}
                        </PickRow>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
        {data !== null && data.unrecorded.length > 0 && (
          <p className="muted small">{`Folders in quarantine without a readable record (never deleted automatically): ${data.unrecorded.join(', ')}`}</p>
        )}
      </div>
      {all.length > 0 && (
        <footer className="abar">
          <span className="num">
            <strong>{`${plural(rowCount(chosen), 'item', 'items')} selected · ${formatBytes(bytesOf(chosen))}`}</strong>
            {` of ${formatBytes(bytesOf(all))}`}
          </span>
          <span className="grow" />
          {restoring && <ProgressBar progress={null} idle="Restoring…" />}
          <button
            type="button"
            className="btn danger-text"
            disabled={chosen.length === 0 || busy}
            onClick={() => { setPurging(chosen); }}
            data-testid="purge-selected"
          >
            Delete for good…
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={restorable.length === 0 || busy}
            onClick={() => { void restore(); }}
            data-testid="restore-selected"
          >
            Restore
          </button>
        </footer>
      )}
      {asking !== null && (
        <Modal labelledBy="protected-restore-title" step="ask" onEscape={() => { asking.answer('cancel'); }}>
          <ProtectedRestoreQuestion
            titleId="protected-restore-title"
            asking={asking.preview.asking}
            others={asking.preview.others.length}
            onChoice={asking.answer}
          />
        </Modal>
      )}
      {purging !== null && (
        <PurgeDialog
          chosen={purging}
          onClose={() => { setPurging(null); }}
          onDone={() => {
            setChecked(new Set());
            setNote(null);
            void reload().catch(failed).finally(() => {
              setPurging(null);
            });
          }}
        />
      )}
    </main>
  );
}
