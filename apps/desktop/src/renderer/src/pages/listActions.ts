// What the findings lists and their details ask App to do; a file of its own so the list and
// the details panel share it without importing each other.
import type { ExclusionTargetView, RemovalMode } from '../../../shared/api.ts';

/** The callbacks of a findings list and its details panel. */
export interface ListActions {
  onSelect: (id: string) => void;
  onToggle: (id: string) => void;
  onToggleAll: (ids: string[], on: boolean) => void;
  onRemove: (mode: RemovalMode) => void;
  /** Runs the tool's own command for one tool-command item, after its own confirmation. */
  onRunCommand: (id: string) => void;
  onReveal: (id: string) => void;
  onOpenSource: (url: string) => void;
  onCopyCommand: (id: string, optionId: string | null) => Promise<boolean>;
  /** "Never suggest this": hides the item, the project or the whole rule from now on. */
  onExclude: (target: ExclusionTargetView) => void;
  /** Opens Settings, where hidden items can be suggested again. */
  onOpenExclusions: () => void;
}
