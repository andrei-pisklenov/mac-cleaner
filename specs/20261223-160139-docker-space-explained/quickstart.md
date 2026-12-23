# Quickstart: Docker's space, explained

1. `yarn vitest run packages/core/src/rules/review/docker-disk.test.ts`: the rule's cases.
2. `yarn e2e docker-space`: a fake home with a Docker app and its folder: the item, the totals, the
   unticked folder and its warning.
3. On a Mac with Docker Desktop, read only: `yarn scan` with Docker closed, then open. The item keeps
   its size; with Docker open it lists images, containers, volumes and build cache.
