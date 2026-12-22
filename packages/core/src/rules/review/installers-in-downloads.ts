import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';

import { formatNumber } from '../../format.ts';
import { daysSince } from '../helpers.ts';
import { EVIDENCE } from '../sources.ts';
import type { Candidate, Rule } from '../types.ts';

/** Installers older than this many days are offered. */
const MIN_AGE_DAYS = 30;

const INSTALLER = /\.(dmg|pkg)$/i;

/** Disk images macOS has mounted right now, from `hdiutil info` ("image-path : ..."). */
export function mountedImages(hdiutilInfo: string): Set<string> {
  const paths = new Set<string>();
  for (const line of hdiutilInfo.split('\n')) {
    const match = /^image-path\s*:\s*(.+)$/.exec(line.trim());
    if (match?.[1] !== undefined) {
      paths.add(match[1].trim());
    }
  }
  return paths;
}

export const installersInDownloads: Rule = {
  id: 'downloads/installers',
  // 2: a missing Downloads folder is "nothing found"; only one that cannot be read is "not checked".
  version: 2,
  list: 'review',
  title: 'Installers in Downloads',
  why: 'Disk images (.dmg) and packages (.pkg) you downloaded to install apps.',
  after: 'The installer file is gone. You can download it again from the vendor.',
  risk: 'These are your own downloads. Keep any you need to install an app again without internet, any you '
    + 'paid for, and versions the vendor no longer offers.',
  reasoning: 'No documentation covers this. Once an app is installed, macOS does not need its disk image or '
    + 'package again.',
  action: { kind: 'quarantine' },
  sources: [],
  evidence: `${EVIDENCE}#22-installer-disk-images-dmgpkg-in-downloads`,
  roots: (ctx) => [path.join(ctx.home, 'Downloads')],
  find: async (ctx) => {
    const downloads = path.join(ctx.home, 'Downloads');
    let names: string[];
    try {
      names = (await readdir(downloads)).filter((name) => INSTALLER.test(name));
    } catch (error: unknown) {
      return (error as NodeJS.ErrnoException).code === 'ENOENT'
        ? { status: 'none', reason: 'There is no Downloads folder' }
        : { status: 'not-checked', reason: 'The Downloads folder could not be read' };
    }
    if (names.length === 0) {
      return { status: 'none', reason: 'No installers in Downloads' };
    }
    const info = await ctx.system.runTool(['/usr/bin/hdiutil'], ['info'], 15_000);
    const mounted = info?.exitCode === 0 ? mountedImages(info.stdout) : null;
    const candidates: Candidate[] = [];
    for (const name of names) {
      const file = path.join(downloads, name);
      const stats = await lstat(file).catch(() => null);
      if (stats === null || (!stats.isFile() && !stats.isDirectory())) {
        continue; // Gone, or a link: not offered.
      }
      const ageDays = daysSince(ctx, stats.mtimeMs);
      if (ageDays < MIN_AGE_DAYS) {
        continue;
      }
      const blockedBy = mounted === null
        ? ['Could not check whether it is mounted']
        : mounted.has(file) ? ['It is mounted right now; eject it first'] : [];
      candidates.push({
        key: path.relative(ctx.home, file),
        title: name,
        path: file,
        facts: [`Unchanged for ${formatNumber(ageDays)} days (the file's modification date)`, ...(mounted !== null && !mounted.has(file) ? ['Not mounted'] : [])],
        blockedBy,
      });
    }
    return candidates.length === 0
      ? { status: 'none', reason: `No installers older than ${formatNumber(MIN_AGE_DAYS)} days` }
      : { status: 'found', candidates };
  },
};
