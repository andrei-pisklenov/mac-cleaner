import type { JSX } from 'react';

import { CONFIRM_WORD } from '../../../shared/confirm.ts';

/** "Type delete to confirm", with a hint once a different word of that length is typed. */
export function TypeToConfirm({ value, onChange, testId }: {
  value: string;
  onChange: (value: string) => void;
  testId?: string;
}): JSX.Element {
  return (
    <>
      <label className="field-label">
        <span>Type <strong>{CONFIRM_WORD}</strong> to confirm</span>
        <input
          className="field"
          type="text"
          value={value}
          autoComplete="off"
          spellCheck={false}
          placeholder={CONFIRM_WORD}
          onChange={(e) => { onChange(e.target.value); }}
          data-testid={testId}
        />
      </label>
      {value.length >= CONFIRM_WORD.length && value !== CONFIRM_WORD && (
        <p className="small warn-text">{`Type the word ${CONFIRM_WORD} in lowercase, nothing else.`}</p>
      )}
    </>
  );
}
