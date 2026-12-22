import { useEffect, useRef } from 'react';
import type { JSX } from 'react';

/**
 * How the box is named for assistive technology: `label`, what it selects, read as
 * "Select <label>"; or `name`, its whole name, for a box beside visible words, which the name must
 * start with so that voice control users can say what they see (WCAG 2.5.3, label in name).
 */
type BoxName = { label: string; name?: never } | { name: string; label?: never };

/**
 * The checkbox above a list of checkboxes: ticks or clears all of them, and shows a dash when only
 * some are ticked. The same control everywhere a list can be selected.
 */
export function MasterCheckbox({ total, checked, onChange, label, name, disabled = false, testId }: BoxName & {
  /** How many items it covers. */
  total: number;
  /** How many of them are ticked. */
  checked: number;
  /** true: tick all; false: clear all. */
  onChange: (on: boolean) => void;
  disabled?: boolean;
  /** Only the page-wide box of a list carries one, so tests find that box and no other. */
  testId?: string;
}): JSX.Element {
  const ref = useRef<HTMLInputElement>(null);
  const all = total > 0 && checked === total;
  const some = checked > 0 && !all;
  useEffect(() => {
    if (ref.current !== null) {
      ref.current.indeterminate = some;
    }
  }, [some]);
  return (
    <input
      ref={ref}
      type="checkbox"
      className="cb"
      checked={all}
      disabled={disabled || total === 0}
      aria-label={name ?? `Select ${label}`}
      onChange={() => { onChange(!all); }}
      data-testid={testId}
    />
  );
}
