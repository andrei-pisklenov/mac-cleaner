import { describe, expect, it } from 'vitest';

import { groupNoun } from './nouns.ts';

describe('groupNoun', () => {
  it('names a group\'s items after its rule, folder by default', () => {
    expect(groupNoun('logs/crash-reports-old#DiagnosticReports')).toEqual({ one: 'report', many: 'reports' });
    expect(groupNoun('system/rotated-logs#private/var/log')).toEqual({ one: 'file', many: 'files' });
    expect(groupNoun('project-artifacts/node-modules#workspace/app')).toEqual({ one: 'folder', many: 'folders' });
    expect(groupNoun('no-such-rule#x')).toEqual({ one: 'folder', many: 'folders' });
  });
});
