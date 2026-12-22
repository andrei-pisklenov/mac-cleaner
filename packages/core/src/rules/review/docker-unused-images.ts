import { dockerReportRule, PRUNING } from '../shared/docker-report.ts';

export const dockerUnusedImages = dockerReportRule({
  id: 'docker/unused-images',
  // 2: only a Docker on this Mac (a unix:// socket) is asked, never a remote context.
  version: 2,
  title: 'Docker images not used by a container',
  dfType: 'Images',
  noun: 'images',
  command: 'docker image prune -a',
  why: 'Images that no container, running or stopped, uses.',
  after: 'Docker pulls or builds them again when a container needs them.',
  risk: 'Images from a registry can be pulled again; images you built yourself are gone until you build them '
    + 'again. The app only shows the command; you run it yourself.',
  sources: [PRUNING],
});
