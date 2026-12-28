import { formatNumber } from '../../format.ts';
import { formatBytes } from '../../measure/size.ts';
import { perScan } from '../helpers.ts';
import type { RuleOutcome, ScanContext } from '../types.ts';
import { dockerCandidates } from './tool-paths.ts';

const UNITS: Record<string, number> = { B: 1, kB: 1e3, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12 };

/** Parses Docker's human sizes ("8.055GB", "53.25kB", "0B"), which use decimal units. */
export function parseDockerSize(text: string): number | null {
  const match = /^\s*([\d.]+)\s*([kKMGT]?B)\b/.exec(text);
  if (match?.[1] === undefined || match[2] === undefined) {
    return null;
  }
  const factor = UNITS[match[2]];
  const value = Number(match[1]);
  return factor === undefined || Number.isNaN(value) ? null : Math.round(value * factor);
}

/**
 * One of Docker's sizes as the app writes sizes, in the display locale ("8.055GB (100%)" reads
 * "8.1 GB (100%)"); Docker's own text when it does not parse, "?" when it is missing.
 */
export function dockerSizeText(text: string | undefined): string {
  if (text === undefined) {
    return '?';
  }
  const bytes = parseDockerSize(text);
  return bytes === null ? text : text.replace(/^\s*[\d.]+\s*[kKMGT]?B\b/, formatBytes(bytes));
}

/** One of Docker's counts in the display locale; Docker's own text when it is not a whole number, "?" when missing. */
export function dockerCountText(text: string | undefined): string {
  if (text === undefined) {
    return '?';
  }
  return /^\d+$/.test(text.trim()) ? formatNumber(Number(text)) : text;
}

interface DfRow {
  Type?: string;
  TotalCount?: string;
  Active?: string;
  Size?: string;
  Reclaimable?: string;
}

function parseSystemDf(stdout: string): DfRow[] {
  const rows: DfRow[] = [];
  for (const line of stdout.split('\n')) {
    if (line.trim() === '') {
      continue;
    }
    try {
      rows.push(JSON.parse(line) as DfRow);
    } catch {
      // Not JSON: ignore the line.
    }
  }
  return rows;
}

type DockerDf =
  /** `host`: the local endpoint (`unix://…`) that was asked. */
  | { status: 'ok'; rows: DfRow[]; host: string }
  | { status: 'none'; reason: string }
  | { status: 'not-checked'; reason: string };

/**
 * One row of `docker system df` ("Images", "Build Cache", ...) with its reclaimable bytes and the
 * local endpoint that reported it, or why there is none: Docker missing or not running, or no such
 * row (`noun` names it in the reason).
 */
export async function dockerDfRow(
  ctx: ScanContext,
  type: string,
  noun: string,
): Promise<{ status: 'ok'; row: DfRow & { Reclaimable: string }; bytes: number; host: string } | Exclude<RuleOutcome, { status: 'found' }>> {
  const df = await dockerDf(ctx);
  if (df.status !== 'ok') {
    return df;
  }
  const row = df.rows.find((r) => r.Type === type);
  const reclaimable = row?.Reclaimable;
  const bytes = reclaimable === undefined ? null : parseDockerSize(reclaimable);
  if (row === undefined || reclaimable === undefined || bytes === null) {
    return { status: 'not-checked', reason: `Docker did not report its ${noun}` };
  }
  return { status: 'ok', row: { ...row, Reclaimable: reclaimable }, bytes, host: df.host };
}

/**
 * A Docker endpoint on this Mac: a `unix://` socket path, which removal passes to `docker --host`
 * so a command acts on the engine the rule asked (not on another context chosen in between).
 */
export function isLocalDockerHost(host: string): boolean {
  return /^unix:\/\/\/[^\0\r\n]+$/.test(host);
}

/** Which engine Docker's current context names; known also while that engine is closed. */
export type DockerEndpoint =
  | { status: 'local'; host: string }
  /** `scheme`: "ssh", "tcp". The machine itself is never named. */
  | { status: 'remote'; scheme: string }
  | { status: 'unknown' }
  /** There is no docker command. */
  | { status: 'missing' };

/**
 * The endpoint Docker's current context uses (`unix:///…/docker.sock`, `ssh://…`). The CLI reads the
 * context from ~/.docker/config.json (or DOCKER_HOST), so it may point at another machine; asking
 * works without a running daemon.
 */
export const dockerEndpoint = perScan(async (ctx: ScanContext): Promise<DockerEndpoint> => {
  const result = await ctx.system.runTool(
    dockerCandidates(ctx.home),
    ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'],
    10_000,
  );
  if (result === null) {
    return { status: 'missing' };
  }
  const host = result.exitCode === 0 ? result.stdout.trim() : '';
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(host)?.[1]?.toLowerCase();
  if (scheme === undefined || (scheme === 'unix' && !isLocalDockerHost(host))) {
    return { status: 'unknown' };
  }
  return scheme === 'unix' ? { status: 'local', host } : { status: 'remote', scheme };
});

/**
 * `docker system df`, asked once per scan and shared by every Docker rule (and asked again by the
 * removal guard right before `docker builder prune`). Only a Docker on this Mac is asked: Docker
 * Desktop, Colima and OrbStack all listen on a local socket (`unix://`). A context that points at
 * another machine (`ssh://`, `tcp://`) is not checked, so its numbers never show here and its build
 * cache is never pruned from this Mac.
 */
export const dockerDf = perScan(async (ctx: ScanContext): Promise<DockerDf> => {
  const endpoint = await dockerEndpoint(ctx);
  if (endpoint.status === 'missing') {
    return { status: 'none', reason: 'Docker is not installed' };
  }
  if (endpoint.status === 'unknown') {
    return { status: 'not-checked', reason: 'Docker did not say which machine its current context uses' };
  }
  if (endpoint.status === 'remote') {
    return { status: 'not-checked', reason: `Docker's current context uses another machine (${endpoint.scheme}://), so it is not asked from this Mac` };
  }
  const { host } = endpoint;
  // Pinned to the endpoint just named, as removal pins `docker builder prune` (commands.ts).
  const result = await ctx.system.runTool(dockerCandidates(ctx.home), ['--host', host, 'system', 'df', '--format', '{{json .}}'], 30_000);
  if (result === null) {
    return { status: 'none', reason: 'Docker is not installed' };
  }
  if (result.exitCode !== 0) {
    return { status: 'not-checked', reason: 'Docker is installed but not running, so it could not be asked; open Docker and scan again' };
  }
  return { status: 'ok', rows: parseSystemDf(result.stdout), host };
});
