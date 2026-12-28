import { Fragment } from 'react';
import type { JSX } from 'react';

import type { FindingView, ListName, ScanReportView } from '../../../shared/api.ts';
import { CustomChip } from '../components/CustomChip.tsx';
import { Icon } from '../components/icons.tsx';
import { RowDates, SortHeader } from '../components/ItemDate.tsx';
import { ListFilterBar } from '../components/ListFilterBar.tsx';
import { MasterCheckbox } from '../components/MasterCheckbox.tsx';
import { ListScanState, ScanButton, ScanOutcomeLine } from '../components/ScanControls.tsx';
import { groupDates, sortRows } from '../model/dates.ts';
import type { Sort, SortKey } from '../model/dates.ts';
import { filterEntries, NO_FILTER } from '../model/filters.ts';
import type { ListFilter } from '../model/filters.ts';
import {
  COMMANDS_NOTE,
  entrySize,
  groupNotSelectableReason,
  isSelectable,
  LIST_MODES,
  MODE_LABEL,
  notSelectableReason,
  rowNote,
  sizeLabel,
  totalBytes,
} from '../model/findings.ts';
import { formatBytes, plural } from '../model/format.ts';
import { entriesOf, entryDated, entryFor, memberNoun } from '../model/groups.ts';
import type { Entry } from '../model/groups.ts';
import { LIST_TEXT } from '../model/lists.ts';
import { groupNote } from '../model/removalResult.ts';
import type { StayNote } from '../model/removalResult.ts';
import type { ScanControl } from '../model/scan.ts';
import { listSections, SECTION_KEYS, sectionHeader, selectedRows } from '../model/sections.ts';
import type { SectionKey } from '../model/sections.ts';
import { FindingInspector } from './FindingInspector.tsx';
import type { ListActions } from './listActions.ts';

function removalChip(finding: FindingView): JSX.Element | null {
  if (finding.removal === 'permanent') {
    return <span className="chip danger">Tool deletes</span>;
  }
  if (finding.removal === 'report') {
    return <span className="chip plain">Report only</span>;
  }
  return null;
}

interface RowProps {
  finding: FindingView;
  tone: string;
  selected: boolean;
  checked: boolean;
  /** What a removal since the scan left on its row (skipped, or not finished), or null. */
  skipped: StayNote | null;
  onSelect: () => void;
  onToggle: () => void;
}

/** Why a removal left the item in the list (skipped, or not finished), under its path until the next scan. */
function SkipNote({ note }: { note: StayNote | null }): JSX.Element | null {
  if (note === null) {
    return null;
  }
  // The row cuts a long note short; the tooltip has all of it.
  return (
    <span className="row-note warn-text" title={note.text} data-testid="skip-note" data-failed={note.failed ? 'true' : undefined}>
      {note.text}
    </span>
  );
}

function Row({ finding, tone, selected, checked, skipped, onSelect, onToggle }: RowProps): JSX.Element {
  const waits = finding.blockedBy.length > 0;
  const icon = waits ? 'clock' : finding.displayPath === null ? 'terminal' : 'folder';
  return (
    <div className={`row-wrap${selected ? ' on' : ''}`}>
      {isSelectable(finding)
        ? <input type="checkbox" className="cb" checked={checked} onChange={onToggle} aria-label={`Select ${finding.title}`} />
        : (
            <span className="cb-space" title={notSelectableReason(finding)} />
          )}
      <button
        type="button"
        className="row dated"
        aria-current={selected ? 'true' : undefined}
        onClick={onSelect}
      >
        <span className={`tile ${waits ? 'tone-plain' : `tone-${tone}`}`}><Icon name={icon} size={14} /></span>
        <span className="row-main">
          <span className="row-title"><CustomChip finding={finding} />{finding.title}</span>
          {waits || finding.displayPath === null
            ? (
                <span className="row-note">{waits ? finding.blockedBy[0] : rowNote(finding)}</span>
              )
            : <span className="row-path">{finding.displayPath}</span>}
          {finding.cleanup.length > 0 && (waits || finding.displayPath !== null) && (
            <span className="row-note" data-testid="commands-note">{COMMANDS_NOTE}</span>
          )}
          <SkipNote note={skipped} />
        </span>
        <span>{waits ? <span className="chip review">Waits</span> : removalChip(finding)}</span>
        <span className="row-size num">{sizeLabel(finding)}</span>
      </button>
      <RowDates created={finding.created} updated={finding.newestChange} />
    </div>
  );
}

interface GroupRowProps {
  entry: Entry;
  tone: string;
  selected: boolean;
  checkedIds: ReadonlySet<string>;
  /** What a removal since the scan left on one of its members' rows, or null. */
  skipped: StayNote | null;
  onSelect: () => void;
  onToggleAll: (ids: string[], on: boolean) => void;
}

