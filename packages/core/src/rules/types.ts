import type { SystemProbe } from '../system/probe.ts';

export type ListName = 'safe' | 'review' | 'system';

export interface Source {
  /**
   * official: the vendor's documentation, help page, README or man page.
   * source-code: the owning project's code. forum: an answer on the vendor's own forum.
   */
  kind: 'official' | 'source-code' | 'forum';
  title: string;
  url: string;
}

export type RuleAction =
  /** Move each found path to quarantine (or the Trash), restorable. */
  | { kind: 'quarantine' }
  /** Run the owning tool's own command. It cannot be undone. */
  | { kind: 'command'; tool: readonly string[]; args: readonly string[]; permanent: true }
  /** Only show it, with the command the user can run. */
  | { kind: 'report'; command?: string };

interface CleanupOptionBase {
  /** Stable and unique within the item: `volumes/one`, `models/one/<name>`. */
  id: string;
  /** The ID of the rule's declared option this one comes from; the same as `id` for a fixed one. */
  template: string;
  /** The heading it is shown under ("Volumes"). */
  group: string;
  title: string;
  /** Exactly what is shown and copied. Never run by the app or the command line. */
  command: string;
  /** The word in the command the user replaces with a real name. */
  replace?: string;
}

/** A command that only shows something, such as the names another option needs. */
export interface ListingOption extends CleanupOptionBase {
  effect: 'lists';
  shows: string;
}

/** A command that deletes for good; all its explanations are required (constitution V). */
export interface DeletingOption extends CleanupOptionBase {
  effect: 'deletes';
  deletes: string;
  stays: string;
  /** Whether the tool asks before it deletes. */
  asksFirst: boolean;
  /** Whether and how the data can be had again. */
  getBack: string;
  warning?: string;
  /** The space it frees, null when it is not known; left out where it cannot be said beforehand. */
  frees?: number | null;
}

/**
 * One way the user can clean an item in Terminal, for tools that delete for good
 * (specs/20261228-145953-cleanup-commands/). Text only: nothing in this project runs it.
 */
export type CleanupOption = ListingOption | DeletingOption;

/**
 * What a rule's roots(), claims() and find() get: the home folder, the environment and the system
 * probe of one scan, or of one removal re-check.
 */
export interface ScanContext {
  /** The user's home folder, resolved with realPath. Rules never read it from the environment. */
  home: string;
  /** Environment variables, as given to the scan (a GUI app gets far fewer than a shell). */
  env: Readonly<Record<string, string | undefined>>;
  /** Numeric user ID of the current user; candidates must be owned by it. */
  uid: number;
  system: SystemProbe;
  now: Date;
  signal?: AbortSignal;
  /**
   * Days without a change after which a project counts as inactive (the app's Settings).
   * Removal must pass the same value as the scan, or the rule's re-check finds something else.
   * Rules fall back to their own default when it is not set.
   */
  staleProjectDays?: number;
  /** The same for projects in a linked git worktree, which are usually done sooner (the app's Settings). */
  staleWorktreeDays?: number;
  /**
   * Folders that hold installed apps, for rules that look for an installed app by its files.
   * Defaults to /Applications and ~/Applications; tests pass fixture folders.
   */
  appFolders?: readonly string[];
  /**
   * The folder that stands for `/` when a rule reads outside the home folder (the System rules'
   * `/Library` and `/private/var/log`, uv's `/etc/uv/uv.toml`). Defaults to `/`; tests and the smoke
   * test pass a fixture folder, so they never read the real ones.
   */
  systemRoot?: string;
}

