// A measuring process started with Node's fork (forkMeasureWorker in fork.ts). Reads
// folder metadata only, like measure() anywhere else, and answers over the IPC channel.
import { serveMeasurements } from './protocol.ts';

if (process.send === undefined) {
  throw new Error('measure/worker.ts runs only as a forked process');
}

serveMeasurements({
  onRequest: (listener) => {
    process.on('message', listener);
  },
  reply: (reply) => {
    process.send?.(reply);
  },
});
// The parent's end of the channel closing (the scan is over, or the parent died) ends this process.
process.on('disconnect', () => {
  process.exit(0);
});
