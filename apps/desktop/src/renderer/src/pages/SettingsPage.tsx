import type { JSX } from 'react';

import type { AppInfo, ExclusionTargetView, ExclusionView, FullDiskAccess, SettingsView } from '../../../shared/api.ts';
import { RETENTION_CHOICES, SETTING_RANGES } from '../../../shared/settings.ts';
import { accessChip } from '../model/access.ts';
import { formatDate, formatNumber } from '../model/format.ts';
import { saveOnRelease } from '../model/slider.ts';

const EXCLUSION_KIND: Record<ExclusionView['kind'], string> = {
  finding: 'Item',
  group: 'Project',
  rule: 'Everything this rule finds',
};

/** "Never suggest this" entries, with a way back for each. */
function ExclusionsCard({ exclusions, onUnexclude }: {
  exclusions: ExclusionView[] | null;
  onUnexclude: (target: ExclusionTargetView) => void;
}): JSX.Element {
  return (
    <section className="card" id="exclusions" data-testid="exclusions">
      <h2 className="card-title">Never suggested</h2>
      <p className="muted small">
        Items you chose to hide with “Never suggest this” in an item’s details. They are left out of the lists
        and of every removal, in the app and on the command line. Nothing else changes: the files stay where they are.
      </p>
      {exclusions === null
        ? <p className="muted small">Reading…</p>
        : exclusions.length === 0
          ? <p className="muted small">Nothing is hidden.</p>
          : (
              <ul className="exclusions">
                {exclusions.map((e) => (
                  <li key={`${e.kind} ${e.id}`} className="row-between">
                    <div className="grow">
                      <div>
                        <strong>{e.title}</strong>
                        <span className="muted small">{` · ${EXCLUSION_KIND[e.kind]}`}</span>
                      </div>
                      {e.displayPath !== null && <div className="muted small mono">{e.displayPath}</div>}
                      {e.kind !== 'rule' && e.ruleTitle !== e.title && <div className="muted small">{`Rule: ${e.ruleTitle}`}</div>}
                      <div className="muted small">{`Hidden since ${formatDate(e.addedAt)}`}</div>
                    </div>
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() => { onUnexclude({ kind: e.kind, id: e.id }); }}
                      data-testid="unexclude"
                    >
                      Suggest again
                    </button>
                  </li>
                ))}
              </ul>
            )}
    </section>
  );
}

export function SettingsPage({ settings, info, fullDiskAccess, exclusions, onPreview, onSave, onUnexclude }: {
  settings: SettingsView;
  info: AppInfo | null;
  /** As Overview shows it; undefined while it is read. */
  fullDiskAccess: FullDiskAccess | undefined;
  /** Null while they are read. */
  exclusions: ExclusionView[] | null;
  /** While a slider moves: shown, not saved. */
  onPreview: (settings: SettingsView) => void;
  onSave: (settings: SettingsView) => void;
  onUnexclude: (target: ExclusionTargetView) => void;
}): JSX.Element {
  const access = accessChip(fullDiskAccess);
  return (
    <main className="main">
      <header className="toolbar"><div><h1>Settings</h1><p className="sub">Saved on this Mac only.</p></div></header>
      <div className="content settings">
        <section className="card">
          <h2 className="card-title">Removal</h2>
          <p className="muted small">
            You choose what happens each time, with the buttons under each list. Safe items: Move to
            Trash, Move to Quarantine or Delete for good. Items that need review: Move to Quarantine or
            Move to Trash; they are deleted for good only when you confirm it in Quarantine. Tool
            caches such as Docker’s are deleted for good by the tool, one at a time, from their details.
          </p>
          <label className="row-between">
            <span className="grow">Keep items in quarantine for</span>
            <select
              className="field select"
              value={settings.retentionDays}
              onChange={(e) => { onSave({ ...settings, retentionDays: Number(e.target.value) }); }}
            >
              {RETENTION_CHOICES.map((d) => <option key={d} value={d}>{`${formatNumber(d)} days`}</option>)}
            </select>
          </label>
        </section>
        <section className="card">
          <h2 className="card-title">Unused apps</h2>
          <label className="slider">
            <span>An app counts as unused after</span>
            <input
              type="range"
              {...SETTING_RANGES.unusedAfterDays}
              value={settings.unusedAfterDays}
              onChange={(e) => { onPreview({ ...settings, unusedAfterDays: Number(e.target.value) }); }}
              {...saveOnRelease((days) => { onSave({ ...settings, unusedAfterDays: days }); })}
            />
            <span className="num">{`${formatNumber(settings.unusedAfterDays)} days`}</span>
          </label>
        </section>
        <section className="card">
          <h2 className="card-title">Inactive projects</h2>
          <label className="slider">
            <span>Offer a project’s node_modules, .venv and build output after no change for</span>
            <input
              type="range"
              {...SETTING_RANGES.staleProjectDays}
              value={settings.staleProjectDays}
              onChange={(e) => { onPreview({ ...settings, staleProjectDays: Number(e.target.value) }); }}
              {...saveOnRelease((days) => { onSave({ ...settings, staleProjectDays: days }); })}
            />
            <span className="num">{`${formatNumber(settings.staleProjectDays)} days`}</span>
          </label>
          <label className="slider">
            <span>In a git worktree, after no change for</span>
            <input
              type="range"
              {...SETTING_RANGES.staleWorktreeDays}
              value={settings.staleWorktreeDays}
              onChange={(e) => { onPreview({ ...settings, staleWorktreeDays: Number(e.target.value) }); }}
              {...saveOnRelease((days) => { onSave({ ...settings, staleWorktreeDays: days }); })}
            />
            <span className="num">{`${formatNumber(settings.staleWorktreeDays)} days`}</span>
          </label>
          <p className="muted small">
            Takes effect with the next scan. The first one also decides which Node versions an .nvmrc keeps. They
            are Needs review items: nothing is selected for you. A worktree itself stays; only its packages and build
            output go. Remove whole worktrees with git or the app that made them.
          </p>
        </section>
        <ExclusionsCard exclusions={exclusions} onUnexclude={onUnexclude} />
        <section className="card">
          <h2 className="card-title">Access and rules</h2>
          <div className="row-between">
            <span className="grow">Full Disk Access</span>
            <span className={access.className}>{access.label}</span>
          </div>
          <p className="muted small">
            {`Rules version ${String(info?.rulesVersion ?? '?')}. The rules are part of the source code and change only with a new version you build; the app never downloads rules.`}
          </p>
        </section>
      </div>
    </main>
  );
}
