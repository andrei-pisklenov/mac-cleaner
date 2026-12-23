import { useState } from 'react';
import type { JSX } from 'react';

import type { AppRemovalResultView, AppView, RestorePreviewView, SettingsView } from '../../../shared/api.ts';
import { CONFIRM_WORD } from '../../../shared/confirm.ts';
import { Icon } from '../components/icons.tsx';
import { MasterCheckbox } from '../components/MasterCheckbox.tsx';
import { PickRow } from '../components/PickRow.tsx';
import { ProgressBar } from '../components/ProgressBar.tsx';
import { partsOf, tickedAtFirst } from '../model/apps.ts';
import { formatBytes, formatNumber, plural } from '../model/format.ts';
import { protectedFoldersNote } from '../model/protectedNote.ts';
import { setAll, toggle } from '../model/selection.ts';
import { Modal } from './Modal.tsx';
import { ProtectedRestoreQuestion, restoreAfter } from './ProtectedRestore.tsx';
import type { RestoreChoice } from './ProtectedRestore.tsx';
import { TypeToConfirm } from './TypeToConfirm.tsx';

type Step =
  | { kind: 'choose' }
  | { kind: 'type' }
  | { kind: 'working' }
  /** "Restore its data" puts back the folders this run moved to quarantine. */
  | { kind: 'restoring' }
  | { kind: 'ask'; runId: string; preview: RestorePreviewView; result: AppRemovalResultView }
  | { kind: 'done'; result: AppRemovalResultView }
  | { kind: 'restored'; text: string; app: AppRemovalResultView['app'] };

/**
 * Removing a whole app: the app goes to the Trash (or Homebrew uninstalls it), the folders that
 * clearly belong to it go to quarantine. One tick for the warnings, then the typed word "delete".
 * The main process checks everything again.
 */
