# Research: Docker's space, explained

## 1. What the folder is and why its size matters

- **Decision**: show `~/Library/Containers/com.docker.docker`, measured in allocated blocks.
- **Rationale**: Docker's [Mac FAQ](https://docs.docker.com/desktop/troubleshoot-and-support/faqs/macfaqs/)
  says Docker Desktop keeps containers and images in one large disk image file and that many tools
  report its maximum size, not its real one. The
  [backup page](https://docs.docker.com/desktop/settings-and-maintenance/backup-and-restore/) gives the
  default place. Allocated blocks are what the scanner measures anyway (constitution V).
- **Volumes**: the docs do not say outright that volumes are in that file. The
  [uninstall page](https://docs.docker.com/desktop/uninstall/) says uninstalling destroys containers,
  images and volumes, and on a real Mac the file's size matched images, containers and volumes
  together. The text says "volumes" on that basis.

## 2. Keeping it out of totals

- **Decision**: an optional mark on the finding, `countedElsewhere`; every sum skips it.
- **Rationale**: the same bytes are already in the Apps list with Docker and, with Docker running, in
  the image, container and volume items.
- **Rejected**: size unknown (untrue, constitution V); the System list (it is for places outside the
  home folder); a note without an item (cannot link from Large folders).

## 3. Whose numbers

- **Decision**: show the breakdown only when the endpoint asked is Docker Desktop's own socket,
  `~/.docker/run/docker.sock`, also through a link such as `/var/run/docker.sock`.
- **Rationale**: Colima and OrbStack are local too, but their data is not in this folder.

## 4. How space comes back

- The FAQ says space is freed when images are deleted, that this can take a few minutes, and gives a
  command that asks for it at once. The item says so and links the FAQ; it does not show that command,
  because it starts a privileged container.
- The command shown is `docker system df -v`, which only lists.

## 5. Why no removal buttons

- Deleting images, containers or volumes cannot be undone, and constitution IV allows deleting for
  good only for Safe items or from the Quarantine page.

## 6. Leftovers

- Remove app now leaves Docker's folder by default, so the leftovers rule will offer it 30 days
  later. Without the same warning there, the risk would only move.
