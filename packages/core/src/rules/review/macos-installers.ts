// "Install macOS <name>.app" in the Applications folders. Report only: the app lies outside the
// home folder (the scanner offers paths there only in the System list) and usually belongs to
// root, so the user removes it in Finder. Evidence: section 29.
import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { formatBytes } from '../../measure/size.ts';
import { isStrictlyInside, tildify } from '../../paths.ts';
import { appFolders, isRealFolder, measureFor } from '../helpers.ts';
import { EVIDENCE } from '../sources.ts';
import type { Candidate, Rule, RuleOutcome, ScanContext } from '../types.ts';

const INSTALLER = /^Install (?:macOS|OS X) (.+?)(?: beta)?\.app$/i;

/**
 * Major macOS version per name, as Apple lists them ("Find out which macOS your Mac is using").
 * The name is the only version the installer shows without opening its disk image: its own
 * CFBundleShortVersionString is the installer's version, not macOS's.
 */
const VERSIONS: Record<string, string> = {
  'golden gate': '27',
  'tahoe': '26',
  'sequoia': '15',
  'sonoma': '14',
  'ventura': '13',
  'monterey': '12',
  'big sur': '11',
  'catalina': '10.15',
  'mojave': '10.14',
  'high sierra': '10.13',
  'sierra': '10.12',
  'el capitan': '10.11',
  'yosemite': '10.10',
  // Older installers are named "Install OS X <name>.app" too; Lion's ("Install Mac OS X Lion.app")
  // does not match INSTALLER.
  'mavericks': '10.9',
  'mountain lion': '10.8',
};

/** "15.6.1" → "15"; "10.15.7" → "10.15": the part a name stands for. */
export function majorVersion(version: string): string | null {
  const parts = version.trim().split('.');
  if (parts.length === 0 || !parts.every((p) => /^\d+$/.test(p))) {
    return null;
  }
  return parts[0] === '10' ? parts.slice(0, 2).join('.') : parts[0] ?? null;
}

function compareVersions(a: string, b: string): number {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    const diff = (x[i] ?? 0) - (y[i] ?? 0);
    if (diff !== 0) {
      return diff;
    }
  }
  return 0;
}

/** What the installer's version means next to the running one, as a fact. */
export function versionFact(name: string, installerVersion: string | undefined, running: string | null): string {
  if (installerVersion === undefined) {
    return `Installs macOS ${name}; its version is not known to Mac Cleaner, so it was not compared with yours`;
  }
  const label = `macOS ${name} (${installerVersion})`;
  const major = running === null ? null : majorVersion(running);
  if (running === null || major === null) {
    return `Installs ${label}; the running macOS version could not be read`;
  }
  const order = compareVersions(installerVersion, major);
  if (order < 0) {
    return `Installs ${label}, older than the macOS ${running} you run`;
  }
  if (order > 0) {
    return `Installs ${label}, newer than the macOS ${running} you run: it may be an upgrade you have not installed yet`;
  }
  return `Installs ${label}, the same version as the macOS ${running} you run`;
}

export const macosInstallers: Rule = {
  id: 'installers/macos',
  // 2: an installer whose size could not be measured has an unknown size, not 0, and one with
  // unreadable files a lower bound; Mavericks and Mountain Lion installers are compared too.
  version: 2,
  list: 'review',
  title: 'macOS installer',
  why: 'An "Install macOS" app downloaded from Apple. Apple keeps it in Applications only so you can install '
    + 'that macOS later or make a bootable installer with it; afterwards Apple says you can delete it.',
  after: 'To install that macOS again or make a bootable USB drive, you download it again from Apple (12 GB or '
    + 'more). Drag it to the Trash in Finder, which asks for your password when the installer belongs to the '
    + 'system; Mac Cleaner only shows it.',
  risk: 'Apple may no longer offer an older macOS through the App Store. Keep it if you need it to install that '
    + 'version on another Mac or make a bootable installer.',
  action: { kind: 'report' },
  sources: [
    { kind: 'official', title: 'How to create a bootable installer for macOS | Apple Support', url: 'https://support.apple.com/en-us/101578' },
    { kind: 'official', title: 'How to download and install macOS | Apple Support', url: 'https://support.apple.com/en-us/102662' },
    { kind: 'official', title: 'Find out which macOS your Mac is using | Apple Support', url: 'https://support.apple.com/en-us/109033' },
  ],
  evidence: `${EVIDENCE}#29-install-macos-nameapp-installers-in-applications`,
  roots: () => [],
  find: async (ctx: ScanContext): Promise<RuleOutcome> => {
    const found: { path: string; name: string }[] = [];
    for (const folder of appFolders(ctx)) {
      for (const entry of (await readdir(folder).catch(() => [] as string[])).sort()) {
        const match = INSTALLER.exec(entry);
        const full = path.join(folder, entry);
        if (match?.[1] !== undefined && await isRealFolder(full)) {
          found.push({ path: full, name: match[1] });
        }
      }
    }
    if (found.length === 0) {
      return { status: 'none', reason: 'No macOS installers in the Applications folders' };
    }
    const swVers = await ctx.system.runTool(['/usr/bin/sw_vers'], ['-productVersion'], 5_000);
    const running = swVers?.exitCode === 0 && majorVersion(swVers.stdout) !== null ? swVers.stdout.trim() : null;
    const candidates: Candidate[] = [];
    for (const installer of found) {
      const size = await measureFor(ctx, installer.path).catch(() => null);
      const facts = [
        versionFact(installer.name, VERSIONS[installer.name.toLowerCase()], running),
        `In ${tildify(installer.path, ctx.home)}`,
      ];
      if (size === null || size.unreadable > 0) {
        facts.push(size === null ? 'Its size could not be measured' : `At least ${formatBytes(size.bytes)}: some files could not be read`);
      }
      candidates.push({
        key: isStrictlyInside(installer.path, ctx.home) ? path.relative(ctx.home, installer.path) : installer.path,
        title: path.basename(installer.path, '.app'),
        // Unknown when it could not be measured; a lower bound when some files could not be read.
        ...(size === null ? {} : { bytes: size.bytes }),
        ...(size !== null && size.unreadable > 0 ? { bytesPartial: true as const } : {}),
        facts,
        blockedBy: [],
      });
    }
    return { status: 'found', candidates };
  },
};
