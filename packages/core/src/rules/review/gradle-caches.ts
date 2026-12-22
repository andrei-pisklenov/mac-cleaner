import { resolveToolLocation } from '../helpers.ts';
import { cacheFolderRule } from '../shared/cache-folder.ts';
import { EVIDENCE } from '../sources.ts';

export const gradleCaches = cacheFolderRule({
  id: 'package-caches/gradle',
  // 2: a cache folder that cannot be read is "not checked", not "nothing found".
  version: 2,
  list: 'review',
  title: 'Gradle caches',
  why: 'Dependencies and build outputs Gradle downloaded or created. Gradle creates and cleans this folder '
    + 'itself.',
  after: 'The next build downloads dependencies again and is slow. Offline builds fail until then.',
  risk: 'Builds without network fail until the next online build. Stop Gradle first ("gradle --stop").',
  sources: [
    { kind: 'official', title: 'Gradle-managed Directories | Gradle', url: 'https://docs.gradle.org/current/userguide/directory_layout.html' },
    { kind: 'official', title: 'Dependency Caching | Gradle', url: 'https://docs.gradle.org/current/userguide/dependency_caching.html' },
  ],
  evidence: `${EVIDENCE}#7-gradle-caches-gradlecaches`,
  location: (ctx) => resolveToolLocation(ctx, {
    configured: [{ value: ctx.env['GRADLE_USER_HOME'] ?? null, origin: 'GRADLE_USER_HOME' }],
    fallback: '~/.gradle',
    markers: ['caches', 'wrapper'],
  }),
  subfolder: 'caches',
  markers: ['modules-2', 'jars-9', 'transforms-3', 'transforms-4', 'build-cache-1'],
  markerLabel: 'Gradle’s cache folders',
  toolLabel: 'Gradle',
  isTool: (proc) => /GradleDaemon|gradle-launcher|(^|\/)gradlew?(\s|$)/.test(proc.commandLine),
});
