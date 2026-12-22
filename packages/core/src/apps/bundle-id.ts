/** True for strings shaped like a bundle ID (letters, digits, dots, hyphens). */
export function isBundleId(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9.-]{0,254}$/.test(value);
}

/**
 * True for a bundle ID in reverse-DNS form (`com.vendor.App`): at least three labels, the shape the
 * leftovers rules require of an app's bundle ID (looksLikeAppBundleId in rules/shared/bundle-ids.ts,
 * without its exclusions for Apple's and tools' names). Only such an ID names an app's own data
 * places: the app's Info.plist chooses its ID, and a short one such as `Google` would name the folders
 * of another vendor's apps.
 */
export function isReverseDnsBundleId(value: string): boolean {
  return value.length <= 255 && /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+){2,}$/.test(value);
}
