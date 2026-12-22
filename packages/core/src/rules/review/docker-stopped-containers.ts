import { dockerReportRule, PRUNING } from '../shared/docker-report.ts';

export const dockerStoppedContainers = dockerReportRule({
  id: 'docker/stopped-containers',
  // 2: only a Docker on this Mac (a unix:// socket) is asked, never a remote context.
  version: 2,
  title: 'Stopped Docker containers',
  dfType: 'Containers',
  noun: 'containers',
  command: 'docker container prune',
  why: 'Containers that are not running.',
  after: 'They are gone, together with any changes made inside them.',
  risk: 'Anything saved inside a stopped container (not in a volume) is lost. The app only shows the command.',
  sources: [PRUNING],
});
