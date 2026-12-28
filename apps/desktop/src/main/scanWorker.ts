// The scan process started with Electron's utilityProcess (scanProcess.ts). Only reads: the rules,
// the Apps list and the Large folders walk run here; the main process starts the measuring
// processes for it and does all the removing.
import { RULES } from '@mac-cleaner/core';
import { serveScanProcess } from '@mac-cleaner/core/scan-process';

import { withSmokeCustomRule } from './smoke/customRule.ts';

const port = process.parentPort;
serveScanProcess({
  onMessage: (listener) => {
    port.on('message', (event) => {
      listener(event.data);
    });
  },
  send: (message) => {
    port.postMessage(message);
  },
}, {
  // The same rules as the main process (index.ts): a fixture home also gets the custom test rule.
  rules: (start) => (start.isolated ? withSmokeCustomRule(RULES) : RULES),
});
