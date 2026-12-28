# Feature Specification: Cleanup commands for Docker and Ollama

**Feature Branch**: none (Git branches stay as they are)

**Created**: 2026-12-28

**Status**: Implemented

**Input**: User description: "Don't change the core principles. Show me the Terminal command I can run
to clean it myself, not the one that lists it. Items in Needs review that the app cannot delete stay
that way. If there are several options (for Docker: only containers, or only volumes), show all of
them with an explanation."

Docker and Ollama delete for good, so Mac Cleaner does not delete their data item by item. The user can,
in Terminal, but today the app helps too little: each Docker item shows a single command, "Docker's
disk space" shows one that only lists, the volumes item shows only the most dangerous one (delete all
unused volumes), and Ollama models show none.

Amends the [read-only scanner](../20261127-111504-read-only-scanner/spec.md) (an item can show several
commands), [Docker's space, explained](../20261223-160139-docker-space-explained/spec.md) (what its item
shows) and the [command line](../20261127-160114-command-line/spec.md) (what `scan` prints). The
constitution and [guarded removal](../20261127-160314-guarded-removal/spec.md) do not change.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Choose how to clean Docker (Priority: P1)

The user opens "Docker's disk space" and sees every way to clean Docker from Terminal: only containers,
only images, only volumes, or everything unused except volumes. Each has its command, a Copy button and
a short explanation. The user copies the one they want and runs it themself.

**Why this priority**: Docker is usually the largest of these items, and choosing the wrong command can
delete a database.

**Independent Test**: scan a fake home with Docker Desktop's data folder, once with Docker answering
and once with it closed, and open the item.

**Acceptance Scenarios**:

1. **Given** Docker Desktop runs, **When** the user opens the item, **Then** it shows the options of
   FR-004, grouped by what they clean, each with its explanation and its own Copy button.
2. **Given** Docker Desktop is closed, **When** the user opens the item, **Then** the same options are
   there, with the first step: open Docker Desktop.
3. **Given** any option, **When** the user copies it, **Then** exactly the command shown is on the
   clipboard and nothing has run.
4. **Given** the item, **When** the user looks for a way to remove it in the app, **Then** there is no
   checkbox and no remove button, as today.

---

### User Story 2 - Clean volumes without losing a database by accident (Priority: P1)

The user opens the unused volumes item. The first option deletes one volume, with a way to see the
names. Deleting all unused volumes comes last and carries a strong warning.

**Why this priority**: a volume can hold the only copy of data, and today the app shows only the
command that deletes all of them.

**Independent Test**: a fake home with Docker reporting unused volumes; open the item.

**Acceptance Scenarios**:

1. **Given** Docker reports unused volumes, **When** the user opens the item, **Then** the options go
   from one volume, to all unused volumes without a name, to all unused volumes.
2. **Given** those options, **Then** the item says that "unused" only means no container points to the
   volume now, that removing containers makes more volumes look unused, and to back up first.
3. **Given** the last option, **Then** its warning says it also deletes volumes with a name, which can
   hold databases, and that this cannot be undone.

---

### User Story 3 - Remove one Ollama model (Priority: P1)

The user opens "Ollama models" and sees one ready command for each model, with the model's name filled
in, and one that removes them all.

**Why this priority**: the app can only move the whole model folder, only while Ollama is closed, and
that frees no space until it is deleted from Quarantine.

**Independent Test**: a fake home with a model store holding several models, two of them versions of
the same model.

**Acceptance Scenarios**:

1. **Given** a store with four models, **When** the user opens the item, **Then** it shows four
   commands, each with a full model name including its version, and one command for all four.
2. **Given** Ollama runs, so the item waits and cannot be ticked, **Then** the commands are still shown.
3. **Given** Ollama is closed, **Then** the user can still move the whole folder to Quarantine or the
   Trash as today, and the commands say that running one opens Ollama.
4. **Given** any of these commands, **Then** its explanation says that it deletes at once without
   asking, and that a model the user built or imported cannot be downloaded again.

---

### User Story 4 - The same commands on the command line (Priority: P3)

A user of `yarn scan` sees the same options and explanations under each item.

**Why this priority**: the command line shows the single command today and must not say less than the app.

**Independent Test**: scan the same fake homes on the command line.

**Acceptance Scenarios**:

1. **Given** an item with several options, **When** the scan is printed, **Then** every option is there
   with its explanation, in the same order as in the app.
2. **Given** the short summary meant for sharing, **Then** it holds no container, image, volume or
   model name because of this feature.

### Edge Cases

- Docker's current context is another machine: no Docker command is shown, because it would act there;
  the item says why.
- Docker's current context is another engine on this Mac: "Docker's disk space" shows no commands,
  because they would not clean this folder; the item says why.
- The docker command is not found, or Docker cannot say which engine it uses: no commands, and why.
- Docker reports nothing unused of one kind: that kind's own item is not shown, as today. "Docker's disk
  space" still explains every option.
- A model name on disk holds characters that Ollama's names do not allow: no command is made from it,
  since a pasted command could do something else; the item says that a model was left out.
- One model only: no command for all models.
- The model store has no readable names: the item stays as today, without commands.
- Many models: every one has its command; none is cut off without saying so.
- The user changed Docker or Ollama after the scan: the commands are from the scan. A name that is gone
  makes the tool refuse; an "all unused" command acts on what is unused when it runs, and says so.

## Requirements *(mandatory)*

### Functional Requirements

**What stays the same**

- **FR-001**: The app and the command line MUST NOT run any command of this feature, and MUST NOT add a
  checkbox or remove button for a container, image, volume or single model. They MUST say that the user
  runs the command.
- **FR-002**: The items MUST stay in Needs review. The whole-folder removal of the Ollama item MUST keep
  working as before.

