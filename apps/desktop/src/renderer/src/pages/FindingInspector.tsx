import { useState } from 'react';
import type { JSX } from 'react';

import type { ExclusionTargetView, FindingView, ListName, SourceView } from '../../../shared/api.ts';
import { CleanupOptions } from '../components/CleanupOptions.tsx';
import { CustomOrigin } from '../components/CustomChip.tsx';
import { Icon } from '../components/icons.tsx';
import { InspectorHead } from '../components/InspectorHead.tsx';
import { ItemDate } from '../components/ItemDate.tsx';
import { NoticeBanner } from '../components/NoticeBanner.tsx';
import {
  canRunCommand,
  entrySummary,
  groupRemovalText,
  membersAreFolders,
  membersHeading,
  removalText,
  sizeLabel,
} from '../model/findings.ts';
import { groupDates } from '../model/dates.ts';
import { evidenceLabel } from '../model/format.ts';
import { attribute, attributedText, memberLabel } from '../model/groups.ts';
import type { Entry } from '../model/groups.ts';
import { LIST_TEXT } from '../model/lists.ts';
import type { ListActions } from './listActions.ts';

const SOURCE_KIND: Record<SourceView['kind'], string> = {
  'official': 'Official docs',
  'source-code': 'Project source code',
  'forum': 'Vendor forum',
};

/** "Never suggest this" for one item (or one project's folders) and for its rule. */
function NeverSuggest({ item, ruleId, onExclude }: {
  item: ExclusionTargetView;
  ruleId: string;
  onExclude: (target: ExclusionTargetView) => void;
}): JSX.Element {
  return (
    <section>
      <h3>Not useful to you?</h3>
      <p className="muted small">
        Hidden items are not offered again, here or on the command line. Undo it in Settings.
      </p>
      <div className="insp-actions">
        <button type="button" className="btn sm" onClick={() => { onExclude(item); }} data-testid="exclude-item">
          {item.kind === 'group' ? 'Never suggest this project' : 'Never suggest this item'}
        </button>
        <button type="button" className="btn sm" onClick={() => { onExclude({ kind: 'rule', id: ruleId }); }} data-testid="exclude-rule">
          Never suggest anything this rule finds
        </button>
      </div>
    </section>
  );
}

interface CommandBoxProps {
  finding: FindingView;
  onCopy: (id: string, optionId: string | null) => Promise<boolean>;
}

function CommandBox({ finding, onCopy }: CommandBoxProps): JSX.Element | null {
  const [copied, setCopied] = useState<string | null>(null);
  if (finding.command === null) {
    return null;
  }
  return (
    <section>
      <h3>Run it yourself in Terminal</h3>
      <div className="command">
        <code className="mono">{finding.command}</code>
        <button
          type="button"
          className="btn sm"
          onClick={() => {
            void onCopy(finding.id, null).then((ok) => {
              setCopied(ok ? finding.id : null);
            });
          }}
        >
          {copied === finding.id ? 'Copied' : 'Copy'}
        </button>
      </div>
      <p className="muted small">The app never runs this command itself.</p>
    </section>
  );
}

function Proof({ finding, onOpenSource }: { finding: FindingView; onOpenSource: (url: string) => void }): JSX.Element {
  return (
    <section>
      <h3>Proof</h3>
      {finding.sources.length === 0
        ? <p><span className="chip review">No source</span>{` ${finding.reasoning ?? 'No documentation was found.'}`}</p>
        : (
            <ul className="sources">
              {finding.sources.map((source) => (
                <li key={source.url}>
                  <button type="button" className="link" onClick={() => { onOpenSource(source.url); }}>
                    {source.title}
                    <Icon name="external" size={12} />
                  </button>
                  <span className="chip plain">{SOURCE_KIND[source.kind]}</span>
                </li>
              ))}
            </ul>
          )}
      <p className="muted small">{`More proof in the repository: ${evidenceLabel(finding.evidence)}.`}</p>
    </section>
  );
}

/** A tool-command item: the command the app runs for it, on its own and after its own confirmation. */
function ToolCommand({ finding, onRun }: { finding: FindingView; onRun: (id: string) => void }): JSX.Element | null {
  if (finding.removal !== 'permanent' || finding.toolCommand === null) {
    return null;
  }
  return (
    <section>
      <h3>Removed by its own tool</h3>
      <div className="command"><code className="mono">{finding.toolCommand}</code></div>
      <p className="muted small">
        It cannot go to the Trash or quarantine: the tool deletes it for good. It runs on its own,
        never with the items you selected.
      </p>
      {canRunCommand(finding) && (
        <div>
          <button type="button" className="btn danger" onClick={() => { onRun(finding.id); }} data-testid="run-command">
            {`Run ${finding.toolCommand}…`}
          </button>
        </div>
      )}
    </section>
  );
}

