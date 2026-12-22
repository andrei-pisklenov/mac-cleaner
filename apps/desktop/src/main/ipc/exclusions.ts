// "Never suggest this". The window names a target by kind and ID; what is stored (title, ~ path,
// rule) comes from the latest scan or the rules. Exclusions only hide findings, so the latest scan
// is filtered again and sent back.
import { IPC } from '../../shared/api.ts';
import type { ExclusionChangeView, ExclusionTargetView, ExclusionView } from '../../shared/api.ts';
import type { ScanService } from '../scanService.ts';
import type { SettingsStore } from '../settings.ts';
import type { Handle } from './trust.ts';
import { idString } from './validate.ts';

/** A target from the window: a kind and an ID, nothing else. */
export function exclusionTarget(input: unknown): ExclusionTargetView | null {
  if (typeof input !== 'object' || input === null) {
    return null;
  }
  const raw = input as Record<string, unknown>;
  const { kind } = raw;
  const id = idString(raw['id']);
  if ((kind !== 'finding' && kind !== 'group' && kind !== 'rule') || id === null) {
    return null;
  }
  return { kind, id };
}

/** Changes are saved by SettingsStore, which refuses them in a read-only smoke run. */
export function registerExclusionIpc(handle: Handle, scanner: ScanService, settings: SettingsStore): void {
  const list = (): ExclusionView[] => [...settings.exclusions].reverse().map((e) => ({
    kind: e.kind,
    id: e.id,
    title: e.title,
    displayPath: e.displayPath,
    ruleTitle: e.ruleTitle,
    addedAt: e.addedAt,
  }));
  const change = (): ExclusionChangeView => ({ exclusions: list(), report: scanner.reportView() });
  handle(IPC.exclusions, () => {
    return list();
  });
  handle(IPC.addExclusion, async (_event, input: unknown): Promise<ExclusionChangeView> => {
    const target = exclusionTarget(input);
    const exclusion = target === null ? null : scanner.describeExclusion(target, new Date());
    if (exclusion === null) {
      throw new Error('This item is not in the latest scan');
    }
    const others = settings.exclusions.filter((e) => !(e.kind === exclusion.kind && e.id === exclusion.id));
    await settings.saveExclusions([...others, exclusion]);
    return change();
  });
  handle(IPC.removeExclusion, async (_event, input: unknown): Promise<ExclusionChangeView> => {
    const target = exclusionTarget(input);
    if (target === null) {
      throw new Error('Unknown exclusion');
    }
    // Always possible, also for an item or rule that no longer exists.
    await settings.saveExclusions(settings.exclusions.filter((e) => !(e.kind === target.kind && e.id === target.id)));
    return change();
  });
}
