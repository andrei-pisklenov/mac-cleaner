import { chmod, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { makeTempDir } from '@mac-cleaner/core/testing';
import { describe, expect, it } from 'vitest';

import { newSystemProbe } from './systemProbe.ts';

/** A fake home with an executable at ~/.local/bin/uv, where the uv rule looks first. */
async function homeWithTool(): Promise<{ home: string; tool: string }> {
  const home = await makeTempDir('mac-cleaner-probe-');
  const tool = path.join(home, '.local', 'bin', 'uv');
  await mkdir(path.dirname(tool), { recursive: true });
  await writeFile(tool, '#!/bin/sh\necho ran\n');
  await chmod(tool, 0o755);
  return { home, tool };
}

describe('newSystemProbe', () => {
  it('runs a tool from the fake home only when homeTools is set (a run from source)', async () => {
    const { home, tool } = await homeWithTool();
    expect((await newSystemProbe(home, { isolated: true, homeTools: true }).runTool([tool], []))?.stdout.trim()).toBe('ran');
  });

  it('never runs a program planted in the fake home otherwise (the packaged app)', async () => {
    const { home, tool } = await homeWithTool();
    expect(await newSystemProbe(home, { isolated: true, homeTools: false }).runTool([tool], [])).toBeNull();
    expect(await newSystemProbe(home, { isolated: true }).runTool([tool], [])).toBeNull();
  });

  it('still runs the read-only system tools in an isolated probe', async () => {
    const { home } = await homeWithTool();
    const out = await newSystemProbe(home, { isolated: true }).runTool(['/usr/bin/sw_vers'], ['-productVersion']);
    expect(out?.exitCode).toBe(0);
  });
});
