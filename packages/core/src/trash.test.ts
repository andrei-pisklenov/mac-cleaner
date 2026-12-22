import { chmod } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { trash } from './rules/safe/trash.ts';
import { testContext } from './rules/test-context.ts';
import type { ScanContext } from './rules/types.ts';
import { scan } from './scanner.ts';
import { writeTree } from './testing/fixture.ts';
import { listTrash, sizeTrash } from './trash.ts';

async function context(tree: Record<string, string | number | null>): Promise<ScanContext> {
  const ctx = await testContext();
  await writeTree(ctx.home, tree);
  return ctx;
}

describe('listTrash and sizeTrash (the app\'s sidebar line)', () => {
  it('tells a missing, an empty and an unreadable Trash apart', async () => {
    const missing = await context({});
    expect(await listTrash(missing.home)).toEqual({ status: 'missing' });
    const empty = await context({ '.Trash/.DS_Store': 10, '.Trash/.localized': 0 });
    expect(await listTrash(empty.home)).toMatchObject({ status: 'listed', names: [] });
    const locked = await context({ '.Trash/a': 10 });
    await chmod(path.join(locked.home, '.Trash'), 0o000);
    try {
      expect(await listTrash(locked.home)).toEqual({ status: 'unreadable' });
    } finally {
      await chmod(path.join(locked.home, '.Trash'), 0o755);
    }
  });

  it('measures the same bytes as the rule', async () => {
    const ctx = await context({ '.Trash/old.zip': 80_000, '.Trash/folder/a.txt': 20_000, '.Trash/.DS_Store': 10 });
    const listing = await listTrash(ctx.home);
    if (listing.status !== 'listed') {
      throw new Error('expected a listing');
    }
    expect(listing.names).toEqual(['folder', 'old.zip']);
    const size = await sizeTrash(listing);
    expect(size.unreadable).toBe(0);
    expect(size.bytes).toBe((await scan([trash], ctx)).findings[0]!.bytes);
  });

  it('gives a new signature when an item is added, and the same one while nothing changes', async () => {
    const ctx = await context({ '.Trash/a.txt': 100 });
    const first = await listTrash(ctx.home);
    const again = await listTrash(ctx.home);
    await writeTree(ctx.home, { '.Trash/b.txt': 100 });
    const after = await listTrash(ctx.home);
    if (first.status !== 'listed' || again.status !== 'listed' || after.status !== 'listed') {
      throw new Error('expected listings');
    }
    expect(again.signature).toBe(first.signature);
    expect(after.signature).not.toBe(first.signature);
  });

  it('stops when the measurement is cancelled', async () => {
    const ctx = await context({ '.Trash/a.txt': 100 });
    const listing = await listTrash(ctx.home);
    if (listing.status !== 'listed') {
      throw new Error('expected a listing');
    }
    await expect(sizeTrash(listing, AbortSignal.abort())).rejects.toThrow();
  });
});
