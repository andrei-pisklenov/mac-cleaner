import type { JSX, ReactNode } from 'react';

/** The top of a details panel: a coloured tile, the title and a line of numbers under it. */
export function InspectorHead({ tile, title, summary }: {
  /** The tile's contents and its tone class, for example `tone-safe`. */
  tile: { content: ReactNode; className: string };
  title: string;
  summary: string;
}): JSX.Element {
  return (
    <div className="insp-head">
      <span className={`tile ${tile.className}`}>{tile.content}</span>
      <div>
        <h2>{title}</h2>
        <div className="muted num">{summary}</div>
      </div>
    </div>
  );
}
