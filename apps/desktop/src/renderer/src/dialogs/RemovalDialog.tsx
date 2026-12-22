import { useState } from 'react';
import type { JSX } from 'react';

import type { FindingView, RemovalMode, RemovalResultView, RestorePreviewView, SettingsView } from '../../../shared/api.ts';
import { CONFIRM_WORD } from '../../../shared/confirm.ts';
import { Icon } from '../components/icons.tsx';
import { MasterCheckbox } from '../components/MasterCheckbox.tsx';
import { ProgressBar } from '../components/ProgressBar.tsx';
import { useRemovalProgress } from '../hooks/useRemovalProgress.ts';
import { ackCount, acknowledgedEntries } from '../model/acknowledge.ts';
import { bunch } from '../model/bunch.ts';
import { MODE_LABEL } from '../model/findings.ts';
import { formatBytes, formatNumber, plural } from '../model/format.ts';
import { entriesOf, entryNoun, memberIds } from '../model/groups.ts';
import { countOf, pathsLabel } from '../model/nouns.ts';
import { protectedItemsNote } from '../model/protectedNote.ts';
import { countedText, FAILED_NOTE, resultHeading, stayNotes } from '../model/removalResult.ts';
import type { StayNote } from '../model/removalResult.ts';
import { setAll } from '../model/selection.ts';
import { warningGroups } from '../model/warningGroups.ts';
import { Modal } from './Modal.tsx';
import { ProtectedRestoreQuestion, restoreAfter } from './ProtectedRestore.tsx';
import type { RestoreChoice } from './ProtectedRestore.tsx';
import { TypeToConfirm } from './TypeToConfirm.tsx';
import { WarningGroups } from './WarningGroups.tsx';

type Step =
  | { kind: 'review' }
  | { kind: 'acknowledge' }
  | { kind: 'type' }
  | { kind: 'working' }
  /** Undo puts back what this run moved to quarantine. */
  | { kind: 'restoring' }
  | { kind: 'ask'; runId: string; items: number; preview: RestorePreviewView; result: RemovalResultView }
  | { kind: 'done'; result: RemovalResultView }
  /** restored: folders and files put back; items: the same counted as the lists count them. */
  | { kind: 'undone'; restored: number; items: number; skipped: string[] };

/**
 * Confirms the action the user chose in the list. Safe items: one screen; deleting for good also
 * needs a tick. Needs review items: tick the warnings of the items to move (one by one, a warning's
 * group at once, or all with the box above them), then type "delete"; only the ticked items go on,
 * the rest stay in their list, still selected. A tool command: one item on its own, with a tick.
 * The main process checks all of this again; this dialog only asks.
 * Findings of one group (a project's node_modules folders) are one item with one tick, which
 * acknowledges every folder in it; the row opens for each folder's path.
 */
