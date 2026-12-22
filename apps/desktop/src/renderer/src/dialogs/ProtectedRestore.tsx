// Asking before a restore puts items back into folders macOS protects
// (specs/20261221-125240-restore-protected-places/ FR-012). The main process and core decide which
// items need asking (the preview); this only shows them with their exact place and passes the
// user's answer on as item numbers. Calm, as the removal dialogs are: one heading, one sentence,
// one line per item.
import type { JSX } from 'react';

import type { ProtectedRestoreView, RestorePreviewView } from '../../../shared/api.ts';
import { plural } from '../model/format.ts';
import { visibleText } from '../model/visibleText.ts';

/** all: restore every chosen item, the listed ones included; others: only the rest; cancel: nothing. */
export type RestoreChoice = 'all' | 'others' | 'cancel';

export interface RestoreOutcome { restored: number; skipped: string[] }

/** The heading: "Put 1 item back into a folder macOS protects?" */
export function askHeading(count: number): string {
  return `Put ${plural(count, 'item', 'items')} back into ${count === 1 ? 'a folder' : 'folders'} macOS protects?`;
}

/** The one sentence under the heading. */
export function askSentence(count: number): string {
  return count === 1
    ? 'Other programs cannot read this folder without your permission. Put it back only if you removed it yourself.'
    : 'Other programs cannot read these folders without your permission. Put them back only if you removed them yourself.';
}

/** The question itself, for a Modal of its own or as a step of another dialog. */
export function ProtectedRestoreQuestion({ titleId, asking, others, onChoice }: {
  titleId: string;
  asking: readonly ProtectedRestoreView[];
  /** How many other chosen items would restore without a question. */
  others: number;
  onChoice: (choice: RestoreChoice) => void;
}): JSX.Element {
  return (
    <>
      <h2 id={titleId}>{askHeading(asking.length)}</h2>
      <p className="muted">{askSentence(asking.length)}</p>
      <ul className="mini-list" data-testid="protected-restore-list">
        {asking.map((a) => (
          <li key={a.n}>
            <span className="grow">
              {visibleText(a.title)}
              {/* The whole place, wrapped, every character visible: it comes from a record others can write. */}
              <span className="protected-path" data-testid="protected-restore-path">{visibleText(a.path)}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="dialog-foot">
        <button type="button" className="btn" onClick={() => { onChoice('cancel'); }} data-testid="protected-restore-cancel">Cancel</button>
        <span className="grow" />
        {others > 0 && (
          <button type="button" className="btn" onClick={() => { onChoice('others'); }} data-testid="protected-restore-others">
            Restore the others only
          </button>
        )}
        <button type="button" className="btn primary" onClick={() => { onChoice('all'); }} data-testid="protected-restore-confirm">Restore</button>
      </div>
    </>
  );
}

/**
 * Restores after the user's answer: every chosen item with the listed ones confirmed, only the
 * others (the listed ones stay, and the outcome says so), or nothing (null).
 */
export async function restoreAfter(
  runId: string,
  items: number[] | undefined,
  preview: RestorePreviewView,
  choice: RestoreChoice,
): Promise<RestoreOutcome | null> {
  if (choice === 'cancel') {
    return null;
  }
  if (choice === 'all') {
    return window.macCleaner.restore(runId, items, preview.asking.map((a) => a.n));
  }
  const left = preview.asking.map((a) => `${a.title}: left in Quarantine, as you chose`);
  if (preview.others.length === 0) {
    return { restored: 0, skipped: left };
  }
  const r = await window.macCleaner.restore(runId, preview.others);
  return { restored: r.restored, skipped: [...r.skipped, ...left] };
}