export function RemoveAppDialog({ app, sharedWithCopy, settings, onClose, onDone, onReveal }: {
  app: AppView;
  /** Another installed copy has the same bundle ID and uses the same data folders. */
  sharedWithCopy: boolean;
  settings: SettingsView;
  onClose: () => void;
  /** Called when the app left its place, so the list can drop it. */
  onDone: (appId: string) => void;
  onReveal: (id: string) => void;
}): JSX.Element {
  const { strong, weak, shared } = partsOf(app);
  /** The data folders that can go with the app (the app itself is listed apart). */
  const data = strong.filter((p) => p.match !== 'app');
  // Beside the select-all box and its accessible name, so both say the same (WCAG 2.5.3).
  const allFoldersText = `All data folders · ${formatNumber(data.length)}`;
  /** Folders that stay where they are: only the name matches, or another app uses them. */
  const stays = [...weak, ...shared];
  const [step, setStep] = useState<Step>({ kind: 'choose' });
  const [chosen, setChosen] = useState<Set<string>>(
    new Set(sharedWithCopy ? [] : tickedAtFirst(data).map((p) => p.displayPath)),
  );
  const [understood, setUnderstood] = useState(false);
  const [typed, setTyped] = useState('');
  const chosenBytes = data.filter((p) => chosen.has(p.displayPath)).reduce((sum, p) => sum + p.bytes, 0);
  // The ticked data folders go to quarantine, where macOS no longer protects them (its sandbox container).
  const protectedNote = protectedFoldersNote(
    data.filter((p) => chosen.has(p.displayPath) && p.privacyProtected).map((p) => p.label),
  );
  /** Ticked folders that may hold the only copy of something. */
  const holding = data.filter((p) => p.holds !== null && chosen.has(p.displayPath));
  const brew = app.origin === 'homebrew' && app.homebrewCask !== null;
  /** The app bundle itself, which Show in Finder reveals when only Finder can move it. */
  const appPart = app.parts.find((p) => p.match === 'app');

  const run = (): void => {
    setStep({ kind: 'working' });
    const request = { appId: app.id, parts: [...chosen], typed, acknowledged: understood };
    void window.macCleaner.removeApp(request).then((result) => {
      setStep({ kind: 'done', result });
      if (result.app !== 'kept') {
        onDone(app.id);
      }
    }).catch((error: unknown) => {
      setStep({ kind: 'done', result: { aborted: `The app could not finish: ${String(error)}. Check History.`, needsFinder: false, app: 'kept', runId: null, parts: [] } });
    });
  };

  const restoreData = (runId: string, result: AppRemovalResultView): void => {
    setStep({ kind: 'restoring' });
    // Core decides which folders go back into a protected place (a sandbox container); the user
    // sees their paths first.
    void window.macCleaner.restorePreview(runId).then((preview) => {
      if (preview.asking.length > 0) {
        setStep({ kind: 'ask', runId, preview, result });
        return;
      }
      finishRestore(runId, preview, 'all', result);
    }).catch((error: unknown) => {
      setStep({ kind: 'restored', app: result.app, text: `The app could not finish: ${String(error)}. Check Quarantine.` });
    });
  };

  const finishRestore = (
    runId: string,
    preview: RestorePreviewView,
    choice: RestoreChoice,
    result: AppRemovalResultView,
  ): void => {
    setStep({ kind: 'restoring' });
    void restoreAfter(runId, undefined, preview, choice).then((r) => {
      if (r === null) {
        return;
      }
      const restored = plural(r.restored, 'folder', 'folders');
      setStep({ kind: 'restored', app: result.app, text: r.skipped.length > 0 ? `${restored} restored; ${r.skipped.join('; ')}` : `${restored} restored` });
    }).catch((error: unknown) => {
      setStep({ kind: 'restored', app: result.app, text: `The app could not finish: ${String(error)}. Check Quarantine.` });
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
    finishRestore(step.runId, step.preview, choice, step.result);
  };

  /** The run that moved the app's data to quarantine, which "Restore its data" puts back. */
  const dataRunId = step.kind === 'done' ? step.result.runId : null;

  return (
    <Modal
      labelledBy="remove-app-title"
      step={step.kind}
      onEscape={step.kind === 'working' || step.kind === 'restoring' ? null : step.kind === 'ask' ? () => { answer('cancel'); } : onClose}
    >
      {step.kind === 'ask' && (
        <ProtectedRestoreQuestion titleId="remove-app-title" asking={step.preview.asking} others={step.preview.others.length} onChoice={answer} />
      )}
      {step.kind === 'choose' && (
        <>
          <div className="steps"><span className="on" /><span />Step 1 of 2 · Check what goes</div>
          <h2 id="remove-app-title">{`Remove ${app.name}?`}</h2>
          <p className="muted num">{`${formatBytes(app.appBytes + chosenBytes)} · checked again right before it moves`}</p>
          <ul className="mini-list app-parts">
            <li>
              <Icon name="apps" size={14} />
              <span className="grow one-line">
                <strong>The app</strong>
                <span
                  className="muted small"
                  title={brew
                    ? `brew uninstall --cask ${app.homebrewCask ?? ''}; brew install --cask ${app.homebrewCask ?? ''} brings it back.`
                    : 'Put Back in Finder restores it until you empty the Trash.'}
                >
                  {brew ? ' · Homebrew uninstalls it' : ' · moves to the Trash'}
                </span>
              </span>
              <span className="num strong">{formatBytes(app.appBytes)}</span>
            </li>
            {data.length > 1 && (
              <li className="pick">
                <PickRow>
                  <MasterCheckbox
                    total={data.length}
                    checked={data.filter((p) => chosen.has(p.displayPath)).length}
                    disabled={sharedWithCopy}
                    name={allFoldersText}
                    onChange={(on) => { setChosen(setAll(chosen, data.map((p) => p.displayPath), on)); }}
                  />
                  <span className="grow muted">{allFoldersText}</span>
                </PickRow>
              </li>
            )}
            {data.map((part) => (
              <li key={part.id} className="pick">
                <PickRow>
                  <input
                    type="checkbox"
                    className="cb"
                    checked={chosen.has(part.displayPath)}
                    disabled={sharedWithCopy}
                    aria-label={`Remove ${part.displayPath}`}
                    onChange={() => { setChosen(toggle(chosen, part.displayPath)); }}
                  />
                  <span className="grow">
                    <strong>{part.label}</strong>
                    <span className="row-path" title={part.displayPath}>{part.displayPath}</span>
                    {part.holds !== null && !chosen.has(part.displayPath) && (
                      <span className="row-note" data-testid="holds-kept">Stays on this Mac unless you tick it</span>
                    )}
                  </span>
                  <span className="num strong">{formatBytes(part.bytes)}</span>
                </PickRow>
              </li>
            ))}
          </ul>
          {sharedWithCopy && (
            <p className="muted small">Another copy of this app is installed and uses these folders, so they stay.</p>
          )}
          {stays.length > 0 && (
            <details className="stays" data-testid="shared-stays">
              <summary className="muted small">
                <span className="chev"><Icon name="chevron" size={14} /></span>
                {`${plural(stays.length, 'folder stays', 'folders stay')} where ${stays.length === 1 ? 'it is' : 'they are'}`}
              </summary>
              <ul className="plain-list small">
                {stays.map((p) => (
                  <li key={p.id}>
                    <span className="mono wrap">{p.displayPath}</span>
                    <span className="muted">{` · ${p.sharedWith ?? 'only the name matches'}`}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <div className="banner warn small">
            <Icon name="review" />
            <div>
              <div>
                {`Settings, sign-ins and anything else ${app.name} kept in the ticked folders go with it. Restorable from Quarantine for ${formatNumber(settings.retentionDays)} days.`}
              </div>
              {holding.map((p) => (
                <div key={p.id} data-testid="holds-warning">{`${p.displayPath} goes too. ${p.holds ?? ''} Back up what you need first.`}</div>
              ))}
              {app.hasExtensions && (
                <div>Its extensions (for example in Finder or Safari) stop working too.</div>
              )}
              {protectedNote !== null && <div data-testid="protected-app-note">{protectedNote}</div>}
            </div>
          </div>
          <label className="check">
            <input type="checkbox" checked={understood} onChange={() => { setUnderstood(!understood); }} />
            I understand
          </label>
          <div className="dialog-foot">
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button type="button" className="btn primary" disabled={!understood} onClick={() => { setStep({ kind: 'type' }); }}>Continue</button>
          </div>
        </>
      )}

      {step.kind === 'type' && (
        <>
          <div className="steps"><span className="on" /><span className="on" />Step 2 of 2 · Confirm</div>
          <h2 id="remove-app-title">{`Remove ${app.name} and ${plural(chosen.size, 'data folder', 'data folders')}?`}</h2>
          <TypeToConfirm value={typed} onChange={setTyped} />
          <div className="dialog-foot">
            <button type="button" className="btn plain" onClick={() => { setStep({ kind: 'choose' }); }}>Back</button>
            <span className="grow" />
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button type="button" className="btn primary" disabled={typed !== CONFIRM_WORD} onClick={run} data-testid="confirm-remove-app">
              {`Remove ${app.name}`}
            </button>
          </div>
        </>
      )}

      {step.kind === 'working' && (
        <div className="working">
          <h2 id="remove-app-title">Working…</h2>
          <p className="muted">Checking the app and its folders again, then moving them.</p>
          <ProgressBar progress={null} idle="Moving the app and its data…" />
        </div>
      )}

      {step.kind === 'restoring' && (
        <div className="working">
          <h2 id="remove-app-title">Restoring…</h2>
          <ProgressBar progress={null} idle="Putting its data back where it was…" />
        </div>
      )}

      {step.kind === 'done' && (
        <>
          <h2 id="remove-app-title">
            {step.result.app === 'kept'
              ? `${app.name} was not removed`
              : step.result.app === 'uninstalled' ? `${app.name} uninstalled with Homebrew` : `${app.name} moved to the Trash`}
          </h2>
          {step.result.aborted !== null && <div className="banner warn"><Icon name="review" /><div>{step.result.aborted}</div></div>}
          {step.result.parts.length > 0 && (
            <ul className="mini-list">
              {step.result.parts.map((i) => (
                <li key={i.findingId}>
                  {i.status === 'moved' ? <Icon name="check" size={14} /> : <Icon name="info" size={14} />}
                  <span className="grow">
                    {i.title}
                    <br />
                    <span className="muted small">{i.status === 'moved' ? 'In quarantine' : i.reason ?? i.status}</span>
                  </span>
                  <span className="num strong">{formatBytes(i.bytes)}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="dialog-foot">
            {step.result.needsFinder && appPart !== undefined && (
              <button type="button" className="btn" onClick={() => { onReveal(appPart.id); }}>Show in Finder</button>
            )}
            {dataRunId !== null && (
              <button type="button" className="btn" onClick={() => { restoreData(dataRunId, step.result); }}>
                <Icon name="history" size={14} />
                Restore its data
              </button>
            )}
            <span className="grow" />
            <button type="button" className="btn primary" onClick={onClose}>Done</button>
          </div>
        </>
      )}

      {step.kind === 'restored' && (
        <>
          <h2 id="remove-app-title">Data restored</h2>
          <p className="muted">{step.text}</p>
          {step.app === 'trashed' && <p className="muted small">Put Back in Finder restores the app itself from the Trash.</p>}
          {step.app === 'uninstalled' && (
            <p className="muted small">
              {`Homebrew removed the app itself; ${app.homebrewCask === null ? 'Homebrew can install it again' : `brew install --cask ${app.homebrewCask} installs it again`}.`}
            </p>
          )}
          <div className="dialog-foot"><button type="button" className="btn primary" onClick={onClose}>Done</button></div>
        </>
      )}
    </Modal>
  );
}
