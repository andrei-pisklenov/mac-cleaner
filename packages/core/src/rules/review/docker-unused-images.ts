import { IMAGE_CLEANUP, IMAGE_SOURCES } from '../shared/docker-cleanup.ts';
import { dockerReportRule, PRUNING } from '../shared/docker-report.ts';

export const dockerUnusedImages = dockerReportRule({
  id: 'docker/unused-images',
  // 2: only a Docker on this Mac (a unix:// socket) is asked, never a remote context.
  // 3: every cleanup command of its kind with an explanation, instead of one.
  version: 3,
  title: 'Docker images not used by a container',
  dfType: 'Images',
  noun: 'images',
  cleanup: IMAGE_CLEANUP,
  why: 'Images that no container, running or stopped, uses.',
  after: 'Docker pulls or builds them again when a container needs them.',
  risk: 'Images from a registry can be pulled again; images you built yourself are gone until you build them '
    + 'again.',
  sources: [PRUNING, ...IMAGE_SOURCES],
});
