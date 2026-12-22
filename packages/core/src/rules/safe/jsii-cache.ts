import { resolveToolLocation } from '../helpers.ts';
import { cacheFolderRule } from '../shared/cache-folder.ts';
import { EVIDENCE } from '../sources.ts';

/** The folder jsii keeps its extracted packages in. */
const MARKERS = ['package-cache'];

export const jsiiCache = cacheFolderRule({
  id: 'package-caches/jsii',
  // 2: a cache folder that cannot be read is "not checked", not "nothing found".
  version: 2,
  title: 'AWS jsii cache',
  why: 'JavaScript packages the jsii runtime (used by the AWS CDK) extracts so later runs can reuse them. '
    + 'jsii expires entries itself after 30 days.',
  after: 'The next CDK run extracts the packages again, which takes a little longer.',
  sources: [{ kind: 'official', title: 'Package cache | jsii', url: 'https://aws.github.io/jsii/user-guides/lib-user/package-cache/' }],
  evidence: `${EVIDENCE}#14-aws-jsii-runtime-cache-librarycachescomamazonawsjsii`,
  location: (ctx) => resolveToolLocation(ctx, {
    configured: [],
    fallback: '~/Library/Caches/com.amazonaws.jsii',
    markers: MARKERS,
  }),
  subfolder: '',
  markers: MARKERS,
  markerLabel: 'the jsii package cache',
  toolLabel: 'jsii (AWS CDK)',
  isTool: (proc) => /jsii/i.test(proc.commandLine),
});
