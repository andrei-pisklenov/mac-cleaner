import type { JSX, ReactNode } from 'react';

import { Icon } from './icons.tsx';
import type { IconName } from './icons.tsx';

/** A banner with an icon: an optional bold title, then one line per text. */
export function NoticeBanner({ tone, icon, title, lines, small = false, testId }: {
  tone: 'info' | 'warn' | 'danger';
  icon: IconName;
  title?: string;
  lines: readonly ReactNode[];
  small?: boolean;
  testId?: string;
}): JSX.Element {
  return (
    <div className={`banner ${tone}${small ? ' small' : ''}`} data-testid={testId}>
      <Icon name={icon} />
      <div>
        {title !== undefined && <strong>{title}</strong>}
        {lines.map((line, index) => <div key={index}>{line}</div>)}
      </div>
    </div>
  );
}