/** One project's folders: one checkbox ticks them all. */
function GroupRow({ entry, tone, selected, checkedIds, skipped, onSelect, onToggleAll }: GroupRowProps): JSX.Element {
  const first = entry.members[0];
  const waits = entry.members.every((m) => m.blockedBy.length > 0);
  const selectable = entry.members.filter(isSelectable).map((m) => m.id);
  const on = selectable.filter((id) => checkedIds.has(id)).length;
  return (
    <div className={`row-wrap${selected ? ' on' : ''}`}>
      {selectable.length > 0
        ? (
            <MasterCheckbox
              total={selectable.length}
              checked={on}
              label={`${entry.title}, ${memberNoun(entry, entry.members.length)}`}
              onChange={(all) => { onToggleAll(selectable, all); }}
            />
          )
        : <span className="cb-space" title={groupNotSelectableReason(entry)} />}
      <button
        type="button"
        className="row dated"
        aria-current={selected ? 'true' : undefined}
        onClick={onSelect}
      >
        <span className={`tile ${waits ? 'tone-plain' : `tone-${tone}`}`}><Icon name={waits ? 'clock' : 'folder'} size={14} /></span>
        <span className="row-main">
          <span className="row-title"><CustomChip finding={first} />{`${entry.title} · ${memberNoun(entry, entry.members.length)}`}</span>
          {waits
            ? <span className="row-note">{first?.blockedBy[0]}</span>
            : <span className="row-path">{entry.displayPath}</span>}
          <SkipNote note={skipped} />
        </span>
        <span>{waits ? <span className="chip review">Waits</span> : first !== undefined && removalChip(first)}</span>
        <span className="row-size num">{entrySize(entry)}</span>
      </button>
      <RowDates {...groupDates(entry.members)} />
    </div>
  );
}

