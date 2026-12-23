// Docker Desktop's data folder, for its size: report only, also while Docker is closed. The other
// Docker rules need a running engine, so without this one tens of gigabytes would only show as
// "not checked". Evidence: section 40.
import path from 'node:path';

import { DOCKER_DESKTOP_FOLDER, DOCKER_DESKTOP_HOLDS, DOCKER_DESKTOP_ID, DOCKER_DESKTOP_SOCKET } from '../../docker-desktop.ts';
import { realPathOrNull } from '../../realpath.ts';
import { appFolders, isRealFolder } from '../helpers.ts';
import { dockerCountText, dockerDf, dockerSizeText } from '../shared/docker-df.ts';
import { EVIDENCE } from '../sources.ts';
import type { Rule, ScanContext } from '../types.ts';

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

/** Whether this endpoint is Docker Desktop's own socket, also through a link (/var/run/docker.sock). */
async function isDockerDesktop(ctx: ScanContext, host: string): Promise<boolean> {
  const own = path.join(ctx.home, DOCKER_DESKTOP_SOCKET);
  const asked = host.replace(/^unix:\/\//, '');
  return asked === own || await realPathOrNull(asked) === (await realPathOrNull(own) ?? own);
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
  version: 1,
  list: 'review',
  title: 'Docker\'s disk space',
  why: 'Docker Desktop keeps its images, containers, volumes and build cache in one disk file in this folder. '
    + 'It is listed so you can see how much space Docker uses; the size is not added to any total here, '
    + 'because the Apps list and the other Docker items already count it.',
  after: 'Mac Cleaner never removes it. Remove what you do not need in Docker itself: the space returns to '
    + 'macOS when Docker makes its disk file smaller, which can take a few minutes while Docker runs. '
    + 'Docker\'s Mac FAQ also has a command that asks for it at once.',
  risk: `${DOCKER_DESKTOP_HOLDS} Do not delete this folder or its Docker.raw file by hand.`,
  action: { kind: 'report', command: 'docker system df -v' },
  sources: [
    { kind: 'official', title: 'FAQs for Docker Desktop for Mac | Docker Docs', url: 'https://docs.docker.com/desktop/troubleshoot-and-support/faqs/macfaqs/' },
    { kind: 'official', title: 'docker system df | Docker Docs', url: 'https://docs.docker.com/reference/cli/docker/system/df/' },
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
        blockedBy: [],
      }],
    };
  },
};
