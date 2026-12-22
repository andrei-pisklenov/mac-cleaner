// The first check of an ID that comes from the window: a non-empty string of a sane length. The
// ID is then looked up in the latest scan or record; it is never used as a path.

/** Longer than any finding, group, rule, app or app part ID the main process hands out. */
export const MAX_ID_LENGTH = 1000;

/** The value as an ID, or null when it cannot be one. */
export function idString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_ID_LENGTH ? value : null;
}
