// The scan report as the window sees it: findings and apps with ~ paths, referred to by ID.
import type { FullDiskAccess } from './app.ts';

export type ListName = 'safe' | 'review' | 'system';

export interface SourceView {
  kind: 'official' | 'source-code' | 'forum';
  title: string;
  url: string;
}

interface CleanupOptionBaseView {
  /** Names the option when its command is copied. */
  id: string;
  /** The heading it is shown under ("Volumes"). */
  group: string;
  title: string;
  command: string;
  /** The word in the command the user replaces with a real name. */
  replace: string | null;
}

/** One command the user can run in Terminal to clean an item; the app only shows and copies it. */
export type CleanupOptionView = CleanupOptionBaseView & (
  | { effect: 'lists'; shows: string }
  | {
    effect: 'deletes';
    deletes: string;
    stays: string;
    asksFirst: boolean;
    getBack: string;
    warning: string | null;
    /** The space it frees, null when unknown; absent when it cannot be said beforehand. */
    frees?: number | null;
  }
);

export interface FindingView {
  id: string;
  ruleId: string;
  ruleVersion: number;
  list: ListName;
  title: string;
  /** Path with ~ for the home folder, for display only. */
  displayPath: string | null;
  bytes: number;
  files: number | null;
  /** Updated: the newest change of anything inside, ISO date. */
  newestChange: string | null;
  /** Created: when the item itself was made (its birth time), ISO date; null without a path or when unknown. */
  created: string | null;
  /** The size is a lower bound ("≥"): some parts could not be read or measured. */
  partial: boolean;
  /** The size could not be measured at all (`bytes` is 0): shown as "Size unknown". */
  sizeUnknown: boolean;
  facts: string[];
  blockedBy: string[];
  /** What you accept by removing it ("Before you remove"). */
  warnings: string[];
  /** For report-only items: the command you can run yourself. */
  command: string | null;
  /** For tool-command items: the command the app runs when you choose it on its own (from the rule). */
  toolCommand: string | null;
  /** quarantine: restorable; permanent: the owning tool deletes it for good; report: shown only. */
  removal: 'quarantine' | 'permanent' | 'report';
  why: string;
  after: string;
  sources: SourceView[];
  /** When the rule has no source: why it exists. */
  reasoning: string | null;
  /** Section of docs/rules-evidence.md (or docs/custom-rules-evidence.md for a custom rule) in the repository. */
  evidence: string;
  /** The rule is a custom rule (rules/custom/): written on this Mac, not reviewed by the project. */
  custom: boolean;
  /** Findings that belong together (one project's node_modules folders): one row, one confirmation. */
  group: { id: string; title: string; displayPath: string; noun: NounView } | null;
  /** From a place macOS privacy protection guards: in quarantine, other programs could read it. */
  privacyProtected: boolean;
  /** The size is part of something else the scan shows (Docker's disk): no total may add it. */
  countedElsewhere: boolean;
  /** The commands the user can run to clean it, narrowest first in each group; empty for most items. */
  cleanup: CleanupOptionView[];
  /** A step before those commands, or why there are none. */
  cleanupNote: string | null;
}

/** What one item of a group is called: folder by default, "report" for old crash reports. */
export interface NounView {
  one: string;
  many: string;
}

export type MatchKind = 'app' | 'bundle-id' | 'known' | 'jetbrains' | 'name';

export interface AppPartView {
  /** Used with revealFinding to show it in Finder. */
  id: string;
  displayPath: string;
  label: string;
  match: MatchKind;
  /** Strong matches belong to the app for sure; name matches are only a guess. */
  strong: boolean;
  bytes: number;
  newestChange: string | null;
  /** When the folder (or the app) itself was created, ISO date, or null. */
  created: string | null;
  /**
   * Another app uses this folder too (two JetBrains builds), or that could not be ruled out: never
   * removed with this app.
   */
  sharedWith: string | null;
  /** In a place macOS privacy protection guards (a sandbox container): in quarantine, others could read it. */
  privacyProtected: boolean;
  /** What it holds that may exist nowhere else (Docker's volumes): Remove app starts with it unticked. */
  holds: string | null;
}

export interface AppView {
  id: string;
  name: string;
  bundleId: string | null;
  version: string | null;
  displayPath: string;
  origin: 'app-store' | 'homebrew' | 'macos' | 'other';
  homebrewCask: string | null;
  /** From Spotlight; null means unknown, never "unused". */
  lastUsed: string | null;
  useCount: number | null;
  running: boolean | null;
  hasExtensions: boolean;
  partOfMacOS: boolean;
  appBytes: number;
  dataBytes: number;
  possibleBytes: number;
  totalBytes: number;
  dataNewestChange: string | null;
  parts: AppPartView[];
}

export interface ProblemView {
  ruleId: string;
  ruleTitle: string;
  message: string;
}

/** Items left out because the user chose "Never suggest this", per list. */
export interface HiddenView {
  list: ListName;
  items: number;
  bytes: number;
}

export interface ScanReportView {
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  rulesVersion: number;
  ruleCount: number;
  /** Custom rules among `ruleCount` (rules/custom/); 0 on a clone without them. */
  customRuleCount: number;
  /** Without the excluded items; `hidden` counts those. */
  findings: FindingView[];
  hidden: HiddenView[];
  notChecked: ProblemView[];
  nothingFound: ProblemView[];
  errors: ProblemView[];
  fullDiskAccess: FullDiskAccess;
  apps: AppView[];
}

export interface ScanProgress {
  /** rules: checking the cleanup rules; apps: measuring installed apps. */
  phase: 'rules' | 'apps';
  done: number;
  total: number;
  /** Title of the rule running now, or null when finished. */
  current: string | null;
  /** The folder macOS has not answered for during the last seconds, with ~, or null. */
  waitingFor: string | null;
}

export type ScanResult =
  | { status: 'done'; report: ScanReportView }
  | { status: 'cancelled' }
  | { status: 'busy' }
  | { status: 'failed'; message: string };