**What each option says**

- **FR-003**: An item MUST be able to show several options, in a fixed order from the narrowest to the
  widest. Each MUST have a title, the exact command and an explanation of: what it deletes, what stays,
  whether the tool asks first, and whether the data can be had again. A command that deletes MUST be
  told apart from one that only lists.

**Docker**

- **FR-004**: "Docker's disk space" MUST show all of these, with the explanation's main points:

  | Group | Option | Command | Must be said |
  |---|---|---|---|
  | Containers | One | `docker container rm CONTAINER_NAME` | Does not ask. Files saved inside it are lost; its volumes and image stay. Docker refuses while it runs |
  | Containers | All stopped | `docker container prune` | Asks first. The same, for every stopped container |
  | Images | One | `docker image rm IMAGE_NAME` | Does not ask. Can be pulled again from a registry; one you built must be built again |
  | Images | All not used by a container | `docker image prune -a` | Asks first. The same, for every such image |
  | Volumes | One | `docker volume rm VOLUME_NAME` | Does not ask. Its data is gone for good. Docker refuses while a container uses it |
  | Volumes | All unused without a name | `docker volume prune` | Asks first. Their data is gone for good; volumes with a name stay |
  | Volumes | All unused | `docker volume prune -a` | Asks first. Also deletes volumes with a name, such as databases; not advised |
  | Everything unused except volumes | All | `docker system prune -a` | Asks first. Stopped containers, unused images, unused networks and the build cache. It also takes images that only a stopped container used. Volumes stay, but more of them may then look unused |

- **FR-005**: The items for stopped containers, unused images and unused volumes MUST each show their
  own group's options from FR-004.
- **FR-006**: An option for one container, image or volume MUST come with the command that shows the
  names (`docker ps -a`, `docker image ls`, `docker volume ls --filter dangling=true`), marked as only
  listing, and MUST say which word to replace.
- **FR-007**: The volumes group MUST carry the warnings of User Story 2, wherever it is shown.
- **FR-008**: With Docker closed, the options of "Docker's disk space" MUST still be shown, with opening
  Docker Desktop as the first step. The app MUST NOT open it.
- **FR-009**: Docker commands MUST be shown only when Docker's current context was seen to be on this
  Mac and, for "Docker's disk space", to be Docker Desktop's own engine. Otherwise the item MUST say why
  there are none.
- **FR-010**: The item MUST keep saying that space returns to macOS only when Docker shrinks its disk
  file. It MUST NOT suggest deleting that file or lowering Docker's disk limit, which erases everything
  in Docker, and MUST NOT show any command that forces a deletion or skips Docker's question.

**Ollama**

- **FR-011**: "Ollama models" MUST show `ollama rm <name>` for every model in the store, with the full
  name and version, and with two or more models one command that names them all. Two versions of a model
  MUST count and show as two models.
- **FR-012**: Each model MUST show how much space removing it frees, not counting files that another
  model shares. A size that cannot be read MUST be shown as unknown.
- **FR-013**: The commands MUST say that Ollama deletes at once without asking, that a library model can
  be downloaded again with `ollama pull` while it is still published, that one the user built or imported
  cannot, that a model in use is stopped first, and that running the command opens Ollama if it is
  closed.
- **FR-014**: A scan MUST NOT start Ollama or Docker to fill in any of this.
- **FR-015**: A name found on disk MUST go into a command only when it holds nothing but the characters
  the tool allows in names.

**Showing and copying**

- **FR-016**: Each command MUST have its own Copy button, named so that a screen reader tells the buttons
  apart. The copied text MUST be the command of the latest scan, not text sent by the window.
- **FR-017**: In a list, the row of an item with several options MUST say that there are commands in its
  details, and MUST NOT show one of them as if it were the only one.
- **FR-018**: `scan` MUST print every option with its explanation, and `scan --json` MUST hold them as
  separate entries. The shareable summary MUST NOT gain any names.
- **FR-019**: Items of other rules that show one command MUST look and work as before.
- **FR-020**: The generated rules document MUST list every option of a rule, and the evidence document
  MUST cite the tool's own documentation for each command.

### Key Entities

- **Cleanup option**: one way the user can clean an item in Terminal: its group, title, command,
  explanation, whether it deletes or only lists, and, where known, the space it frees. It belongs to one
  item of the latest scan.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: From "Docker's disk space", the user reaches a command for only containers, only images,
  only volumes or everything unused except volumes without leaving that item, with Docker open or closed.
- **SC-002**: 100% of the commands that delete say what is deleted, what stays, whether the tool asks
  first and whether the data can be had again.
- **SC-003**: To remove one Ollama model, the user copies one command and changes nothing in it.
- **SC-004**: Nowhere is deleting all unused volumes the only or the first option.
- **SC-005**: Scanning, opening an item and copying a command change nothing in Docker or Ollama and
  start neither.
- **SC-006**: The app has no new way to delete anything.

## Assumptions

- "Llama models" means the models of Ollama. LM Studio and Hugging Face items stay as they are.
- Images are included although the request named containers and volumes as examples: it asked for all
  options, and images are often the largest part.
- For one container, image or volume the user fills in the name after looking it up. Filling in real
  Docker names would mean a list of every object, which was not asked for. Ollama's names are already
  read by its rule, so they are filled in.
- `docker system prune -a --volumes` is left out: it is two of the options above in one, and hides that
  volumes are included.
- The Docker build cache keeps its own Safe item, which the app can already run.
- A backup command for volumes is left out until it has been tested; the text only advises a backup.
- The commands act on the Docker or Ollama that the user's Terminal uses. The app cannot see settings
  made only in a shell.
- The command line's rules do not change: an agent shows these commands and does not run them as part of
  the cleaning flow.
