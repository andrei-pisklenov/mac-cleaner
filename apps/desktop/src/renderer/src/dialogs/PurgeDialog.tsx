import { useState } from 'react';
import type { JSX } from 'react';

import { CONFIRM_WORD } from '../../../shared/confirm.ts';
import { Icon } from '../components/icons.tsx';
import { ProgressBar } from '../components/ProgressBar.tsx';
import { useRemovalProgress } from '../hooks/useRemovalProgress.ts';
import { bunch } from '../model/bunch.ts';
import { formatBytes, plural } from '../model/format.ts';
import { countOf } from '../model/nouns.ts';
import { byRun, bytesOf, rowCount } from '../model/quarantine.ts';
import { purgeHeading } from '../model/removalResult.ts';
import type { Choice } from '../model/quarantine.ts';
import { Modal } from './Modal.tsx';
import { TypeToConfirm } from './TypeToConfirm.tsx';

/** done: `rows` as the confirmation counted them, `purged` folders and files as the main process counts them. */
type PurgeStep = { kind: 'confirm' } | { kind: 'working' } | { kind: 'done'; rows: number; purged: number; skipped: string[] };

export function PurgeDialog({ chosen, onClose, onDone }: {
  chosen: readonly Choice[];
  onClose: () => void;
  /** Called when the dialog closes after deleting. */
  onDone: () => void;
}): JSX.Element {
  const [step, setStep] = useState<PurgeStep>({ kind: 'confirm' });
  const [typed, setTyped] = useState('');
  const progress = useRemovalProgress(step.kind === 'working');
  const total = bytesOf(chosen);
  const review = chosen.filter((c) => c.item.list === 'review').length;
  const partly = chosen.filter((c) => c.item.state === 'purge-incomplete').length;
  const rows = rowCount(chosen);
  const items = plural(rows, 'item', 'items');
  const lines = bunch(chosen, (c) => (c.item.group === null ? null : `${c.runId}|${c.item.group.id}`), (c) => c.item.group);

  const run = (): void => {
    setStep({ kind: 'working' });
    void window.macCleaner.purge(byRun(chosen), typed).then((r) => {
      setStep({ kind: 'done', rows, purged: r.purged, skipped: r.skipped });
    }).catch((error: unknown) => {
      setStep({ kind: 'done', rows, purged: 0, skipped: [`The app could not finish: ${String(error)}. Check History.`] });
    });
  };

  return (
    <Modal labelledBy="purge-title" step={step.kind} onEscape={step.kind === 'working' ? null : step.kind === 'done' ? onDone : onClose}>
      {step.kind === 'confirm' && (
        <>
          <h2 id="purge-title">{`Delete ${items} for good?`}</h2>
          <p className="muted num">
            {`${formatBytes(total)}${partly > 0 ? ` and the rest of ${plural(partly, 'partly deleted item', 'partly deleted items')}` : ''}${review > 0 ? ` · ${plural(review, 'item', 'items')} needed review` : ''}`}
          </p>
          <ul className="mini-list">
            {lines.map((line) => {
              const c = line.members[0];
              if (c === undefined) {
                return null;
              }
              return line.group === null
                ? (
                    <li key={line.key}>
                      <span className="grow">{c.item.title}</span>
                      <span className="num strong">{c.item.state === 'moved' ? formatBytes(c.item.bytes) : 'Partly deleted'}</span>
                    </li>
                  )
                : (
                    <li key={line.key}>
                      <span className="grow">{`${line.group.title} · ${countOf(line.members.length, line.group.noun)}`}</span>
                      <span className="num strong">{formatBytes(bytesOf(line.members))}</span>
                    </li>
                  );
            })}
          </ul>
          <div className="banner danger">
            <Icon name="review" />
            <div>
              <strong>Deleted for good.</strong>
              {' The space returns now, and nothing can be restored afterwards. Restore keeps a way back.'}
            </div>
          </div>
          <TypeToConfirm value={typed} onChange={setTyped} testId="purge-typed" />
          <div className="dialog-foot">
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button
              type="button"
              className="btn danger"
              disabled={typed !== CONFIRM_WORD || chosen.length === 0}
              onClick={run}
              data-testid="confirm-purge"
            >
              {`Delete for good: ${formatBytes(total)}`}
            </button>
          </div>
        </>
      )}
      {step.kind === 'working' && (
        <div className="working">
          <h2 id="purge-title">Deleting…</h2>
          <p className="muted">Large folders take a while. Keep the app open until it is done.</p>
          <ProgressBar progress={progress} idle="Starting…" />
        </div>
      )}
      {step.kind === 'done' && (
        <>
          <h2 id="purge-title">{purgeHeading(step.rows, step.purged, step.skipped.length)}</h2>
          {step.skipped.length > 0 && (
            <div className="banner warn">
              <Icon name="review" />
              <div>{step.skipped.map((s, index) => <div key={`${String(index)}:${s}`}>{s}</div>)}</div>
            </div>
          )}
          <div className="dialog-foot">
            <span className="grow" />
            <button type="button" className="btn primary" onClick={onDone} data-testid="purge-done">Done</button>
          </div>
        </>
      )}
    </Modal>
  );
}
