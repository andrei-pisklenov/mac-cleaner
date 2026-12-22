// The deleting process of a purge, started with Electron's utilityProcess (deleteProcess.ts). It
// deletes nothing itself: core's serveDeletes runs the walk of packages/core/src/removal/delete-walk.ts
// and answers over the parent port.
import { serveDeletes } from '@mac-cleaner/core/delete-process';

const port = process.parentPort;
serveDeletes({
  onRequest: (listener) => {
    port.on('message', (event) => {
      listener(event.data);
    });
  },
  reply: (reply) => {
    port.postMessage(reply);
  },
});
