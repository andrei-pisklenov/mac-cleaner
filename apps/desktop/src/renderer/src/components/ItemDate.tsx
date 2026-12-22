import { createContext, useContext } from 'react';
import type { JSX } from 'react';

import type { DateForm } from '../../../shared/api.ts';
import { dateText, knownTime } from '../model/dates.ts';
import type { Sort, SortKey } from '../model/dates.ts';

/** How every item date is shown, and the switch between the forms (saved with the settings). */
export const DateFormContext = createContext<{ form: DateForm; toggle: () => void }>({
  form: 'relative',
  toggle: () => undefined,
});

/**
 * One item date (Created or Updated). A click switches every date in the app between "3 months
 * ago" and "Sep 12, 2026"; the tooltip shows the other form. It sits beside a row's own button,
 * never inside it, and its click never reaches the row.
 */
export function ItemDate({ iso, label }: { iso: string | null; label: string }): JSX.Element {
  const { form, toggle } = useContext(DateFormContext);
  if (iso === null || knownTime(iso) === null) {
    return <span className="date unknown" title={`${label}: not known`}>Unknown</span>;
  }
  const { shown, other } = dateText(iso, form);
  return (
    <button
      type="button"
      className="date"
      title={`${label} ${other}. Click to show all dates ${form === 'relative' ? 'as dates' : 'as time ago'}.`}
      onClick={(event) => {
        event.stopPropagation();
        toggle();
      }}
      data-testid="item-date"
    >
      {shown}
    </button>
  );
}

/** The two date cells of a row, after its size. */
export function RowDates({ created, updated }: { created: string | null; updated: string | null }): JSX.Element {
  return (
    <span className="row-dates">
      <span data-testid="row-created"><ItemDate iso={created} label="Created" /></span>
      <span data-testid="row-updated"><ItemDate iso={updated} label="Updated" /></span>
    </span>
  );
}

const COLUMNS: { key: SortKey; label: string; className: string }[] = [
  { key: 'size', label: 'Size', className: 'col-size' },
  { key: 'created', label: 'Created', className: 'col-date' },
  { key: 'updated', label: 'Updated', className: 'col-date' },
];

const HINT: Record<SortKey, Record<'ascending' | 'descending', string>> = {
  size: { ascending: 'smallest first', descending: 'largest first' },
  created: { ascending: 'oldest first', descending: 'newest first' },
  updated: { ascending: 'oldest first', descending: 'newest first' },
};

/** Size, Created and Updated headers: a click orders the list by that column, a second click reverses it. */
export function SortHeader({ sort, onSort }: { sort: Sort; onSort: (key: SortKey) => void }): JSX.Element {
  return (
    <span className="sort-cols" role="group" aria-label="Order by">
      {COLUMNS.map((column) => {
        const active = sort.key === column.key;
        const direction = sort.descending ? 'descending' : 'ascending';
        return (
          <button
            key={column.key}
            type="button"
            className={`sort ${column.className}${active ? ' on' : ''}`}
            aria-pressed={active}
            title={active ? `Ordered by ${column.label.toLowerCase()}, ${HINT[column.key][direction]}; click to reverse` : `Order by ${column.label.toLowerCase()}`}
            data-sort={active ? direction : undefined}
            onClick={() => { onSort(column.key); }}
            data-testid={`sort-${column.key}`}
          >
            {column.label}
            {active && <span aria-hidden="true">{sort.descending ? ' ↓' : ' ↑'}</span>}
          </button>
        );
      })}
    </span>
  );
}
