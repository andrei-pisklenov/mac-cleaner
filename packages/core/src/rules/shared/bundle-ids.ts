// Telling an app's bundle ID from other bundle-ID-shaped names, and relating it to installed apps.
// Used by the leftovers rules and the unnamed caches rule.

/**
 * Generic top-level domains a bundle ID may start with. Two-letter country codes are accepted
 * too. Names starting with anything else (a team ID, `group.`, `jetbrains.`, `main.`) are not
 * app bundle IDs.
 */
const GENERIC_TLDS = new Set((
  'com org net edu gov info biz app dev tech xyz cloud software studio design systems page site online pro '
  + 'name mobi space tools works digital life one games run codes team company solutions network media'
).split(' '));

/** Prefixes owned by Apple that do not start with com.apple (Shortcuts came from Workflow). */
export const APPLE_PREFIXES = ['com.apple.', 'is.workflow.'];

/** Bundle-ID-style folders that command line tools keep; other rules or no app own them. */
const TOOL_FOLDERS = new Set(['com.amazonaws.jsii', 'org.swift.swiftpm', 'org.carthage.carthagekit']);

/** Hosting platforms that give many unrelated apps the same first two labels. */
const SHARED_VENDOR_PREFIXES = new Set(['com.electron', 'com.github', 'io.github', 'com.todesktop']);

/** True for names that look like an app's bundle ID and are not Apple's, a group's or a tool's. */
export function looksLikeAppBundleId(name: string): boolean {
  if (!/^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+){2,}$/.test(name) || name.length > 255) {
    return false;
  }
  const lower = name.toLowerCase();
  const tld = lower.split('.')[0] ?? '';
  if (!/^[a-z]{2}$/.test(tld) && !GENERIC_TLDS.has(tld)) {
    return false;
  }
  if (APPLE_PREFIXES.some((prefix) => lower.startsWith(prefix)) || TOOL_FOLDERS.has(lower)) {
    return false;
  }
  // Squirrel's update folders (<id>.ShipIt) belong to the update-downloads rule.
  return !lower.endsWith('.shipit');
}

/** The vendor part of a bundle ID: its first two labels, or three on shared hosting prefixes. */
export function vendorOf(bundleId: string): string {
  const labels = bundleId.toLowerCase().split('.');
  const two = labels.slice(0, 2).join('.');
  return SHARED_VENDOR_PREFIXES.has(two) ? labels.slice(0, 3).join('.') : two;
}

/**
 * Why the data named after `bundleId` may still belong to an installed app, or null when nothing
 * relates it to one: the same ID, a helper or extension of an installed app (its ID starts with
 * the app's ID), an app whose ID starts with this one, or another app from the same vendor.
 * `installed` holds the installed apps' bundle IDs in lower case; `bundleId` may be in any case.
 */
export function relatedInstalledApp(bundleId: string, installed: ReadonlySet<string>): string | null {
  const id = bundleId.toLowerCase();
  if (installed.has(id)) {
    return 'an installed app has this bundle ID';
  }
  const vendor = vendorOf(id);
  for (const other of installed) {
    if (id.startsWith(`${other}.`) || other.startsWith(`${id}.`)) {
      return `it belongs to the installed ${other}`;
    }
    if (vendorOf(other) === vendor) {
      return `another app from ${vendor} is installed (${other})`;
    }
  }
  return null;
}
