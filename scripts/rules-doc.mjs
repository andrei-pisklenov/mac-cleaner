// Writes docs/rules.md from the project's rules and docs/custom-rules.md from the custom rules of
// packages/core/src/rules/custom/: `yarn rules-doc`. Run it after adding or changing a rule;
// `yarn check` fails while either file is out of date (packages/core/src/rules/doc.test.ts).
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { GLOBAL_RULES, LOADED_CUSTOM_RULES, RULES_VERSION } from '../packages/core/src/rules/index.ts';
import { renderCustomRulesDoc, renderRulesDoc } from '../packages/core/src/rules/doc.ts';

const docs = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
await writeFile(path.join(docs, 'rules.md'), renderRulesDoc(GLOBAL_RULES, RULES_VERSION));
await writeFile(path.join(docs, 'custom-rules.md'), renderCustomRulesDoc(LOADED_CUSTOM_RULES));
console.log(`Wrote docs/rules.md (${String(GLOBAL_RULES.length)} rules, rule set version ${String(RULES_VERSION)}) `
  + `and docs/custom-rules.md (${String(LOADED_CUSTOM_RULES.length)} custom ${LOADED_CUSTOM_RULES.length === 1 ? 'rule' : 'rules'}).`);