export function RemovalDialog({ list, mode, command, findings, settings, onClose, onDone, onSkipped, onRestored }: {
  list: 'safe' | 'review';
  /** The button the user pressed. */
  mode: RemovalMode;
  /** True for one tool-command item (Docker build cache): the tool deletes it for good. */
  command: boolean;
  findings: FindingView[];
  settings: SettingsView;
  onClose: () => void;
  /** Called with the IDs that left their place, so the lists can drop them. */
  onDone: (removedIds: string[]) => void;
  /** Called with the note of each item that stayed in the list (skipped, or not finished), so its row can say so. */
  onSkipped: (notes: Map<string, StayNote>) => void;
  /** Called after Undo put everything back, so the lists can show the items again. */
  onRestored: (ids: string[]) => void;
}): JSX.Element {
  const [step, setStep] = useState<Step>({ kind: list === 'safe' || command ? 'review' : 'acknowledge' });
  const [acknowledged, setAcknowledged] = useState<Set<string>>(new Set());
  const [typed, setTyped] = useState('');
  const [final, setFinal] = useState(false);
  const all = entriesOf(findings);
  const ticked = acknowledgedEntries(all, acknowledged);
  // Shown beside the tick-all box and its accessible name, so both say the same (WCAG 2.5.3).
  const tickAllText = `Tick all ${formatNumber(all.length)}: I have read every warning`;
  // Needs review items: only the ticked ones go on; until one is ticked, step 1 counts them all.
  const entries = list === 'review' && !command && ticked.length > 0 ? ticked : all;
  const chosen = entries.flatMap((e) => e.members);
  const chosenIds = new Set(chosen.map((f) => f.id));
  const total = chosen.reduce((sum, f) => sum + f.bytes, 0);
  const folders = entries.length === chosen.length ? '' : ` in ${pathsLabel(entries.map((e) => ({ size: e.members.length, noun: entryNoun(e) })))}`;
  const permanent = command || mode === 'permanent';
  const where = mode === 'trash' ? 'the Trash' : 'quarantine';
  const toolCommand = findings[0]?.toolCommand ?? 'the tool’s command';
  const progress = useRemovalProgress(step.kind === 'working');
  // Only quarantine takes away the protection macOS gives these items' places (not the Trash, and
  // nothing is left to read after deleting for good).
  const protectedNote = mode === 'quarantine' && !command
    ? protectedItemsNote(entries.filter((e) => e.members.some((f) => f.privacyProtected)).map((e) => e.title))
    : null;

  const run = (): void => {
    setStep({ kind: 'working' });
    void window.macCleaner.remove({
      // Project by project, so the journal and History keep each project's folders together.
      findingIds: memberIds(entries),
      mode,
      ...(command ? { runCommands: findings.map((f) => f.id) } : {}),
      ...(permanent ? { irreversible: final } : {}),
      ...(list === 'review' ? { confirmation: { typed, acknowledged: [...acknowledged].filter((id) => chosenIds.has(id)) } } : {}),
    }).then((result) => {
      setStep({ kind: 'done', result });
      onDone(result.items.filter((i) => i.status !== 'skipped' && i.status !== 'failed').map((i) => i.findingId));
      onSkipped(stayNotes(result));
    }).catch((error: unknown) => {
      // Never leave the dialog on "Working…": show what is known and where to look.
      setStep({ kind: 'done', result: { runId: null, aborted: `The app could not finish: ${String(error)}. Check Quarantine and History.`, items: [] } });
    });
  };

  // The typed word confirms the items step 2 shows; changed ticks need it typed again.
  const back = (): void => {
    setTyped('');
    setStep({ kind: 'acknowledge' });
  };

  const undo = (runId: string, result: RemovalResultView): void => {
    const groupOf = new Map(chosen.map((f) => [f.id, f.group?.id ?? f.id]));
    const items = new Set(result.items.filter((i) => i.status === 'moved').map((i) => groupOf.get(i.findingId) ?? i.findingId)).size;
    setStep({ kind: 'restoring' });
    // Core decides which items go back into a protected place; the user sees their paths first.
    void window.macCleaner.restorePreview(runId).then((preview) => {
      if (preview.asking.length > 0) {
        setStep({ kind: 'ask', runId, items, preview, result });
        return;
      }
      finishUndo(runId, items, preview, 'all');
    }).catch((error: unknown) => {
      setStep({ kind: 'undone', restored: 0, items: 0, skipped: [`The app could not finish: ${String(error)}. Check Quarantine.`] });
    });
  };

  const finishUndo = (runId: string, items: number, preview: RestorePreviewView, choice: RestoreChoice): void => {
    setStep({ kind: 'restoring' });
    void restoreAfter(runId, undefined, preview, choice).then((r) => {
      if (r === null) {
        return;
      }
      setStep({ kind: 'undone', restored: r.restored, items, skipped: r.skipped });
      if (r.skipped.length === 0) {
        onRestored(chosen.map((f) => f.id));
      }
    }).catch((error: unknown) => {
      setStep({ kind: 'undone', restored: 0, items: 0, skipped: [`The app could not finish: ${String(error)}. Check Quarantine.`] });
    });
  };

  /** Cancel in the question: back to the result, nothing restored. */
  const answer = (choice: RestoreChoice): void => {
    if (step.kind !== 'ask') {
      return;
    }
    if (choice === 'cancel') {
      setStep({ kind: 'done', result: step.result });
      return;
    }
    finishUndo(step.runId, step.items, step.preview, choice);
  };

  // Items as the list counts them: one project's folders are one item.
  const items = plural(entries.length, 'item', 'items');
  const title = command
    ? `Run ${toolCommand}?`
    : mode === 'permanent' ? `Delete ${items} for good?` : `Move ${items} to ${where}?`;
  const confirmLabel = command
    ? `Run ${toolCommand}`
    : `${MODE_LABEL[mode]}: ${formatBytes(total)}`;

  return (
    <Modal
      labelledBy="removal-title"
      step={step.kind}
      onEscape={step.kind === 'working' || step.kind === 'restoring' ? null : step.kind === 'ask' ? () => { answer('cancel'); } : onClose}
    >
      {step.kind === 'ask' && (
        <ProtectedRestoreQuestion titleId="removal-title" asking={step.preview.asking} others={step.preview.others.length} onChoice={answer} />
      )}
      {step.kind === 'review' && (
        <>
          <h2 id="removal-title">{title}</h2>
          <p className="muted num">{`${formatBytes(total)}${folders} · ${command ? 'the tool is asked again right before it runs' : 'every item is checked again right before it moves'}`}</p>
          <ul className="mini-list">
            {entries.map((e) => (
              <li key={e.id}><span className="grow">{e.title}</span><span className="num strong">{formatBytes(e.bytes)}</span></li>
            ))}
          </ul>
          {command && (
            <div className="banner danger" data-testid="command-warning">
              <Icon name="review" />
              <div>
                <strong>Deleted for good by the tool.</strong>
                {' It cannot go to the Trash or quarantine, and there is no undo.'}
              </div>
            </div>
          )}
          {!command && mode === 'permanent' && (
            <div className="banner danger">
              <Icon name="review" />
              <div>
                <strong>Deleted for good.</strong>
                {' The space returns now, and nothing can be restored. Move to Trash or Move to Quarantine keep a way back.'}
              </div>
            </div>
          )}
          {mode === 'trash' && (
            <div className="banner info">
              <Icon name="quarantine" />
              <div>
                They move to the Trash. Put Back in Finder restores them; the space returns when you
                empty the Trash.
              </div>
            </div>
          )}
          {!command && mode === 'quarantine' && (
            <div className="banner info">
              <Icon name="quarantine" />
              <div>{`They move to quarantine. You can restore them for ${formatNumber(settings.retentionDays)} days; after that they are deleted. Their space returns then.`}</div>
            </div>
          )}
          <ProtectedNote note={protectedNote} />
          {permanent && (
            <label className="check">
              <input type="checkbox" checked={final} onChange={() => { setFinal(!final); }} data-testid="confirm-final" />
              I understand this cannot be undone
            </label>
          )}
          <div className="dialog-foot">
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button
              type="button"
              className={permanent ? 'btn danger' : 'btn primary'}
              disabled={permanent && !final}
              onClick={run}
              data-testid="confirm-clean"
            >
              {confirmLabel}
            </button>
          </div>
        </>
      )}

      {step.kind === 'acknowledge' && (
        <>
          <div className="steps"><span className="on" /><span />Step 1 of 2 · Check what you give up</div>
          <h2 id="removal-title">{`Move ${items} to ${where}?`}</h2>
          <p className="muted num">{`${formatBytes(total)}${folders}`}</p>
          {mode === 'trash' && <TrashWarning retentionDays={settings.retentionDays} />}
          <ProtectedNote note={protectedNote} />
          {all.length > 1 && (
            <label className="check ack-all">
              <MasterCheckbox
                total={all.length}
                checked={ticked.length}
                name={tickAllText}
                onChange={(on) => { setAcknowledged(setAll(acknowledged, memberIds(all), on)); }}
              />
              <span className="grow">{tickAllText}</span>
            </label>
          )}
          <WarningGroups groups={warningGroups(all)} acknowledged={acknowledged} onChange={setAcknowledged} />
          <div className="dialog-foot sticky">
            <span className="muted small num grow" data-testid="ack-count">{ackCount(ticked.length, all.length)}</span>
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button
              type="button"
              className="btn primary"
              disabled={ticked.length === 0}
              onClick={() => { setStep({ kind: 'type' }); }}
            >
              Continue
            </button>
          </div>
        </>
      )}

      {step.kind === 'type' && (
        <>
          <div className="steps"><span className="on" /><span className="on" />Step 2 of 2 · Confirm</div>
          <h2 id="removal-title">{`Move ${items} to ${where}?`}</h2>
          <p className="muted num">{`${formatBytes(total)}${folders}`}</p>
          {mode === 'trash'
            ? <TrashWarning retentionDays={settings.retentionDays} />
            : (
                <div className="banner info small">
                  <Icon name="quarantine" />
                  <div>{`Restorable from Quarantine for ${formatNumber(settings.retentionDays)} days. Anything that changed or is in use is skipped.`}</div>
                </div>
              )}
          <ProtectedNote note={protectedNote} />
          <TypeToConfirm value={typed} onChange={setTyped} />
          <div className="dialog-foot">
            <button type="button" className="btn plain" onClick={back}>Back</button>
            <span className="grow" />
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button type="button" className="btn primary" disabled={typed !== CONFIRM_WORD} onClick={run}>
              {`Move ${items} to ${where}`}
            </button>
          </div>
        </>
      )}

      {step.kind === 'working' && (
        <div className="working">
          <h2 id="removal-title">Working…</h2>
          <p className="muted">Checking every item again, then moving it. This can take a moment for large folders.</p>
          <ProgressBar progress={progress} idle="Starting…" />
        </div>
      )}

      {step.kind === 'restoring' && (
        <div className="working">
          <h2 id="removal-title">Restoring…</h2>
          <ProgressBar progress={null} idle="Putting everything back where it was…" />
        </div>
      )}

      {step.kind === 'done' && (
        <ResultView
          result={step.result}
          mode={mode}
          command={command}
          findings={chosen}
          onUndo={undo}
          onClose={onClose}
        />
      )}

      {step.kind === 'undone' && (
        <>
          <h2 id="removal-title">{`${countedText(step.items, step.restored, step.skipped.length === 0)} restored`}</h2>
          {step.skipped.length > 0 && <ul className="plain-list">{step.skipped.map((s, index) => <li key={`${String(index)}:${s}`}>{s}</li>)}</ul>}
          <p className="muted">Scan again to see current sizes.</p>
          <div className="dialog-foot"><button type="button" className="btn primary" onClick={onClose}>Done</button></div>
        </>
      )}
    </Modal>
  );
}

