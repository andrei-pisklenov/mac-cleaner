import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import { makeTempDir } from '@mac-cleaner/core/testing';
import { describe, expect, it } from 'vitest';

import { classifyProbes, fullDiskAccessProbes } from './fullDiskAccess.ts';

describe('classifyProbes', () => {
  it('reports granted when any probe was readable', () => {
    expect(classifyProbes(['ENOENT', 'ok', 'EPERM'])).toBe('granted');
  });

  it('reports denied when macOS refused at least one probe', () => {
    expect(classifyProbes(['ENOENT', 'EPERM'])).toBe('denied');
  });

  it('reports unknown when nothing proves either way', () => {
    expect(classifyProbes(['ENOENT', 'EACCES', 'unknown'])).toBe('unknown');
    expect(classifyProbes([])).toBe('unknown');
  });
});

describe('fullDiskAccessProbes', () => {
  it('only looks inside the given home and the system privacy folder', async () => {
    const home = await makeTempDir('mac-cleaner-fda-');
    await mkdir(path.join(home, 'Library', 'Safari'), { recursive: true });
    const probes = fullDiskAccessProbes(home);
    for (const probe of probes) {
      const inHome = probe.path.startsWith(`${home}${path.sep}`);
      expect(inHome || probe.path === '/Library/Application Support/com.apple.TCC').toBe(true);
    }
  });
});
