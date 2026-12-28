// Docker Desktop's data folder, for its size: report only, also while Docker is closed. The other
// Docker rules need a running engine, so without this one tens of gigabytes would only show as
// "not checked". Evidence: section 40.
import { readlink } from 'node:fs/promises';
import path from 'node:path';

import { DOCKER_DESKTOP_FOLDER, DOCKER_DESKTOP_HOLDS, DOCKER_DESKTOP_ID, DOCKER_DESKTOP_SOCKET } from '../../docker-desktop.ts';
import { realPathOrNull } from '../../realpath.ts';
import { appFolders, isRealFolder } from '../helpers.ts';
import { DOCKER_CLEANUP, SYSTEM_PRUNE, VOLUME_WARNING } from '../shared/docker-cleanup.ts';
import { dockerCountText, dockerDf, dockerEndpoint, dockerSizeText } from '../shared/docker-df.ts';
import { EVIDENCE } from '../sources.ts';
import { PRUNING } from '../shared/docker-report.ts';
import type { Candidate, Rule, ScanContext } from '../types.ts';

/** Docker's names for what it keeps, and ours. */
const KINDS = [
  ['Images', 'Images'],
  ['Containers', 'Containers'],
  ['Local Volumes', 'Volumes'],
  ['Build Cache', 'Build cache'],
] as const;

/** Whether Docker Desktop is installed; when Spotlight cannot say, it counts as installed. */
async function isInstalled(ctx: ScanContext): Promise<boolean> {
  for (const folder of appFolders(ctx)) {
    if (await isRealFolder(path.join(folder, 'Docker.app'))) {
      return true;
    }
  }
  const apps = await ctx.system.appsWithBundleId(DOCKER_DESKTOP_ID);
  return apps === null || apps.length > 0;
}

/**
 * Where a socket is, through links, also when it does not exist: while Docker Desktop is closed,
 * /var/run/docker.sock still links to a socket that is gone.
 */
async function socketPlace(socket: string, links = 0): Promise<string> {
  const real = await realPathOrNull(socket);
  if (real !== null) {
    return real;
  }
  const target = links < 5 ? await readlink(socket).catch(() => null) : null;
  if (target !== null) {
    return socketPlace(path.resolve(path.dirname(socket), target), links + 1);
  }
  const folder = await realPathOrNull(path.dirname(socket));
  return folder === null ? socket : path.join(folder, path.basename(socket));
}

/** Whether this endpoint is Docker Desktop's own socket, also through a link (/var/run/docker.sock). */
async function isDockerDesktop(ctx: ScanContext, host: string): Promise<boolean> {
  const own = path.join(ctx.home, DOCKER_DESKTOP_SOCKET);
  const asked = host.replace(/^unix:\/\//, '');
  return asked === own || await socketPlace(asked) === await socketPlace(own);
}

/** The commands for Docker Desktop's own engine, also while it is closed; why there are none otherwise. */
async function cleanup(ctx: ScanContext): Promise<Pick<Candidate, 'cleanup' | 'cleanupNote'>> {
  const none = (why: string): Pick<Candidate, 'cleanup' | 'cleanupNote'> => ({
    cleanup: [],
    cleanupNote: `No commands are shown: ${why}`,
  });
  const endpoint = await dockerEndpoint(ctx);
  switch (endpoint.status) {
    case 'missing':
      return none('the docker command was not found.');
    case 'unknown':
      return none('Docker did not say which machine they would act on.');
    case 'remote':
      return none('Docker is set to use another machine, so they would act there.');
    case 'local':
      if (!await isDockerDesktop(ctx, endpoint.host)) {
        return none('Docker is set to use another engine than Docker Desktop, so they would not clean this folder.');
      }
  }
  const closed = (await dockerDf(ctx)).status !== 'ok';
  return { cleanup: DOCKER_CLEANUP, cleanupNote: `${closed ? 'Open Docker Desktop first. ' : ''}${VOLUME_WARNING}` };
}

/** What is inside, as Docker reports it, or why that is not known. */
async function insideFacts(ctx: ScanContext): Promise<string[]> {
  const df = await dockerDf(ctx);
  if (df.status === 'none') {
    return ['The docker command was not found, so what is inside could not be read'];
  }
  if (df.status === 'not-checked') {
    return [`What is inside was not read. ${df.reason}`];
  }
  if (!await isDockerDesktop(ctx, df.host)) {
    return ['What is inside was not read: Docker\'s current context uses another engine than Docker Desktop'];
  }
  const facts = KINDS.flatMap(([type, label]) => {
    const row = df.rows.find((r) => r.Type === type);
    return row?.Size === undefined
      ? []
      : [`${label}: ${dockerSizeText(row.Size)}, ${dockerCountText(row.TotalCount)} in total, ${dockerCountText(row.Active)} in use`];
  });
  return facts.length === 0
    ? ['Docker did not report what is inside']
    : [...facts, 'These are Docker\'s own figures; the size on disk also has the engine\'s files and space not given back yet'];
}

export const dockerDisk: Rule = {
  id: 'docker/disk',
  // 2: every cleanup command with an explanation, instead of one that only lists.
  version: 2,
  list: 'review',
  title: 'Docker\'s disk space',
  why: 'Docker Desktop keeps its images, containers, volumes and build cache in one disk file in this folder. '
    + 'It is listed so you can see how much space Docker uses; the size is not added to any total here, '
    + 'because the Apps list and the other Docker items already count it.',
  after: 'Mac Cleaner never removes it. Remove what you do not need with Docker\'s own commands: the space returns to '
    + 'macOS when Docker makes its disk file smaller, which can take a few minutes while Docker runs. '
    + 'Docker\'s Mac FAQ also has a command that asks for it at once.',
  risk: `${DOCKER_DESKTOP_HOLDS} Do not delete this folder or its Docker.raw file by hand.`,
  action: { kind: 'report' },
  cleanup: DOCKER_CLEANUP,
  sources: [
    { kind: 'official', title: 'FAQs for Docker Desktop for Mac | Docker Docs', url: 'https://docs.docker.com/desktop/troubleshoot-and-support/faqs/macfaqs/' },
    { kind: 'official', title: 'docker system df | Docker Docs', url: 'https://docs.docker.com/reference/cli/docker/system/df/' },
    PRUNING,
    SYSTEM_PRUNE,
  ],
  evidence: `${EVIDENCE}#40-docker-desktops-disk-librarycontainerscomdockerdocker`,
  roots: (ctx) => [path.join(ctx.home, 'Library', 'Containers')],
  find: async (ctx) => {
    const folder = path.join(ctx.home, DOCKER_DESKTOP_FOLDER);
    if (!await isRealFolder(folder)) {
      return { status: 'none', reason: 'No Docker Desktop data folder' };
    }
    if (!await isInstalled(ctx)) {
      // Then it is a leftover: app-leftovers/containers speaks for it.
      return { status: 'none', reason: 'Docker Desktop is not installed' };
    }
    return {
      status: 'found',
      candidates: [{
        key: 'docker-desktop',
        path: folder,
        countedElsewhere: true,
        facts: await insideFacts(ctx),
        ...await cleanup(ctx),
        blockedBy: [],
      }],
    };
  },
};