/** Items from places macOS protects going to quarantine: in quarantine, other programs can read them. */
function ProtectedNote({ note }: { note: ReturnType<typeof protectedItemsNote> }): JSX.Element | null {
  if (note === null) {
    return null;
  }
  return (
    <div className="banner warn small" data-testid="protected-note">
      <Icon name="review" />
      <div>
        <strong>{note.lead}</strong>
        {` ${note.text}`}
      </div>
    </div>
  );
}

/** Needs review items going to the Trash: the second choice, so it says what the user gives up. */
function TrashWarning({ retentionDays }: { retentionDays: number }): JSX.Element {
  return (
    <div className="banner warn small" data-testid="review-trash-warning">
      <Icon name="review" />
      <div>
        <strong>Mac Cleaner cannot follow them into the Trash.</strong>
        {` Once you empty it, they are gone for good. Move to Quarantine keeps them restorable for ${formatNumber(retentionDays)} days.`}
      </div>
    </div>
  );
}

function ResultView({ result, mode, command, findings, onUndo, onClose }: {
  result: RemovalResultView;
  mode: RemovalMode;
  command: boolean;
  findings: FindingView[];
  /** Puts back what moved to quarantine in this run. */
  onUndo: (runId: string, result: RemovalResultView) => void;
  onClose: () => void;
}): JSX.Element {
  const moved = result.items.filter((i) => i.status === 'moved');
  const trashed = result.items.filter((i) => i.status === 'trashed');
  const deleted = result.items.filter((i) => i.status === 'deleted');
  const skipped = result.items.filter((i) => i.status === 'skipped');
  // Started and stopped partway: part of it may be gone, so it is not listed as skipped.
  const failed = result.items.filter((i) => i.status === 'failed');
  const done = [...moved, ...trashed, ...deleted];
  const bytes = done.reduce((sum, i) => sum + i.bytes, 0);
  const { runId } = result;
  // Items as the lists count them: one project's folders are one item.
  const groupOf = new Map(findings.map((f) => [f.id, f.group]));
  const doneRows = bunch(
    done,
    (i) => {
      const group = groupOf.get(i.findingId);
      return group == null ? null : `${i.status}|${group.id}`;
    },
    (i) => groupOf.get(i.findingId) ?? null,
  );
  const doneFolders = doneRows.length === done.length ? '' : ` (${pathsLabel(doneRows.map((r) => ({ size: r.members.length, noun: r.group?.noun })))})`;
  return (
    <>
      <h2 id="removal-title">
        {resultHeading(result, mode, command, doneRows.length, doneFolders)}
      </h2>
      {result.aborted !== null && <div className="banner warn"><Icon name="review" /><div>{result.aborted}</div></div>}
      {bytes > 0 && (
        <p className="muted num">
          {moved.length > 0
            ? `${formatBytes(bytes)} · the space returns when quarantine is purged`
            : trashed.length > 0
              ? `${formatBytes(bytes)} · the space returns when you empty the Trash`
              : `${formatBytes(bytes)} · deleted for good`}
        </p>
      )}
      {done.length > 0 && (
        <ul className="mini-list">
          {doneRows.map((row) => {
            const i = row.members[0];
            if (i === undefined) {
              return null;
            }
            const title = row.group === null ? i.title : `${row.group.title} · ${countOf(row.members.length, row.group.noun)}`;
            return (
              <li key={row.key}>
                <Icon name="check" size={14} />
                <span className="grow">
                  {title}
                  {i.status !== 'moved' && <span className="muted small">{` · ${i.detail ?? (i.status === 'trashed' ? 'in the Trash' : 'deleted for good')}`}</span>}
                </span>
                <span className="num strong">{formatBytes(row.members.reduce((sum, m) => sum + m.bytes, 0))}</span>
              </li>
            );
          })}
        </ul>
      )}
      {failed.length > 0 && (
        <section data-testid="failed-items">
          <h3 className="small warn-text">{`${FAILED_NOTE} · ${formatNumber(failed.length)} · ${failed.length === 1 ? 'it stays' : 'they stay'} in the list`}</h3>
          <ul className="mini-list">
            {failed.map((i) => (
              <li key={i.findingId}>
                <span className="grow"><strong>{i.title}</strong><br /><span className="muted small">{i.reason}</span></span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {skipped.length > 0 && (
        <section>
          <h3 className="small muted">{`Skipped · ${formatNumber(skipped.length)} · ${skipped.length === 1 ? 'it stays' : 'they stay'} in the list`}</h3>
          <ul className="mini-list">
            {skipped.map((i) => (
              <li key={i.findingId}>
                <span className="grow"><strong>{i.title}</strong><br /><span className="muted small">{i.reason}</span></span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="dialog-foot">
        {runId !== null && moved.length > 0 && (
          <button type="button" className="btn" onClick={() => { onUndo(runId, result); }}>
            <Icon name="history" size={14} />
            Undo
          </button>
        )}
        <span className="grow" />
        <button type="button" className="btn primary" onClick={onClose}>Done</button>
      </div>
    </>
  );
}
