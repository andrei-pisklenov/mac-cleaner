// A scan process started with Node's fork (forkScanProcess in fork.ts). It measures in processes of
// its own (measure/fork.ts), several at once.
import { forkMeasureWorker } from '../measure/fork.ts';
import { RULES } from '../rules/index.ts';
import { serveScanProcess } from './serve.ts';

if (process.send === undefined) {
  throw new Error('scan-process/worker.ts runs only as a forked process');
}

serveScanProcess({
  onMessage: (listener) => {
    process.on('message', listener);
  },
  send: (message) => {
    process.send?.(message);
  },
}, { rules: () => RULES, spawnMeasureWorker: forkMeasureWorker });
// The parent ended (or let go). Not process.exit(): that waits for a read macOS does not answer.
process.on('disconnect', () => {
  process.kill(process.pid, 'SIGKILL');
});