export function FindingList({
  kind,
  report,
  scan,
  selectedId,
  checkedIds,
  skipped,
  actions,
  sort,
  onSort,
  filtering,
  closed,
  onToggleSection,
}: {
  kind: ListName;
  /** The order of every section of this list, kept by the app while it runs. */
  sort: Sort;
  onSort: (key: SortKey) => void;
  /**
   * The age and size filter of Safe to remove and Needs review; none for System. App unticks
   * what it hides, and every count here is of the rows it shows.
   */
  filtering: { filter: ListFilter; onFilter: (filter: ListFilter) => void } | null;
  /**
   * The sections the user closed, kept by the app while it runs. A closed section shows only its
   * header; its ticks stay and count everywhere, and its header says how many there are.
   */
  closed: ReadonlySet<SectionKey>;
  onToggleSection: (key: SectionKey) => void;
  report: ScanReportView | null;
  /** Starts the scan from this list before the first one, or again later. */
  scan: ScanControl;
  selectedId: string | null;
  checkedIds: ReadonlySet<string>;
  /** What a removal since the scan left on an item's row, by finding ID. */
  skipped: ReadonlyMap<string, StayNote>;
  actions: ListActions;
}): JSX.Element {
  const text = LIST_TEXT[kind];
  const findings = report?.findings.filter((f) => f.list === kind) ?? [];
  const sections = listSections(findings);
  const now = new Date();
  const unfiltered = [sections.ready, sections.waiting, sections.byTool].map(entriesOf);
  const filter = filtering?.filter ?? NO_FILTER;
  const shownRows = (rows: Entry[]): Entry[] => sortRows(filterEntries(rows, filter, now), sort, entryDated);
  const [readyRows = [], waitingRows = [], toolRows = []] = unfiltered.map(shownRows);
  const sectionRows: Record<SectionKey, Entry[]> = { ready: readyRows, waiting: waitingRows, byTool: toolRows };
  const allRows = [...readyRows, ...waitingRows, ...toolRows];
  const totalRows = unfiltered.reduce((sum, rows) => sum + rows.length, 0);
  // The details show only a row the list shows: none of a closed section.
  const openRows = SECTION_KEYS.filter((key) => !closed.has(key)).flatMap((key) => sectionRows[key]);
  const selected = entryFor(openRows, selectedId) ?? openRows[0] ?? null;
  const membersOf = (rows: Entry[]): FindingView[] => rows.flatMap((entry) => entry.members);
  const shown = membersOf(allRows);
  const rows = (list: Entry[]): JSX.Element[] => list.map((entry) => {
    const only = entry.members.length === 1 ? entry.members[0] : undefined;
    return only === undefined
      ? (
          <GroupRow
            key={entry.id}
            entry={entry}
            tone={text.tone}
            selected={entry.id === selected?.id}
            checkedIds={checkedIds}
            skipped={groupNote(entry.members.map((m) => skipped.get(m.id)))}
            onSelect={() => { actions.onSelect(entry.id); }}
            onToggleAll={actions.onToggleAll}
          />
        )
      : (
          <Row
            key={only.id}
            finding={only}
            tone={text.tone}
            selected={only.id === selected?.id}
            checked={checkedIds.has(only.id)}
            skipped={skipped.get(only.id) ?? null}
            onSelect={() => { actions.onSelect(only.id); }}
            onToggle={() => { actions.onToggle(only.id); }}
          />
        );
  });
  const selectable = shown.filter(isSelectable);
  const checked = selectable.filter((f) => checkedIds.has(f.id));
  const checkedBytes = totalBytes(checked);
  // Rows as the list shows them: one project's folders are one item.
  const checkedRows = selectedRows(allRows, checkedIds).length;
  const selectableRows = allRows.filter((e) => e.members.some(isSelectable)).length;
  // Beside the select-all box and its accessible name, so both say the same (WCAG 2.5.3).
  const selectAllText = `Select all · ${plural(selectableRows, 'item', 'items')}`;
  const hidden = report?.hidden.find((h) => h.list === kind);

  return (
    <main className="main">
      <header className="toolbar">
        <div>
          <h1>{text.title}</h1>
          <p className="sub">
            {text.sub}
            {hidden !== undefined && hidden.items > 0 && (
              <>
                {` ${plural(hidden.items, 'item', 'items')} (${formatBytes(hidden.bytes)}) hidden by you · `}
                <button type="button" className="link" onClick={actions.onOpenExclusions} data-testid="hidden-note">
                  Show in Settings
                </button>
              </>
            )}
          </p>
        </div>
        <div className="grow" />
        <ScanButton scan={scan} primary={false} testId="list-scan-again" />
      </header>

      {report !== null && <ScanOutcomeLine state={scan.state} />}
      {report === null
        ? <ListScanState scan={scan} title="No scan yet" text={text.empty} />
        : findings.length === 0
          ? <div className="content"><p className="muted">Nothing was found in this list.</p></div>
          : (
              <div className="body">
                <section className="list" aria-label={text.title}>
                  {filtering !== null && (
                    <ListFilterBar {...filtering} shownRows={allRows.length} totalRows={totalRows} />
                  )}
                  <div className="list-head">
                    {selectable.length > 0 && (
                      <label>
                        <MasterCheckbox
                          total={selectable.length}
                          checked={checked.length}
                          name={selectAllText}
                          testId="select-all"
                          onChange={(on) => { actions.onToggleAll(selectable.map((f) => f.id), on); }}
                        />
                        {selectAllText}
                      </label>
                    )}
                    <span className="grow" />
                    <SortHeader sort={sort} onSort={onSort} />
                  </div>
                  {SECTION_KEYS.map((key) => {
                    const list = sectionRows[key];
                    if (list.length === 0) {
                      return null;
                    }
                    const open = !closed.has(key);
                    const id = `${kind}-section-${key}`;
                    // A closed section says how many of its items are ticked; an open one shows the ticks.
                    const ticked = open ? 0 : selectedRows(list, checkedIds).length;
                    return (
                      <Fragment key={key}>
                        <button
                          type="button"
                          id={`${id}-toggle`}
                          className="group section-toggle"
                          aria-expanded={open}
                          aria-controls={open ? id : undefined}
                          onClick={() => { onToggleSection(key); }}
                          data-testid={`section-${key}`}
                        >
                          <span className="chev"><Icon name="chevron" size={12} /></span>
                          {sectionHeader(kind, key, list, ticked)}
                        </button>
                        {open && <div id={id} role="group" aria-labelledby={`${id}-toggle`}>{rows(list)}</div>}
                      </Fragment>
                    );
                  })}
                </section>
                {selected !== null && <FindingInspector entry={selected} kind={kind} actions={actions} />}
              </div>
            )}

      {kind !== 'system' && report !== null && (
        <footer className="abar">
          <span className="num">
            <strong>{`${plural(checkedRows, 'item', 'items')} selected · ${formatBytes(checkedBytes)}`}</strong>
            {` of ${formatBytes(totalBytes(shown))}`}
          </span>
          <span className="grow" />
          {[...LIST_MODES[kind]].reverse().map((mode, index, modes) => {
            const primary = index === modes.length - 1;
            return (
              <button
                key={mode}
                type="button"
                className={primary ? 'btn primary' : mode === 'permanent' ? 'btn danger-text' : 'btn'}
                disabled={checked.length === 0}
                onClick={() => { actions.onRemove(mode); }}
                data-testid={`remove-${kind}-${mode}`}
              >
                {`${MODE_LABEL[mode]}…`}
              </button>
            );
          })}
        </footer>
      )}
    </main>
  );
}
