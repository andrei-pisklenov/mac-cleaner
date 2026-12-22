import { dockerReportRule, PRUNING } from '../shared/docker-report.ts';

export const dockerUnusedVolumes = dockerReportRule({
  id: 'docker/unused-volumes',
  // 2: only a Docker on this Mac (a unix:// socket) is asked, never a remote context.
  version: 2,
  title: 'Docker volumes not used by a container',
  dfType: 'Local Volumes',
  noun: 'volumes',
  command: 'docker volume prune -a',
  why: 'Volumes no container uses. Docker never removes volumes by itself, because they hold data.',
  after: 'The data in them is gone for good.',
  risk: 'Volumes hold data such as databases and uploads. Once removed they cannot be restored. '
    + 'Check each volume first with "docker volume ls".',
  sources: [
    PRUNING,
    { kind: 'official', title: 'docker volume prune | Docker Docs', url: 'https://docs.docker.com/reference/cli/docker/volume/prune/' },
  ],
});
