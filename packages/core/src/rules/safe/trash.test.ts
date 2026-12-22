import { chmod, readdir } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { removeFindings } from '../../removal/guard.ts';
import { scan } from '../../scanner.ts';
import { writeTree } from '../../testing/fixture.ts';
import type { ScanContext } from '../types.ts';
import { trash } from './trash.ts';
import { testContext } from '../test-context.ts';

async function context(tree: Record<string, string | number | null>): Promise<ScanContext> {
  const ctx = await testContext();
  await writeTree(ctx.home, tree);
  return ctx;
}

describe('Trash', () => {
  it('reports what ~/.Trash holds, as report only', async () => {
    const ctx = await context({ '.Trash/old.zip': 80_000, '.Trash/folder/a.txt': 20_000, '.Trash/.DS_Store': 10 });
    const report = await scan([trash], ctx);
    expect(report.findings).toHaveLength(1);
    const finding = report.findings[0]!;
    expect(finding.action.kind).toBe('report');
    expect(finding.path).toBeUndefined();
    expect(finding.bytes).toBeGreaterThanOrEqual(100_000);
    expect(finding.facts[0]).toBe('2 items in ~/.Trash');
  });

  it('says the Trash is empty when only Finder\'s own files are there', async () => {
    const ctx = await context({ '.Trash/.DS_Store': 10 });
    expect((await scan([trash], ctx)).nothingFound[0]?.message).toMatch(/empty/);
  });

  it('is not checked when the Trash cannot be read', async () => {
    const ctx = await context({ '.Trash/a': 10 });
    await chmod(path.join(ctx.home, '.Trash'), 0o000);
    try {
      expect((await scan([trash], ctx)).notChecked[0]?.message).toMatch(/Full Disk Access/);
    } finally {
      await chmod(path.join(ctx.home, '.Trash'), 0o755);
    }
  });

  it('is never removed by the app, whatever is asked', async () => {
    const ctx = await context({ '.Trash/old.zip': 1000 });
    const report = await scan([trash], ctx);
    const id = report.findings[0]!.id;
    for (const mode of ['quarantine', 'permanent'] as const) {
      const request = { findingIds: [id], mode, runCommands: [id] };
      const result = await removeFindings({ ctx, rules: [trash], report }, request);
      const reason = expect.stringMatching(/shown only/) as unknown;
      const shownOnly = expect.objectContaining({ status: 'skipped', reason }) as unknown;
      expect(result.items).toEqual([shownOnly]);
    }
    expect(await readdir(path.join(ctx.home, '.Trash'))).toEqual(['old.zip']);
  });
});
