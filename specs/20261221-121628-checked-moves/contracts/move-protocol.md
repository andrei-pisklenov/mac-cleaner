# Contract: move requests to the deleting process

The purge's deleting process (`specs/20261220-225901-purge-never-follows-links/contracts/delete-process.md`)
also serves moves. A request without `op` is a delete, as today.

## Request

```ts
interface MoveRequest {
  id: number;
  op: 'move';
  home: string; homeDevice: number; homeInode: number;
  from: { steps: string[]; name: string };
  to: { steps: string[]; name: string; create: number };
  shared: number;
  staging: string;
  device: number; inode: number;
}
```

## Reply

```ts
type MoveReply =
  | { id: number; op: 'move'; kind: 'moved' }
  | { id: number; op: 'move'; kind: 'refused'; code: string }   // nothing moved; folders it made are removed
  | { id: number; op: 'move'; kind: 'put-back'; code: string }  // moved, then moved back to its place
  | { id: number; op: 'move'; kind: 'stranded'; where: 'staging' | 'target'; other: boolean; code: string };
```

`where` is `staging`, `target`, `place` (another object at the item's place that could not be
moved out) or `shared` with `name`: another object that landed where the item belongs was moved
out to that fresh name (`.MacCleaner-other-<random>`) in the shared folder (review A, SHOULD-2).
`code` is `CHANGED` (a folder is not what was confirmed), `EXISTS` (something stands at the
destination name), `STAGING` (something stands at the staging name), `NOT_ITEM` (the object is not
the checked one), `LINK` (the item is a link), `GONE` (nothing at the destination right after step
two), `REQUEST` (the request's shape is not valid) or a system error code. The process sends
`{ ready: true }` once when it can take requests; a request is sent only after that
(restore-protected-places FR-006). The purge side trusts
a reply only after `parseMoveReply` rebuilt it; anything else counts as no answer.

## The walk (move-walk.ts, synchronous only)

1. Check the request's shape (plain names, shared prefix, `create`).
2. Destination: from the home folder, each step `lstat` (a folder, not a link, same device), create
   it with `mkdir` when missing and allowed, `chdir`, `stat('.')` equal. The shared folder is the
   identity at depth `shared`; nothing at `to.name`.
3. Source: the same walk; the shared part must equal the destination walk's identities; the item
   at `from.name` is the checked object, not a link, on the folder's device; nothing at
   `<..×k>/<staging>`.
4. Step one: `rename(from.name, <..×k>/<staging>)`; `<..×k>` must still be the shared folder, else
   put it back from the item's folder, where the walk still stands.
5. Destination again: every folder equal to step 2's identities, nothing at `to.name`, the checked
   object at `<..×m>/<staging>` (another object there is never moved).
6. Step two: `rename(<..×m>/<staging>, to.name)`; confirm the checked object is there. Another
   object is moved out to a fresh name in the shared folder (never the staging name).
7. Any failure between the steps: back to the source folder by the same walk (identities equal to
   step 3), `rename(<..×k>/<staging>, from.name)`; when that cannot be done, `stranded`.
8. On any outcome but `moved`, remove the folders step 2 made, deepest first, each only while
   `lstat` in its confirmed parent shows the folder that was made.

## Caller side (moves.ts `moveChecked`)

Checks the paths (plain, absolute, strictly inside the home folder, one end strictly inside the
real quarantine root), builds the request, and maps the reply to the move outcome
(data-model.md). With no answer (the process could not start, ended, sent an invalid reply, or a
minute passed), it looks (read only) for the checked object at its place, at the destination and
at the staging name; at the staging name it asks a new process to move it back to its place.
