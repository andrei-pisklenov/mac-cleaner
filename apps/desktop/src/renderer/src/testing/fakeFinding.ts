// A Needs review node_modules finding for the renderer's unit tests; `extra` changes any field.
import type { FindingView } from '../../../shared/api.ts';

export function finding(path: string, bytes: number, extra: Partial<FindingView> = {}): FindingView {
  return {
    id: `rule:${path}`,
    ruleId: 'rule',
    ruleVersion: 1,
    list: 'review',
    title: `node_modules of ${path}`,
    displayPath: `~/${path}/node_modules`,
    bytes,
    files: 1,
    newestChange: null,
    created: null,
    partial: false,
    sizeUnknown: false,
    facts: [],
    blockedBy: [],
    warnings: [],
    command: null,
    toolCommand: null,
    removal: 'quarantine',
    why: '',
    after: '',
    sources: [],
    reasoning: null,
    evidence: '',
    custom: false,
    group: null,
    privacyProtected: false,
    countedElsewhere: false,
    cleanup: [],
    cleanupNote: null,
    ...extra,
  };
}
