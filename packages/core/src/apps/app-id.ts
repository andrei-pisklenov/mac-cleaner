// The IDs the app inventory gives apps. Removing an app writes the ID to the action log, and the
// cleanup statistics recognise app removals by it, so both sides use these two functions.

const APP_ID_PREFIX = 'app:';

/** An app's ID from its bundle ID, or from its ~ path when it has none (never the absolute path). */
export function appId(key: string): string {
  return `${APP_ID_PREFIX}${key}`;
}

export function isAppId(id: string): boolean {
  return id.startsWith(APP_ID_PREFIX);
}
