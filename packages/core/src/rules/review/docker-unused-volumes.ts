import { VOLUME_CLEANUP, VOLUME_SOURCES, VOLUME_WARNING } from '../shared/docker-cleanup.ts';
import { dockerReportRule, PRUNING } from '../shared/docker-report.ts';

export const dockerUnusedVolumes = dockerReportRule({
  id: 'docker/unused-volumes',
  // 2: only a Docker on this Mac (a unix:// socket) is asked, never a remote context.
  // 3: every cleanup command of its kind with an explanation, instead of one.
  version: 3,
  title: 'Docker volumes not used by a container',
  dfType: 'Local Volumes',
  noun: 'volumes',
  cleanup: VOLUME_CLEANUP,
  cleanupNote: VOLUME_WARNING,
  why: 'Volumes no container uses. Docker never removes volumes by itself, because they hold data.',
  after: 'The data in them is gone for good.',
  risk: 'Volumes hold data such as databases and uploads. Once removed they cannot be restored. '
    + 'Check each volume first.',
  sources: [PRUNING, ...VOLUME_SOURCES],
});
