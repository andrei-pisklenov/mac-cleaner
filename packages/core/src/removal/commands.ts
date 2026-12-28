// Tool commands: findings whose rule removes them by running the owning tool (docker, uv, pnpm).
// The tool deletes for good, so a command runs only when the user chose it on its own.
import { measure } from '../measure/measure.ts';
import { formatBytes } from '../measure/size.ts';
import { isLocalDockerHost, parseDockerSize } from '../rules/shared/docker-df.ts';
import { COMMAND_TOOLS, dockerCandidates, pnpmCandidates, uvCandidates } from '../rules/shared/tool-paths.ts';
import type { CommandTool, ToolCandidates } from '../rules/shared/tool-paths.ts';
import type { Rule, ScanContext } from '../rules/types.ts';
import type { Finding } from '../scanner.ts';
import type { JournalIo } from './journal.ts';
import type { FindAgain } from './find-again.ts';
import { logEvent, volumeFree } from './log.ts';
import { skip } from './quarantine.ts';
import type { ItemOutcome } from './quarantine.ts';

/**
 * The tools a rule's command may run, each with the only places it is looked for (no shell, no
 * PATH). A rule naming any other tool is refused.
 */
const TOOL_LOCATIONS: Readonly<Record<CommandTool, ToolCandidates>> = {
  docker: dockerCandidates,
  uv: uvCandidates,
  pnpm: pnpmCandidates,
};

function isCommandTool(name: string | undefined): name is CommandTool {
  return (COMMAND_TOOLS as readonly (string | undefined)[]).includes(name);
}

/** Docker can take a long time on a large cache; past this, it is reported as unfinished. */
const COMMAND_TIMEOUT_MS = 20 * 60_000;

export interface AcceptedCommand {
  finding: Finding;
  rule: Rule;
  /** The tool the rule runs, and the only places it is looked for. */
  tool: CommandTool;
  candidates: string[];
  /** The rule's own arguments. */
  args: readonly string[];
  /** Global options put before them: Docker's `--host <the endpoint the re-check asked>`. */
  pinned: readonly string[];
  /** The folder the tool works on and its size right before the command, to report what it freed. */
  measured?: { path: string; bytes: number };
}

/** Bytes in a folder, 0 when the tool removed it; null when it could not be measured. */
async function folderBytes(folder: string): Promise<number | null> {
  try {
    return (await measure(folder)).bytes;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 0 : null;
  }
}

/** Asks the tool again (the rule's own find) whether there is still something to remove. */
export async function recheckCommand(
  finding: Finding,
  rule: Rule,
  ctx: ScanContext,
  findAgain: FindAgain,
): Promise<AcceptedCommand | string> {
  if (rule.action.kind !== 'command') {
    return 'Not a tool command';
  }
  const tool = rule.action.tool.length === 1 ? rule.action.tool[0] : undefined;
  if (!isCommandTool(tool)) {
    return 'This tool is not on the list of tools Mac Cleaner may run';
  }
  const locate = TOOL_LOCATIONS[tool];
  const { outcome, candidate } = await findAgain(finding, rule);
  if (outcome.status !== 'found') {
    return `${outcome.reason}; nothing to remove now`;
  }
  if (candidate === undefined) {
    return 'The tool no longer reports it; scan again';
  }
  const waits = candidate.blockedBy[0];
  if (waits !== undefined) {
    return waits;
  }
  // Docker runs against the engine the re-check asked, never the context current at run time
  // (it could have changed to another machine since).
  const host = candidate.dockerHost;
  if (tool === 'docker' && (host === undefined || !isLocalDockerHost(host))) {
    return 'Could not confirm that Docker runs on this Mac; nothing was run';
  }
  const pinned = tool === 'docker' && host !== undefined ? ['--host', host] : [];
  // The tool's own sizes are rounded and move between calls, so they are not compared. The rule
  // checked again that the folder the tool works on is inside the home folder.
  const accepted: AcceptedCommand = {
    finding,
    rule,
    tool,
    candidates: await locate(ctx.home),
    args: rule.action.args,
    pinned,
  };
  if (candidate.measuredPath !== undefined) {
    const bytes = await folderBytes(candidate.measuredPath);
    if (bytes !== null) {
      accepted.measured = { path: candidate.measuredPath, bytes };
    }
  }
  return accepted;
}

export async function runCommand(item: AcceptedCommand, ctx: ScanContext, io: JournalIo): Promise<ItemOutcome> {
  const { finding, rule } = item;
  const home = ctx.home;
  // The log names the rule's command; the pinned endpoint is a path in the home folder.
  const command = [item.tool, ...item.args].join(' ');
  await logEvent(home, io, 'request', { findingId: finding.id, ruleId: rule.id, reason: command });
  const freeBefore = await volumeFree(home);
  const result = await ctx.system.runTool(item.candidates, [...item.pinned, ...item.args], COMMAND_TIMEOUT_MS);
  const freeAfter = await volumeFree(home);
  if (result === null) {
    return skip(finding, 'The tool is not installed where Mac Cleaner looks for it');
  }
  if (result.exitCode !== 0) {
    const reason = 'The tool did not finish (it may have removed part of it); scan again';
    await logEvent(home, io, 'error', { findingId: finding.id, ruleId: rule.id, reason }).catch(() => undefined);
    return { findingId: finding.id, title: finding.title, status: 'failed', reason, bytes: 0 };
  }
  let bytes = finding.bytes;
  let detail = 'The tool finished';
  if (item.measured !== undefined) {
    // uv and pnpm do not report a total: measure the folder they worked on again.
    const after = await folderBytes(item.measured.path);
    if (after !== null) {
      bytes = Math.max(0, item.measured.bytes - after);
      detail = `${formatBytes(bytes)} freed, measured before and after`;
    }
  } else {
    // "Total: 1.2GB" (docker builder prune) or "Total reclaimed space: 1.2GB".
    const total = /^Total(?: reclaimed space)?:\s*(\S+)/m.exec(result.stdout)?.[1];
    const reclaimed = total === undefined ? null : parseDockerSize(total);
    if (total !== undefined && reclaimed !== null) {
      bytes = reclaimed;
      detail = `The tool reports ${formatBytes(reclaimed)} freed`;
    }
  }
  await logEvent(home, io, 'command', {
    findingId: finding.id,
    ruleId: rule.id,
    bytes,
    reason: command,
    ...(freeBefore === null || freeAfter === null ? {} : { freeBefore, freeAfter }),
  })
    .catch(() => undefined);
  return { findingId: finding.id, title: finding.title, status: 'deleted', bytes, detail };
}
