// A measuring process started with Electron's utilityProcess (measureProcess.ts). Reads folder
// metadata only, with the same measure() as the scanner, and answers over the parent port.
import { serveMeasurements } from '@mac-cleaner/core/measure';

const port = process.parentPort;
serveMeasurements({
  onRequest: (listener) => {
    port.on('message', (event) => {
      listener(event.data);
    });
  },
  reply: (reply) => {
    port.postMessage(reply);
  },
});
