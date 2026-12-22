import type { Source } from './types.ts';

/** Sources several rules share. Each was opened and checked; see docs/rules-evidence.md. */
export const APPLE_LIBRARY_CACHES: Source = {
  kind: 'official',
  title: 'macOS Library Directory Details | Apple',
  url: 'https://developer.apple.com/library/archive/documentation/FileManagement/Conceptual/FileSystemProgrammingGuide/MacOSXDirectories/MacOSXDirectories.html',
};

export const EVIDENCE = 'docs/rules-evidence.md';

/** Where custom rules (rules/custom/) keep their evidence sections. */
export const CUSTOM_EVIDENCE = 'docs/custom-rules-evidence.md';
