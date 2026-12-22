import { useEffect, useRef } from 'react';
import type { JSX, ReactNode } from 'react';
import { createPortal } from 'react-dom';

const FOCUSABLE = [
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'a[href]',
  'summary',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function focusables(dialog: HTMLElement): HTMLElement[] {
  return [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
}

/**
 * Focus for new dialog content: the first field or checkbox (the next thing to fill in), else the
 * dialog itself, which reads its title. Never a button, so Enter or Space cannot confirm by accident.
 * The dialog stays scrolled to its top: the title and the list of what will be removed come first,
 * even when the first field sits below a long list.
 */
function focusInto(dialog: HTMLElement): void {
  const field = dialog.querySelector<HTMLElement>('input:not([disabled]), select:not([disabled]), textarea:not([disabled])');
  (field ?? dialog).focus({ preventScroll: true });
  dialog.scrollTop = 0;
}

/**
 * A modal dialog: shown above the app, which is inert (no clicks, no focus) while it is open. Focus
 * moves into it when it opens and when its step changes, Tab and Shift-Tab stay inside it, Escape
 * closes it unless `onEscape` is null (while work runs), and focus returns to where it was when it
 * closes.
 */
export function Modal({ labelledBy, step, onEscape, children }: {
  /** The id of the dialog's title. */
  labelledBy: string;
  /** Changes when the dialog shows other content, so focus moves into the new content. */
  step: string;
  /** What Escape does; null while the dialog must stay open. */
  onEscape: (() => void) | null;
  children: ReactNode;
}): JSX.Element {
  const dialogRef = useRef<HTMLDivElement>(null);
  const escape = useRef(onEscape);
  useEffect(() => {
    escape.current = onEscape;
  });

  // Open: the app behind goes inert. Close: it comes back and focus returns to where it was.
  useEffect(() => {
    const root = document.getElementById('root');
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    root?.setAttribute('inert', '');
    return () => {
      root?.removeAttribute('inert');
      if (opener?.isConnected === true) {
        opener.focus();
      }
    };
  }, []);

  // A new step replaces the focused element (Continue, Working…): move focus into the new content.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog !== null && !dialog.contains(document.activeElement)) {
      focusInto(dialog);
    }
  }, [step]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const dialog = dialogRef.current;
      if (dialog === null) {
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        escape.current?.();
        return;
      }
      if (event.key !== 'Tab') {
        return;
      }
      const items = focusables(dialog);
      const first = items[0];
      const last = items.at(-1);
      const active = document.activeElement;
      if (first === undefined || last === undefined) {
        event.preventDefault();
        dialog.focus();
      } else if (!dialog.contains(active)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && (active === first || active === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  return createPortal(
    <div className="scrim" role="presentation">
      <div ref={dialogRef} className="dialog" role="dialog" aria-modal="true" aria-labelledby={labelledBy} tabIndex={-1}>
        {children}
      </div>
    </div>,
    document.body,
  );
}
