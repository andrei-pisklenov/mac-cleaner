# Research: Cleanup commands for Docker and Ollama

## 1. Where the options live

- **Decision**: a new optional `cleanup` list on a rule (every option it can give) and on a candidate
  (those that apply now). A candidate may only use options its rule declares; the scanner reports
  anything else as an error. The five rules drop `action.command`.
- **Rationale**: `docs/rules.md` is generated without a scan, so it needs the rule's list; the finding
  needs real names and may have none (another engine). The check keeps the two from drifting apart.
- **Alternatives considered**: a list inside `action` (the Ollama action is `quarantine` and must stay
  so); more text in `after` (cannot be copied one by one or tested).
- `action.command` stays for the simulators rule and custom rules, unchanged (FR-019).

## 2. The four explanations

- **Decision**: an option either deletes, and then must have `deletes`, `stays`, `asksFirst` and
  `getBack`, or only lists, and then has one `shows` text.
- **Rationale**: SC-002 is then checked by the compiler, and a listing command cannot look like a
  cleaning one.

## 3. Which Docker, also while it is closed

- **Decision**: split "which engine does the context name" from "does it answer". The disk rule shows
  its options when the endpoint is Docker Desktop's own socket, whether or not it answers. The other
  three rules need an answer to exist at all, so they show theirs whenever they are found.
- **Rationale**: `docker context inspect` works without a running engine, so FR-008 and FR-009 can both
  hold.
- **Found in the code**: `isDockerDesktop` compares real paths. `/var/run/docker.sock` is a link to
  Docker Desktop's socket, and while Docker is closed its target does not exist, so the comparison
  fails. The check must then compare where the link points (`readlink`), not the resolved file.
- **Alternatives considered**: always showing the options (they could act on another machine).

## 4. Ollama's names and sizes

- **Decision**: read the index files (manifests) in the model store. Never call `ollama`.
- **Rationale**: in the source of 0.40.25, [`ollama list`, `ps` and `rm` open the app when it is
  closed](https://github.com/ollama/ollama/blob/v0.40.25/cmd/cmd.go). The files give names and sizes in
  both states.
- **What the reader must handle**, seen in a real store and in
  [the source](https://github.com/ollama/ollama/blob/v0.40.25/manifest/manifest.go):
  - names are `<registry>/<namespace>/<model>/<tag>`; today's rule stops at the model, so it counts two
    versions as one;
  - there are two index folders, `manifests` and `manifests-v2`; in the second an entry is a link to a
    file in `blobs`;
  - an index can name further index files kept in `blobs`, so reading follows them, to a fixed depth;
  - one model can have several hundred files, and an index file can be over 100 KB.
- **Reading safely**: a link is not followed: only its last part is used, and only when it is
  `sha256-` and 64 hexadecimal digits, looked up in `blobs`. The file must be a regular one, below a size
  limit (4 MB), and parse as expected.
- **Space freed**: the allocated size of the files that only this model names. If any index file cannot
  be read, every size is unknown, because the unread one may share files.
- **Alternatives considered**: Ollama's local HTTP API (only while it runs, and a new way out of the
  app); `ollama show` (opens the app).

## 5. Names in a command

- **Decision**: a name goes into a command only when each part matches Ollama's own rule: it starts with
  a letter, digit or underscore, followed by those, `-` or `.`; no `.` in a namespace; `:` only in a
  registry's port; at most 80 characters, 350 for a registry
  ([name.go](https://github.com/ollama/ollama/blob/v0.40.25/types/model/name.go)).
- **Rationale**: the user pastes this into a shell. These characters mean nothing to a shell and a name
  cannot start with `-`, so no quoting is needed.
- The default registry and namespace are left out, as Ollama shows names. A version is always written.
- `manifests-v2` writes the default registry as `ollama.com`, `manifests` as `registry.ollama.ai`. Ollama
  0.40.25 lists such a pair as one model (checked on a real store), so both count as the default.

## 6. Whether each command asks first

- `docker container prune`, `image prune`, `volume prune` and `system prune` ask unless `--force` is
  given ([pruning](https://docs.docker.com/engine/manage-resources/pruning/)). `docker container rm`,
  `image rm`, `volume rm` and `ollama rm` document no question; for `ollama rm` the source confirms it.
- Docker documents that it refuses to remove [a volume in use](https://docs.docker.com/reference/cli/docker/volume/rm/),
  and that removing a running container needs [`--force`](https://docs.docker.com/reference/cli/docker/container/rm/).
- `ollama rm` stops a model in use first ([source](https://github.com/ollama/ollama/blob/v0.40.25/cmd/cmd.go)).

## 7. Copying

- **Decision**: the existing copy channel takes the finding's ID and the option's ID, both looked up in
  the latest scan. An option's ID is stable (for a model it holds the name), not its position.
- **Rationale**: a new scan may finish between showing and copying. With a position, the user could get
  the command of another model; with an ID they get the right one or none.

## 8. Docker names stay placeholders

- **Decision**: `CONTAINER_NAME`, `IMAGE_NAME` and `VOLUME_NAME`, each next to a listing command.
- **Rationale**: the spec's assumption. Pasted unchanged, Docker finds no such object and deletes nothing.
