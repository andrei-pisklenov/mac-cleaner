import { mkdir, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { actionLogFile } from '../removal/journal.ts';
import { makeTempDir } from '../testing/fixture.ts';
import { readActionLog } from './history.ts';

async function homeWithLog(lines: readonly string[]): Promise<string> {
  const home = await makeTempDir('mac-cleaner-history-');
  const log = actionLogFile(home);
  await mkdir(path.dirname(log), { recursive: true });
  await writeFile(log, `${lines.join('\n')}\n`);
  return home;
}

describe('readActionLog', () => {
  it('never reads a log that is a link, even one with valid lines (specs/20261221-122204-data-files-no-links/)', async () => {
    const elsewhere = await homeWithLog([JSON.stringify({ at: '2026-12-01T10:00:00.000Z', event: 'purge', bytes: 5 })]);
    expect(await readActionLog(elsewhere, { last: 300 })).toHaveLength(1);
    const home = await makeTempDir('mac-cleaner-history-');
    await mkdir(path.dirname(actionLogFile(home)), { recursive: true });
    await symlink(actionLogFile(elsewhere), actionLogFile(home));
    expect(await readActionLog(home, { last: 300 })).toEqual([]);
  });

  it('is empty without a log', async () => {
    expect(await readActionLog(await makeTempDir('mac-cleaner-history-'), { last: 300 })).toEqual([]);
  });

  it('reads the fields History shows, newest first', async () => {
    const home = await homeWithLog([
      JSON.stringify({ at: '2026-12-01T10:00:00Z', event: 'request', runId: 'r1', source: 'cli' }),
      JSON.stringify({
        at: '2026-12-01T10:00:01Z',
        event: 'purge',
        runId: 'r1',
        findingId: 'f1',
        path: '~/a',
        bytes: 10,
        reason: 'chosen',
        groupId: 'project-artifacts/node-modules#workspace/app',
        groupTitle: 'app',
        source: 'app',
        freeBefore: 100,
        freeAfter: 130,
      }),
    ]);
    expect(await readActionLog(home, { last: 300 })).toEqual([
      {
        at: '2026-12-01T10:00:01Z',
        event: 'purge',
        runId: 'r1',
        findingId: 'f1',
        path: '~/a',
        bytes: 10,
        reason: 'chosen',
        group: { id: 'project-artifacts/node-modules#workspace/app', title: 'app' },
        source: 'app',
        freeGain: 30,
      },
      {
        at: '2026-12-01T10:00:00Z',
        event: 'request',
        runId: 'r1',
        findingId: null,
        path: null,
        bytes: null,
        reason: null,
        group: null,
        source: 'cli',
        freeGain: null,
      },
    ]);
  });

  it('takes the last lines first, then skips the damaged ones among them', async () => {
    const home = await homeWithLog([
      JSON.stringify({ event: 'request' }),
      '{"event": "trash"',
      'null',
      JSON.stringify({ event: 'restore', source: 'someone', bytes: '5' }),
    ]);
    const entries = await readActionLog(home, { last: 3 });
    expect(entries.map((e) => [e.event, e.source, e.bytes, e.at])).toEqual([['restore', null, null, '']]);
  });
});
