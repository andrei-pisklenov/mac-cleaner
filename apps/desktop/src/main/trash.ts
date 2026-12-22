// The only place the app reaches Finder's Trash. The removal guard in packages/core calls this
// after all its re-checks; nothing else may (ESLint bans trashItem and rename everywhere else).
/* eslint-disable no-restricted-syntax, no-restricted-imports --
   the guard's injected Trash: see the file comment */
import { randomUUID } from 'node:crypto';
import { mkdir, rename } from 'node:fs/promises';
import path from 'node:path';

import { shell } from 'electron';

import type { RunMode } from './runMode.ts';

export type Trasher = (target: string) => Promise<void>;

/** Finder's own move to the Trash (Put Back works). */
const finderTrash: Trasher = (target) => shell.trashItem(target);

/**
 * The smoke test's stand-in: shell.trashItem knows nothing about the fake home and would put its
 * items into the real Trash, so the fixture gets a ~/.Trash of its own. Each item gets a name of
 * its own there: two items with the same name (a project's two node_modules) moved in the same
 * millisecond must not land on one another.
 */
export function fixtureTrash(fixtureHome: string): Trasher {
  return async (target) => {
    if (!target.startsWith(`${fixtureHome}/`)) {
      throw new Error('The smoke test Trash takes only items from the fixture home');
    }
    const folder = path.join(fixtureHome, '.Trash');
    await mkdir(folder, { recursive: true });
    await rename(target, path.join(folder, `${path.basename(target)}-${randomUUID()}`));
  };
}

/**
 * A smoke run on the real home (screenshots). RemovalService refuses every removal there before
 * the Trash is reached (its `readOnly`); this Trash refuses as well, as a second guard.
 */
export const refusingTrash: Trasher = () => Promise.reject(new Error('Removal is off in a smoke run on the real home folder'));

/** The Trash of this run: Finder's in the app, the fixture's own on a fake home, none otherwise. */
export function trasherFor(mode: RunMode): Trasher {
  switch (mode.kind) {
    case 'app':
      return finderTrash;
    case 'fixture':
      return fixtureTrash(mode.home);
    case 'smoke-real-home':
      return refusingTrash;
  }
}
