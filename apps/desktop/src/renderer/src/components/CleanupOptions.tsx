import { useState } from 'react';
import type { JSX } from 'react';

import type { CleanupOptionView, FindingView } from '../../../shared/api.ts';
import { formatBytes } from '../model/format.ts';
import { NoticeBanner } from './NoticeBanner.tsx';

type CopyCommand = (id: string, optionId: string | null) => Promise<boolean>;

/** The options under their headings, in their order. */
function byGroup(options: readonly CleanupOptionView[]): { name: string; options: CleanupOptionView[] }[] {
  const groups: { name: string; options: CleanupOptionView[] }[] = [];
  for (const option of options) {
    const last = groups.at(-1);
    if (last?.name === option.group) {
      last.options.push(option);
    } else {
      groups.push({ name: option.group, options: [option] });
    }
  }
  return groups;
}

function Option({ option, copied, onCopy }: {
  option: CleanupOptionView;
  copied: boolean;
  onCopy: () => void;
}): JSX.Element {
  return (
    <div className="cleanup-option" data-testid="cleanup-option">
      <div className="row-between">
        <span className="cleanup-title">{option.title}</span>
        {option.effect === 'deletes' && option.frees !== undefined && (
          <span className="num muted small">{option.frees === null ? 'Size unknown' : `Frees ${formatBytes(option.frees)}`}</span>
        )}
      </div>
      <div className="command">
        <code className="mono">{option.command}</code>
        <button
          type="button"
          className="btn sm"
          aria-label={copied ? `Copied: ${option.title}` : `Copy: ${option.title}`}
          onClick={onCopy}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      {option.replace !== null && (
        <p className="muted small">{`Replace ${option.replace} with the real name.`}</p>
      )}
      {option.effect === 'lists'
        ? <p className="muted small">{`Deletes nothing. Shows ${option.shows}`}</p>
        : (
            <>
              {option.warning !== null && <NoticeBanner tone="warn" icon="review" title="Careful" lines={[option.warning]} />}
              <dl className="kv">
                <dt>Deletes</dt>
                <dd>{option.deletes}</dd>
                <dt>Stays</dt>
                <dd>{option.stays}</dd>
                <dt>Asks first</dt>
                <dd>{option.asksFirst ? 'Yes' : 'No, it deletes at once'}</dd>
                <dt>Get it back</dt>
                <dd>{option.getBack}</dd>
              </dl>
            </>
          )}
    </div>
  );
}

/**
 * The commands the user can run in Terminal to clean this item, each with what it deletes
 * (specs/20261228-145953-cleanup-commands/). The app shows and copies them, and never runs them.
 */
export function CleanupOptions({ finding, onCopy }: { finding: FindingView; onCopy: CopyCommand }): JSX.Element | null {
  const [copied, setCopied] = useState<string | null>(null);
  if (finding.cleanup.length === 0 && finding.cleanupNote === null) {
    return null;
  }
  return (
    <section data-testid="cleanup-options">
      <h3>Clean it yourself in Terminal</h3>
      {finding.cleanupNote !== null && <p data-testid="cleanup-note">{finding.cleanupNote}</p>}
      {byGroup(finding.cleanup).map((group) => (
        <div key={group.name} className="cleanup-group">
          <h4>{group.name}</h4>
          {group.options.map((option) => (
            <Option
              key={option.id}
              option={option}
              copied={copied === option.id}
              onCopy={() => {
                void onCopy(finding.id, option.id).then((ok) => {
                  setCopied(ok ? option.id : null);
                });
              }}
            />
          ))}
        </div>
      ))}
      {finding.cleanup.length > 0 && <p className="muted small">Mac Cleaner never runs these commands.</p>}
    </section>
  );
}