/** A group's members, each with its place in the group's folder, its size and its own facts. */
function Members({ entry, kind, shared, onReveal }: {
  entry: Entry;
  kind: ListName;
  /** Facts every member shares, shown once above. */
  shared: readonly string[];
  onReveal: (id: string) => void;
}): JSX.Element {
  const icon = membersAreFolders(entry) ? 'folder' : 'file';
  return (
    <section>
      <h3>{membersHeading(entry, kind)}</h3>
      <ul className="facts">
        {entry.members.map((m) => (
          <li key={m.id}>
            <Icon name={icon} size={14} />
            <div className="grow">
              <div className="row-between">
                <span className="grow">
                  <button type="button" className="link mono" onClick={() => { onReveal(m.id); }} title="Show in Finder">
                    {memberLabel(entry, m)}
                  </button>
                </span>
                <span className="num">{sizeLabel(m)}</span>
              </div>
              <div className="muted small member-dates">
                {'Created '}
                <ItemDate iso={m.created} label="Created" />
                {' · updated '}
                <ItemDate iso={m.newestChange} label="Updated" />
              </div>
              {m.facts.filter((f) => !shared.includes(f)).map((f) => <div key={f} className="muted small">{f}</div>)}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The details of the selected row: one finding, or a group (one project's folders) with what its
 * members share shown once and what differs listed per member.
 */
export function FindingInspector({ entry, kind, actions }: {
  entry: Entry;
  kind: ListName;
  actions: ListActions;
}): JSX.Element | null {
  const first = entry.members[0];
  if (first === undefined) {
    return null;
  }
  const single = entry.members.length === 1;
  const text = LIST_TEXT[kind];
  // For one finding every text applies to all its members, so nothing is attributed.
  const waits = attribute(entry, (m) => m.blockedBy);
  const warnings = attribute(entry, (m) => m.warnings);
  const shared = attribute(entry, (m) => m.facts).filter((f) => f.where.length === 0).map((f) => f.text);
  // A group shows its oldest Created and its newest Updated.
  const dates = single ? { created: first.created, updated: first.newestChange } : groupDates(entry.members);
  // A group of one stands alone in the list, so "Never suggest" names the item, not its project.
  const exclusion = single || first.group === null
    ? { kind: 'finding' as const, id: first.id }
    : { kind: 'group' as const, id: first.group.id };
  return (
    <aside className="insp" aria-label="Details">
      <InspectorHead
        tile={{ content: <Icon name={text.icon} />, className: `tone-${text.tone}` }}
        title={entry.title}
        summary={entrySummary(entry)}
      />
      {waits.length > 0 && <NoticeBanner tone="warn" icon="clock" title="Waits" lines={waits.map(attributedText)} />}
      {warnings.length > 0 && (
        <NoticeBanner tone="warn" icon="review" title="Before you remove" lines={warnings.map(attributedText)} />
      )}
      <section>
        <h3>{text.why}</h3>
        <p>{first.why}</p>
      </section>
      <section>
        <h3>After removal</h3>
        <p>{first.after}</p>
      </section>
      {shared.length > 0 && (
        <section>
          <h3>Checked on this Mac</h3>
          <ul className="facts">
            {shared.map((fact) => <li key={fact}><Icon name="check" size={14} />{fact}</li>)}
          </ul>
        </section>
      )}
      {single
        ? (
            <>
              <CommandBox finding={first} onCopy={actions.onCopyCommand} />
              <CleanupOptions key={first.id} finding={first} onCopy={actions.onCopyCommand} />
              <ToolCommand finding={first} onRun={actions.onRunCommand} />
            </>
          )
        : <Members entry={entry} kind={kind} shared={shared} onReveal={actions.onReveal} />}
      <Proof finding={first} onOpenSource={actions.onOpenSource} />
      <dl className="kv">
        {entry.displayPath !== null && (
          <>
            <dt>Location</dt>
            <dd className="mono">{entry.displayPath}</dd>
          </>
        )}
        <dt>Created</dt>
        <dd data-testid="detail-created"><ItemDate iso={dates.created} label={single ? 'Created' : 'Created (the oldest)'} /></dd>
        <dt>Updated</dt>
        <dd data-testid="detail-updated"><ItemDate iso={dates.updated} label={single ? 'Updated' : 'Updated (the newest)'} /></dd>
        <dt>Removal</dt>
        <dd>{single ? removalText(first, kind) : groupRemovalText(entry, kind)}</dd>
        <CustomOrigin finding={first} />
        <dt>Rule</dt>
        <dd className="mono">{`${first.ruleId} v${first.ruleVersion}`}</dd>
      </dl>
      {single && first.displayPath !== null && (
        <div>
          <button type="button" className="btn sm" onClick={() => { actions.onReveal(first.id); }}>Show in Finder</button>
        </div>
      )}
      <NeverSuggest item={exclusion} ruleId={first.ruleId} onExclude={actions.onExclude} />
    </aside>
  );
}
