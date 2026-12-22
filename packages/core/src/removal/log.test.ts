import { describe, expect, it } from 'vitest';

import { realIo } from './journal.ts';
import { logEvent } from './log.ts';
import { fixture, logLines } from './test-fixture.ts';

describe('the action log', () => {
  it('writes the home folder in a reason as ~, as it does for paths', async () => {
    const f = await fixture();
    await logEvent(f.home, realIo, 'error', { reason: `EACCES: permission denied, rename '${f.home}/cache/tool' -> '${f.home}/.Trash/tool'` });
    expect((await logLines(f.home)).at(-1)?.['reason']).toBe('EACCES: permission denied, rename \'~/cache/tool\' -> \'~/.Trash/tool\'');
    expect(JSON.stringify(await logLines(f.home))).not.toContain(f.home);
  });
});
