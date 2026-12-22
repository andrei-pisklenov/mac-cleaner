import { resolveToolLocation } from '../helpers.ts';
import { cacheFolderRule } from '../shared/cache-folder.ts';
import { EVIDENCE } from '../sources.ts';

export const mavenRepository = cacheFolderRule({
  id: 'package-caches/maven-repository',
  // 2: a cache folder that cannot be read is "not checked", not "nothing found".
  version: 2,
  list: 'review',
  title: 'Maven repository',
  why: 'Every library Maven downloaded for your Java builds. Maven’s docs say you can erase it if you are '
    + 'willing to download everything again.',
  after: 'The next build downloads every dependency again. Builds without network fail until then.',
  risk: 'It also holds libraries you built yourself with "mvn install"; those are lost until you build them again.',
  sources: [{
    kind: 'official',
    title: 'Introduction to Repositories | Apache Maven',
    url: 'https://maven.apache.org/guides/introduction/introduction-to-repositories.html',
  }],
  evidence: `${EVIDENCE}#19-maven-local-repository-m2repository`,
  location: (ctx) => resolveToolLocation(ctx, { configured: [], fallback: '~/.m2', markers: ['repository'] }),
  subfolder: 'repository',
  // Folders Maven creates for the usual group IDs (org/, com/, io/, net/).
  markers: ['org', 'com', 'io', 'net'],
  markerLabel: 'downloaded libraries',
  toolLabel: 'Maven',
  isTool: (proc) => /plexus-classworlds|(^|\/)mvnw?(\s|$)/.test(proc.commandLine),
});
