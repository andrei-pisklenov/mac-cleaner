// A custom rule for the smoke and end-to-end tests only. main/index.ts adds it when the home
// folder is a checked fixture home (runMode.ts), never on a real one, so the window can show a
// Custom item although the project ships no custom rule. It goes through the same loader as real
// custom rules.
import { lstat } from 'node:fs/promises';
import path from 'node:path';

import { loadCustomRules } from '@mac-cleaner/core';
import type { CustomRule, Rule } from '@mac-cleaner/core';

import { SMOKE_CUSTOM_FOLDER, SMOKE_CUSTOM_MARKER } from '../../shared/smokeFixture.ts';

const smokeCustomRule: CustomRule = {
  id: 'custom/smoke-fixture',
  version: 1,
  list: 'review',
  title: 'Fixture cache (custom rule)',
  why: 'A fixture folder of the smoke and end-to-end tests.',
  after: 'Nothing: the folder exists only in a test home.',
  risk: 'None: this rule runs only on a test home.',
  action: { kind: 'quarantine' },
  sources: [],
  reasoning: 'Only for tests: it shows a Custom item in the window.',
  evidence: 'docs/custom-rules-evidence.md#rules',
  roots: (ctx) => [ctx.home],
  find: async (ctx) => {
    const folder = path.join(ctx.home, SMOKE_CUSTOM_FOLDER);
    try {
      await lstat(path.join(folder, SMOKE_CUSTOM_MARKER));
    } catch {
      return { status: 'none', reason: 'No fixture folder' };
    }
    return { status: 'found', candidates: [{ key: SMOKE_CUSTOM_FOLDER, path: folder, facts: ['The fixture marker is there'], blockedBy: [] }] };
  },
};

/** `rules` and the fixture custom rule, marked custom by the loader. Fixture homes only. */
export function withSmokeCustomRule(rules: readonly Rule[]): Rule[] {
  return [...rules, ...loadCustomRules([smokeCustomRule], rules.map((rule) => rule.id)).rules];
}
