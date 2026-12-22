import { resolveToolLocation } from '../helpers.ts';
import { cacheFolderRule } from '../shared/cache-folder.ts';
import { EVIDENCE } from '../sources.ts';

/** Entries Homebrew keeps in its cache folder; at least one must be there. */
const MARKERS = ['api', 'downloads', 'Cask', '.cleaned'];

export const homebrewDownloads = cacheFolderRule({
  id: 'package-caches/homebrew',
  // 2: a cache folder that cannot be read is "not checked", not "nothing found"; waits while brew's
  // Ruby part (brew.rb, which does the downloading) runs, not only brew.sh.
  version: 2,
  title: 'Homebrew downloads',
  why: 'Installers Homebrew downloaded (brew --cache). Installed packages do not need them.',
  after: 'Homebrew downloads them again when you reinstall or upgrade. Installed versions are not touched.',
  sources: [{ kind: 'official', title: 'Manpage | Homebrew Documentation', url: 'https://docs.brew.sh/Manpage' }],
  evidence: `${EVIDENCE}#8-homebrew-download-cache-brew---cache-brew-cleanup`,
  location: (ctx) => resolveToolLocation(ctx, {
    configured: [{ value: ctx.env['HOMEBREW_CACHE'] ?? null, origin: 'HOMEBREW_CACHE' }],
    fallback: '~/Library/Caches/Homebrew',
    markers: MARKERS,
  }),
  subfolder: '',
  markers: MARKERS,
  markerLabel: 'Homebrew’s cache folders',
  toolLabel: 'Homebrew',
  // `brew` runs brew.sh, which execs Ruby with brew.rb for the command itself (install, upgrade).
  isTool: (proc) => /(^|\/)brew(\.sh|\.rb)?(\s|$)/.test(proc.commandLine),
});
