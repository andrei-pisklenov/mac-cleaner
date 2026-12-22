import { useRef } from 'react';
import type { JSX, MouseEvent, ReactNode } from 'react';

/** How far the pointer may move between press and release for the release to still count as a click. */
const DRAG_PX = 4;

/**
 * The content of a list row that only carries a tick box: a click anywhere on it ticks or unticks
 * the box, as the browser does for a label. A disabled box ignores it; the box keeps its own
 * accessible name and stays the one keyboard stop. A drag across the row's text (to select a path)
 * does not tick it. Spec 20261219-225449-row-click-toggle.
 */
export function PickRow({ children }: { children: ReactNode }): JSX.Element {
  const down = useRef<{ x: number; y: number } | null>(null);
  const onMouseDown = (event: MouseEvent<HTMLLabelElement>): void => {
    down.current = { x: event.clientX, y: event.clientY };
  };
  const onClick = (event: MouseEvent<HTMLLabelElement>): void => {
    const start = down.current;
    down.current = null;
    if (event.target instanceof HTMLInputElement || start === null) {
      return;
    }
    if (Math.abs(event.clientX - start.x) > DRAG_PX || Math.abs(event.clientY - start.y) > DRAG_PX) {
      event.preventDefault();
    }
  };
  return (
    <label className="pick-row" onMouseDown={onMouseDown} onClick={onClick}>
      {children}
    </label>
  );
}
