import { CONTAINER_CLEANUP, CONTAINER_SOURCES } from '../shared/docker-cleanup.ts';
import { dockerReportRule, PRUNING } from '../shared/docker-report.ts';

export const dockerStoppedContainers = dockerReportRule({
  id: 'docker/stopped-containers',
  // 2: only a Docker on this Mac (a unix:// socket) is asked, never a remote context.
  // 3: every cleanup command of its kind with an explanation, instead of one.
  version: 3,
  title: 'Stopped Docker containers',
  dfType: 'Containers',
  noun: 'containers',
  cleanup: CONTAINER_CLEANUP,
  why: 'Containers that are not running.',
  after: 'They are gone, together with any changes made inside them.',
  risk: 'Anything saved inside a stopped container (not in a volume) is lost.',
  sources: [PRUNING, ...CONTAINER_SOURCES],
});
