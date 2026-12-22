// Homebrew casks: which cask installed an app. Only reads. The inventory (the Apps list label and
// the remove dialog's "Homebrew uninstalls it") and app removal use this one check, so what the
// window promises and what removal does agree. One exception: removal refuses a cask that installed
// other apps too, which `brew uninstall --cask` would remove with it.
import { readdir, readlink } from 'node:fs/promises';
import path from 'node:path';

/** Where Homebrew keeps its casks: Apple silicon, then Intel. */
export const CASKROOMS: readonly string[] = ['/opt/homebrew/Caskroom', '/usr/local/Caskroom'];

const CASK = /^[a-z0-9][a-z0-9@.+-]{0,100}$/;

/** Every link from a cask to an app bundle: the cask's token and the bundle's path, in the order found. */
async function caskLinks(roots: readonly string[]): Promise<[token: string, bundle: string][]> {
  const links: [string, string][] = [];
  for (const root of roots) {
    for (const token of await readdir(root).catch(() => [] as string[])) {
      if (!CASK.test(token)) {
        continue;
      }
      for (const version of await readdir(path.join(root, token)).catch(() => [] as string[])) {
        const folder = path.join(root, token, version);
        for (const name of await readdir(folder).catch(() => [] as string[])) {
          if (!name.endsWith('.app')) {
            continue;
          }
          const link = await readlink(path.join(folder, name)).catch(() => null);
          if (link !== null) {
            links.push([token, path.resolve(folder, link)]);
          }
        }
      }
    }
  }
  return links;
}

/** What Homebrew's Caskroom says, read once: who installed each bundle, and every bundle of a cask. */
export interface CaskIndex {
  /**
   * The cask that installed each bundle, by the bundle's path. When two casks link to one bundle,
   * the first found wins: the inventory and removal need one token to name and to run.
   */
  owners: ReadonlyMap<string, string>;
  /**
   * Every bundle each cask links to, by token, with no first-wins: `brew uninstall --cask` removes
   * all of them, also one another cask links to as well.
   */
  bundles: ReadonlyMap<string, readonly string[]>;
}

/**
 * Every app bundle a cask installed. Homebrew keeps a link to each installed app in
 * Caskroom/<token>/<version>/; a cask counts only for the bundle that link points to. A name that
 * merely looks like a cask token is never enough: `brew uninstall` takes a token.
 */
export async function caskIndex(roots: readonly string[]): Promise<CaskIndex> {
  const owners = new Map<string, string>();
  const bundles = new Map<string, string[]>();
  for (const [token, bundle] of await caskLinks(roots)) {
    if (!owners.has(bundle)) {
      owners.set(bundle, token);
    }
    const list = bundles.get(token) ?? [];
    if (!list.includes(bundle)) {
      list.push(bundle);
    }
    bundles.set(token, list);
  }
  return { owners, bundles };
}
