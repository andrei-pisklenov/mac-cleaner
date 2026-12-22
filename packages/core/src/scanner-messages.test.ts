import { describe, expect, it } from 'vitest';

import type { Rule, ScanContext } from './rules/types.ts';
import { scan } from './scanner.ts';
import { fakeSystem } from './testing/fake-system.ts';
import { makeTempDir } from './testing/fixture.ts';

async function context(): Promise<ScanContext> {
  const home = await makeTempDir('mac-cleaner-home-');
  return { home, env: {}, uid: process.getuid?.() ?? 0, system: fakeSystem(), now: new Date() };
}

function ruleThrowing(error: (home: string) => Error): Rule {
  return {
    id: 'test/throws',
    version: 1,
    list: 'safe',
    title: 'Test',
    why: 'w',
    after: 'a',
    action: { kind: 'quarantine' },
    sources: [],
    evidence: 'e',
    roots: (ctx) => [ctx.home],
    find: (ctx) => Promise.reject(error(ctx.home)),
  };
}

describe('scan problem messages', () => {
  it('write the home folder as ~, also when the message ends with it, and leave a sibling folder alone', async () => {
    const ctx = await context();
    const rule = ruleThrowing((home) => new Error(`cannot read ${home}x/notes, then gave up on ${home}`));
    const report = await scan([rule], ctx);
    expect(report.errors).toEqual([
      { ruleId: 'test/throws', message: `cannot read ${ctx.home}x/notes, then gave up on ~` },
    ]);
  });

  it('do the same for a rule that had no permission', async () => {
    const ctx = await context();
    const rule = ruleThrowing((home) => Object.assign(new Error(`EACCES: permission denied, scandir '${home}'`), {
      code: 'EACCES',
    }));
    const report = await scan([rule], ctx);
    expect(report.notChecked[0]?.message).toMatch(/permission denied, scandir '~'$/);
    expect(report.notChecked[0]?.message).not.toContain(ctx.home);
  });
});
