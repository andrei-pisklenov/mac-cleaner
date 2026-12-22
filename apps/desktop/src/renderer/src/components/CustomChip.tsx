import type { JSX } from 'react';

import type { FindingView } from '../../../shared/api.ts';

const CUSTOM_TEXT = 'Written on this Mac; not reviewed by the Mac Cleaner project';
/** The chip's tooltip: the same words after "Custom rule: ", only the first letter lowercased. */
const CHIP_TITLE = `Custom rule: ${CUSTOM_TEXT.charAt(0).toLowerCase()}${CUSTOM_TEXT.slice(1)}`;

/** Marks an item of a custom rule (rules/custom/), before its title, so a long title never hides it. */
export function CustomChip({ finding }: { finding: FindingView | undefined }): JSX.Element | null {
  return finding?.custom === true
    ? <span className="chip custom" title={CHIP_TITLE} data-testid="custom-chip">Custom</span>
    : null;
}

/** The details' line for an item of a custom rule. */
export function CustomOrigin({ finding }: { finding: FindingView | undefined }): JSX.Element | null {
  return finding?.custom === true
    ? (
        <>
          <dt>Origin</dt>
          <dd data-testid="custom-origin"><CustomChip finding={finding} />{` ${CUSTOM_TEXT}`}</dd>
        </>
      )
    : null;
}
