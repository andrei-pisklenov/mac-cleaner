import type { FocusEvent, KeyboardEvent, PointerEvent } from 'react';

interface ReleaseHandlers {
  onPointerUp: (event: PointerEvent<HTMLInputElement>) => void;
  onKeyUp: (event: KeyboardEvent<HTMLInputElement>) => void;
  onBlur: (event: FocusEvent<HTMLInputElement>) => void;
}

/**
 * Handlers for a range input that save its value when it is let go (pointer up, key up, focus
 * leaves), not on every step while it moves. The slider shows each step through its onChange.
 */
export function saveOnRelease(save: (value: number) => void): ReleaseHandlers {
  const handle = (event: { currentTarget: HTMLInputElement }): void => {
    save(Number(event.currentTarget.value));
  };
  return { onPointerUp: handle, onKeyUp: handle, onBlur: handle };
}
