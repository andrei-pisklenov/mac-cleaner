// The safety policy for every path a rule proposes: the scanner applies it to each candidate, and
// the removal guard applies it again right before anything moves. Rules only propose; this decides.
import { lstat } from 'node:fs/promises';

import { contentsDenied, deniedReason } from './deny.ts';
import { isStrictlyInside } from './paths.ts';
import { realPath, realPathOrNull } from './realpath.ts';
import type { ListName, Rule, ScanContext } from './rules/types.ts';

/** The root user, which owns most of `/Library` and `/private/var/log`. */
const ROOT_UID = 0;

/**
 * Whether a path owned by `ownerUid` may be listed. Home-folder lists offer only what the user
 * owns. The System list may also show what root owns (it is report only), but never what another
 * user owns.
 */
export function ownerAllowed(list: ListName, ownerUid: number, ctxUid: number): boolean {
  return ownerUid === ctxUid || (list === 'system' && ownerUid === ROOT_UID);
}

type PathCheck = { ok: true; real: string; device: number; inode: number } | { ok: false; reason: string };

/**
 * Checks `candidate` against the policy above: the scanner, the removal guard and app removal all
 * call it. Returns the real path, device and inode, or why the path is refused (a reason that
 * follows "it").
 */
export async function checkCandidatePath(
  candidate: string,
  realRoots: readonly string[],
  ctx: ScanContext,
  list: ListName,
): Promise<PathCheck> {
  let stats;
  try {
    stats = await lstat(candidate);
  } catch {
    return { ok: false, reason: 'does not exist' };
  }
  if (stats.isSymbolicLink()) {
    return { ok: false, reason: 'is a symbolic link' };
  }
  let real: string;
  try {
    real = await realPath(candidate);
  } catch {
    return { ok: false, reason: 'could not be resolved' };
  }
  // Only the System list (report only) may look outside the home folder.
  if (list !== 'system' && !isStrictlyInside(real, ctx.home)) {
    return { ok: false, reason: 'is outside your home folder' };
  }
  const root = realRoots.find((r) => isStrictlyInside(real, r));
  if (root === undefined) {
    return { ok: false, reason: 'is outside the folders this rule may use' };
  }
  try {
    if ((await lstat(root)).dev !== stats.dev) {
      return { ok: false, reason: 'is on a different disk than the folder it belongs to' };
    }
  } catch {
    return { ok: false, reason: 'belongs to a folder that could not be read' };
  }
  const denied = deniedReason(real, ctx.home);
  if (denied !== null) {
    return { ok: false, reason: denied };
  }
  if (!ownerAllowed(list, stats.uid, ctx.uid)) {
    return { ok: false, reason: list === 'system' ? 'is owned by neither you nor the system' : 'is not owned by you' };
  }
  return { ok: true, real, device: stats.dev, inode: stats.ino };
}

/** The rule's roots as real paths, without roots that do not exist or whose contents are protected. */
export async function resolveRoots(rule: Rule, ctx: ScanContext): Promise<string[]> {
  const declared = await rule.roots(ctx);
  const resolved = await Promise.all(declared.map(realPathOrNull));
  return resolved.filter((root): root is string => root !== null && !contentsDenied(root, ctx.home));
}
