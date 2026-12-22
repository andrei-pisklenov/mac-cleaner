// The age and size filter above Safe to remove and Needs review (spec 20261219-215110-list-filters).
import { useState } from 'react';
import type { JSX } from 'react';

import { AGE_PRESETS, GB, MB, NO_FILTER, parseOwnDays, parseOwnSize, SIZE_PRESETS } from '../model/filters.ts';
import type { ListFilter } from '../model/filters.ts';
import { formatNumber, plural } from '../model/format.ts';

const ANY = 'any';
const OWN = 'own';

function isAgePreset(days: number | null): boolean {
  return days === null || AGE_PRESETS.some((preset) => preset.days === days);
}

function isSizePreset(bytes: number | null): boolean {
  return bytes === null || SIZE_PRESETS.some((preset) => preset.bytes === bytes);
}

/** An own size as the field shows it: in GB from 1 GB on, else in MB. */
function ownSize(bytes: number | null): { text: string; unit: number } {
  if (bytes === null) {
    return { text: '', unit: GB };
  }
  return bytes >= GB ? { text: String(bytes / GB), unit: GB } : { text: String(bytes / MB), unit: MB };
}

/** "Filter shows 4 of 23 items · Clear", or the empty state; nothing while the filter hides no row. */
function FilterNote({ shown, total, onClear }: {
  shown: number;
  total: number;
  onClear: () => void;
}): JSX.Element | null {
  if (shown >= total) {
    return null;
  }
  return (
    <span className="filter-note" data-testid="filter-note" data-empty={shown === 0 ? 'true' : undefined}>
      {shown === 0
        ? `No item matches the filter (${plural(total, 'item', 'items')} hidden) · `
        : `Filter shows ${formatNumber(shown)} of ${plural(total, 'item', 'items')} · `}
      <button type="button" className="link" onClick={onClear} data-testid="filter-clear">Clear</button>
    </span>
  );
}

/**
 * "Not updated for" and "At least": presets, or an own value typed in. A preset or unit applies at
 * once, an own number on Enter or when its field loses focus; one that is not valid is put back to
 * the value in force.
 */
export function ListFilterBar({ filter, onFilter, shownRows, totalRows }: {
  filter: ListFilter;
  onFilter: (filter: ListFilter) => void;
  /** Rows the list shows under the filter, and all its rows. */
  shownRows: number;
  totalRows: number;
}): JSX.Element {
  const [ageOwn, setAgeOwn] = useState(!isAgePreset(filter.minAgeDays));
  const [ageText, setAgeText] = useState(filter.minAgeDays === null ? '' : String(filter.minAgeDays));
  const [sizeOwn, setSizeOwn] = useState(!isSizePreset(filter.minBytes));
  const [sizeText, setSizeText] = useState(ownSize(filter.minBytes).text);
  const [sizeUnit, setSizeUnit] = useState(ownSize(filter.minBytes).unit);

  const pickAge = (value: string): void => {
    if (value === OWN) {
      setAgeOwn(true);
      setAgeText(filter.minAgeDays === null ? '' : String(filter.minAgeDays));
      return;
    }
    setAgeOwn(false);
    onFilter({ ...filter, minAgeDays: value === ANY ? null : Number(value) });
  };
  // An own value applies on Enter or when the field loses focus, not on every keystroke: a value
  // on its way ("5" of "500") would hide, and so untick, items the user means to keep.
  const commitAge = (): void => {
    const parsed = parseOwnDays(ageText);
    if (parsed === undefined) {
      setAgeText(filter.minAgeDays === null ? '' : String(filter.minAgeDays));
    } else if (parsed.value !== filter.minAgeDays) {
      onFilter({ ...filter, minAgeDays: parsed.value });
    }
  };
  const pickSize = (value: string): void => {
    if (value === OWN) {
      setSizeOwn(true);
      const own = ownSize(filter.minBytes);
      setSizeText(own.text);
      setSizeUnit(own.unit);
      return;
    }
    setSizeOwn(false);
    onFilter({ ...filter, minBytes: value === ANY ? null : Number(value) });
  };
  const commitSize = (text: string, unit: number): void => {
    const parsed = parseOwnSize(text, unit);
    if (parsed === undefined) {
      // Back to the size in force, in the unit the field shows.
      setSizeText(filter.minBytes === null ? '' : String(filter.minBytes / unit));
      return;
    }
    if (parsed.value !== filter.minBytes) {
      onFilter({ ...filter, minBytes: parsed.value });
    }
  };
  const clear = (): void => {
    setAgeOwn(false);
    setSizeOwn(false);
    onFilter(NO_FILTER);
  };

  return (
    <div className="filter-bar" role="group" aria-label="Filter">
      <label>
        Not updated for
        <select
          className={`field select${ageOwn || filter.minAgeDays !== null ? ' set' : ''}`}
          value={ageOwn ? OWN : filter.minAgeDays === null ? ANY : String(filter.minAgeDays)}
          onChange={(event) => { pickAge(event.target.value); }}
          data-testid="filter-age"
        >
          <option value={ANY}>Any</option>
          {AGE_PRESETS.map((preset) => (
            <option key={preset.days} value={String(preset.days)}>{preset.label}</option>
          ))}
          <option value={OWN}>Own…</option>
        </select>
      </label>
      {ageOwn && (
        <label>
          <input
            type="number"
            className="field own"
            min={0}
            step={1}
            value={ageText}
            aria-label="Not updated for, days"
            onChange={(event) => { setAgeText(event.target.value); }}
            onBlur={commitAge}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                commitAge();
              }
            }}
            data-testid="filter-age-days"
          />
          days
        </label>
      )}
      <label>
        At least
        <select
          className={`field select${sizeOwn || filter.minBytes !== null ? ' set' : ''}`}
          value={sizeOwn ? OWN : filter.minBytes === null ? ANY : String(filter.minBytes)}
          onChange={(event) => { pickSize(event.target.value); }}
          data-testid="filter-size"
        >
          <option value={ANY}>Any</option>
          {SIZE_PRESETS.map((preset) => (
            <option key={preset.bytes} value={String(preset.bytes)}>{preset.label}</option>
          ))}
          <option value={OWN}>Own…</option>
        </select>
      </label>
      {sizeOwn && (
        <span className="filter-own">
          <input
            type="number"
            className="field own"
            min={0}
            step="any"
            value={sizeText}
            aria-label="At least, size"
            onChange={(event) => { setSizeText(event.target.value); }}
            onBlur={() => { commitSize(sizeText, sizeUnit); }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                commitSize(sizeText, sizeUnit);
              }
            }}
            data-testid="filter-size-value"
          />
          <select
            className="field select"
            value={String(sizeUnit)}
            aria-label="Size unit"
            onChange={(event) => {
              // A unit is a pick, not typing: it applies at once, with the number in the field.
              const unit = Number(event.target.value);
              setSizeUnit(unit);
              commitSize(sizeText, unit);
            }}
            data-testid="filter-size-unit"
          >
            <option value={String(MB)}>MB</option>
            <option value={String(GB)}>GB</option>
          </select>
        </span>
      )}
      <span className="grow" />
      <FilterNote shown={shownRows} total={totalRows} onClear={clear} />
    </div>
  );
}
