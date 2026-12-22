// The folders apps are installed in, and the apps in them.
import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';

/** /Applications and ~/Applications: where the inventory, app removal and the rules look for apps. */
export function defaultAppFolders(home: string): string[] {
  return ['/Applications', path.join(home, 'Applications')];
}

/** Every .app in the given folders, and one folder level below (Utilities, vendor folders). */
export async function findApps(folders: readonly string[]): Promise<string[]> {
  const apps: string[] = [];
  for (const folder of folders) {
    let names: string[];
    try {
      names = await readdir(folder);
    } catch {
      continue;
    }
    for (const name of names.sort()) {
      const full = path.join(folder, name);
      if (name.endsWith('.app')) {
        apps.push(full);
        continue;
      }
      const stats = await lstat(full).catch(() => null);
      if (stats?.isDirectory() === true && !name.startsWith('.')) {
        const inner = await readdir(full).catch(() => [] as string[]);
        apps.push(...inner.filter((n) => n.endsWith('.app')).sort().map((n) => path.join(full, n)));
      }
    }
  }
  return apps;
}
