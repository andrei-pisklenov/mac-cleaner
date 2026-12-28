# Quickstart: Cleanup commands for Docker and Ollama

Everything runs on fake homes. Never run one of the commands themselves to test this feature.

1. `yarn vitest run packages/core/src/rules`: the options, the four Docker rules in each state of the
   [data model](./data-model.md), the Ollama reader and the rules document.
2. `yarn vitest run apps/cli apps/desktop`: printing, view mapping, and copying (unknown finding, unknown
   option, a scan that finished in between).
3. `yarn e2e cleanup-commands`: a fake home with Docker Desktop closed and an Ollama store with two
   versions of one model. Expected: all Docker groups with "Open Docker Desktop first", one command per
   model, the clipboard holds exactly the command shown, no checkbox on the Docker item.
4. `yarn check` and `yarn smoke`.
5. On a real Mac, read only: `yarn scan`, once with Docker closed and once with it open. Closed Docker
   and Ollama stay closed.
