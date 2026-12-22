import type { JSX } from 'react';

import { Icon } from '../components/icons.tsx';
import { MasterCheckbox } from '../components/MasterCheckbox.tsx';
import { formatBytes, formatNumber } from '../model/format.ts';
import { entryNoun, memberLabel } from '../model/groups.ts';
import { countOf } from '../model/nouns.ts';
import { setAll } from '../model/selection.ts';
import { shortWarning } from '../model/warningGroups.ts';
import type { WarningGroup, WarningRow } from '../model/warningGroups.ts';

/**
 * Step 1 of the Needs review confirmation: each warning once, the rows it covers under it, one
 * line per row. Every warning a tick covers shows without opening anything (the group's warning
 * in full above, the row's own warnings shortened under its name); a row opens for its path, a
 * project's folders and the full text of shortened warnings. Ticks stay per finding.
 */
export function WarningGroups({ groups, acknowledged, onChange }: {
  groups: WarningGroup[];
  acknowledged: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
}): JSX.Element {
  return (
    <div className="ack-list">
      {groups.map((group) => {
        const ids = group.rows.flatMap((r) => r.entry.members.map((m) => m.id));
        const ticked = group.rows.filter((r) => r.entry.members.every((m) => acknowledged.has(m.id))).length;
        // The box's name starts with the words it shows (WCAG 2.5.3); its warning keeps it apart
        // from the other groups' boxes, which show the same words.
        const allText = `All ${formatNumber(group.rows.length)} under this warning`;
        return (
          <section key={group.key} className="warn-group">
            {group.warning !== null && (
              <div className="warn-group-head">
                <Icon name="review" size={14} />
                <p className="warn-group-text">{group.warning}</p>
              </div>
            )}
            <ul className="ack-rows">
              {group.rows.length > 1 && (
                <li className="ack-item ack-group-all">
                  <MasterCheckbox
                    total={group.rows.length}
                    checked={ticked}
                    name={`${allText}: ${clip(shortWarning(group.warning ?? ''))}`}
                    onChange={(on) => { onChange(setAll(acknowledged, ids, on)); }}
                  />
                  <span className="grow">{allText}</span>
                  <span className="num">{formatBytes(group.bytes)}</span>
                  <span className="chev-space" />
                </li>
              )}
              {group.rows.map((row) => (
                <AckRow key={row.entry.id} row={row} acknowledged={acknowledged} onChange={onChange} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function AckRow({ row, acknowledged, onChange }: {
  row: WarningRow;
  acknowledged: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
}): JSX.Element {
  const { entry, extra } = row;
  const ids = entry.members.map((m) => m.id);
  const on = ids.every((id) => acknowledged.has(id));
  const grouped = entry.members.length > 1;
  const longer = extra.filter((w) => w.full !== w.short);
  const hasDetail = entry.displayPath !== null || grouped || longer.length > 0;
  const line = (
    <>
      <span className="ack-line">
        <span className="ack-title" title={entry.title}>{entry.title}</span>
        {grouped && <span className="muted small nowrap">{countOf(entry.members.length, entryNoun(entry))}</span>}
        <span className="num strong">{formatBytes(entry.bytes)}</span>
        {hasDetail ? <span className="chev"><Icon name="chevron" size={14} /></span> : <span className="chev-space" />}
      </span>
      {extra.map((w) => (
        <span key={w.full} className="ack-extra">
          <Icon name="review" size={12} />
          <span>{w.short}</span>
        </span>
      ))}
    </>
  );
  return (
    <li className="ack-item">
      <input
        type="checkbox"
        className="cb"
        checked={on}
        aria-label={`I understand: ${entry.title}`}
        onChange={() => { onChange(setAll(acknowledged, ids, !on)); }}
      />
      {hasDetail
        ? (
            <details className="ack-row">
              <summary>{line}</summary>
              <div className="ack-detail">
                {entry.displayPath !== null && <div className="mono muted wrap">{entry.displayPath}</div>}
                {grouped && (
                  <ul className="plain-list mono muted">
                    {entry.members.map((m) => <li key={m.id}>{`${memberLabel(entry, m)} · ${formatBytes(m.bytes)}`}</li>)}
                  </ul>
                )}
                {longer.map((w) => <p key={w.full} className="small">{w.full}</p>)}
              </div>
            </details>
          )
        : <div className="ack-row">{line}</div>}
    </li>
  );
}

/** A warning cut to a short accessible name; the full text is on screen above. */
function clip(text: string): string {
  return text.length <= 60 ? text : `${text.slice(0, 59).trimEnd()}…`;
}
