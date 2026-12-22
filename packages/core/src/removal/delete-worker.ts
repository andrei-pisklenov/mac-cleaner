// The deleting process started with Node's fork (forkDeleteProcess in delete-fork.ts). Deletes
// the stored entries the purge names, with the walk of delete-walk.ts, and answers over the IPC
// channel.
import { serveDeletes } from './delete-serve.ts';

if (process.send === undefined) {
  throw new Error('removal/delete-worker.ts runs only as a forked process');
}

serveDeletes({
  onRequest: (listener) => {
    process.on('message', listener);
  },
  reply: (reply) => {
    process.send?.(reply);
  },
});
// The parent's end of the channel closing (the purge is over, or the parent died) ends this process.
process.on('disconnect', () => {
  process.exit(0);
});