export interface Candidate {
  /** Stable within the rule, used in the finding ID (for example the path relative to home). */
  key: string;
  /** Overrides the rule title for this candidate. */
  title?: string;
  /**
   * The path the finding stands for. The scanner checks it against `roots` before it is reported,
   * and measures it for the size. Quarantine rules must set it; report rules may.
   */
  path?: string;
  /**
   * For findings without a path (tool commands, reports): the size to show, what the tool reports
   * or what the rule measured. Left out when the size is not known beforehand (pnpm store prune,
   * Time Machine snapshots) or could not be measured at all: the finding is then "Size unknown"
   * (`sizeUnknown`, constitution V), never 0.
   */
  bytes?: number;
  /**
   * For findings without a path: `bytes` is a lower bound, because some parts could not be
   * measured (shown as "at least"). Findings with a path get this from the scanner's measuring.
   */
  bytesPartial?: true;
  /**
   * For command rules: the folder the tool works on (checked by the rule to be inside the home
   * folder). Removal measures it before and after the command and reports the difference as freed.
   */
  measuredPath?: string;
  /**
   * For Docker command rules: the local endpoint (`unix://` socket) the rule asked. Removal runs
   * the command with `docker --host <endpoint>` from its re-check, so the command acts on the
   * engine that was checked even if the current Docker context changes in between.
   */
  dockerHost?: string;
  /**
   * The size is part of something else the scan shows (Docker's disk: the Apps list and the other
   * Docker items), so no total may add it. The item itself still shows it.
   */
  countedElsewhere?: true;
  /** What the scan checked or found, shown as evidence. Only facts that were actually checked. */
  facts: string[];
  /** The rule's cleanup options that apply to this item, narrowest first; the scanner checks them. */
  cleanup?: readonly CleanupOption[];
  /** A step before those commands ("Open Docker Desktop first"), or why there are none. */
  cleanupNote?: string;
  /** Why it cannot be removed right now (for example an app is running). Empty when it can. */
  blockedBy: string[];
  /** Extra risks found for this item (for example global packages installed in a Node version). */
  warnings?: string[];
  /**
   * The warnings already say that the item's files are shared with a store outside it (pnpm's hard
   * links), so the scanner does not add its own "hard-linked from outside" warning.
   */
  sharedWarningGiven?: true;
  /**
   * Items that belong together, such as the node_modules folders of one project. The app shows
   * them as one row with one confirmation; removal still checks and moves each item on its own.
   */
  group?: CandidateGroup;
}

export interface CandidateGroup {
  /** Stable within the rule (for example the project folder relative to home). */
  key: string;
  title: string;
  /** The folder the items belong to, for display. */
  path: string;
}

export type RuleOutcome =
  | { status: 'found'; candidates: Candidate[] }
  /** Looked, and nothing is there. */
  | { status: 'none'; reason: string }
  /** Could not look (no permission, tool missing, Docker not running). */
  | { status: 'not-checked'; reason: string };

/**
 * A cleanup rule: what it offers and why (shown with every finding), where it may look (`roots`),
 * and how it finds its candidates (`find`). The rules are listed in `rules/index.ts`.
 */
export interface Rule {
  id: string;
  /**
   * Set only by the custom rules loader (`custom-rules.ts`): a rule written for one Mac in
   * `rules/custom/`, not reviewed by the project. Global rules have none.
   */
  origin?: 'custom';
  /** Bumped when what the rule matches or does changes. */
  version: number;
  list: ListName;
  title: string;
  /** Why it is safe (or what the risk is), in plain words. */
  why: string;
  /** What happens after removal. */
  after: string;
  /**
   * What one item of this rule's groups is called ("report", "file"), when a group is not a set of
   * folders: the window counts a group's items with it ("12 reports"). Defaults to folder.
   */
  memberNoun?: { one: string; many: string };
  /** Review rules: what the user accepts by removing it. Shown as "Before you remove". */
  risk?: string;
  /** When no source exists: why the rule was written anyway. Shown instead of proof links. */
  reasoning?: string;
  action: RuleAction;
  /**
   * Every command its items may show for the user to run in Terminal, with placeholders for names.
   * Global rules only; instead of a report action's single `command`.
   */
  cleanup?: readonly CleanupOption[];
  sources: readonly Source[];
  /** Link to the rule's section in docs/rules-evidence.md. */
  evidence: string;
  /**
   * Folders this rule may propose paths in. The scanner rejects any candidate path that is not
   * strictly inside one of them (after resolving links), so a bug in find() cannot reach
   * anything else.
   */
  roots: (ctx: ScanContext) => Promise<readonly string[]> | readonly string[];
  /**
   * Folders this rule speaks for, offered or not (for example a tool's whole cache folder while the
   * tool runs). Catch-all rules such as `app-caches/unnamed` leave them, and everything inside or
   * around them, to this rule. Only needed for rules whose folders lie in a place a catch-all
   * rule looks at.
   */
  claims?: (ctx: ScanContext) => Promise<readonly string[]> | readonly string[];
  find: (ctx: ScanContext) => Promise<RuleOutcome>;
}

/**
 * A rule written for one Mac in `rules/custom/` (constitution II): Needs review only, never a tool
 * command that deletes for good, its ID under `custom/`, its evidence in
 * docs/custom-rules-evidence.md. The loader checks all of it again and marks it custom.
 */
export type CustomRule = Omit<Rule, 'origin' | 'list' | 'action'> & {
  list: 'review';
  action: Exclude<RuleAction, { kind: 'command' }>;
};
