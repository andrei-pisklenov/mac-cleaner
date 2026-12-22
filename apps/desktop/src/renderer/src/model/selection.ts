// Tick-box state of the lists and dialogs: sets of ticked IDs, never changed in place.

/** Ticks or clears `ids` in a set, for the master checkboxes. */
export function setAll<T>(current: ReadonlySet<T>, ids: readonly T[], on: boolean): Set<T> {
  const next = new Set(current);
  for (const id of ids) {
    if (on) {
      next.add(id);
    } else {
      next.delete(id);
    }
  }
  return next;
}

/** Ticks one item, or clears it when it was ticked. */
export function toggle<T>(current: ReadonlySet<T>, id: T): Set<T> {
  const next = new Set(current);
  if (next.has(id)) {
    next.delete(id);
  } else {
    next.add(id);
  }
  return next;
}
