// The Terminal commands that clean Docker, with what each one deletes: fixed texts, shown and copied,
// never run by Mac Cleaner (specs/20261228-145953-cleanup-commands/). Within a group they go from the
// narrowest to the widest. Evidence: section 25.
import type { CleanupOption, DeletingOption, ListingOption, Source } from '../types.ts';

type Fixed<T extends CleanupOption> = Omit<T, 'template' | 'effect'>;

function lists(option: Fixed<ListingOption>): ListingOption {
  return { ...option, template: option.id, effect: 'lists' };
}

function deletes(option: Fixed<DeletingOption>): DeletingOption {
  return { ...option, template: option.id, effect: 'deletes' };
}

const CONTAINER_BACK = 'The container can be made again from its image. Files that were only inside it are gone for good.';
const IMAGE_BACK = 'Images from a registry can be pulled again while they are still published. Images you built must be built again.';
const VOLUME_BACK = 'No. Without a backup the data is gone for good.';

export const CONTAINER_CLEANUP: readonly CleanupOption[] = [
  lists({
    id: 'containers/list',
    group: 'Containers',
    title: 'See the names',
    command: 'docker ps -a',
    shows: 'all containers with their names; "Exited" means stopped.',
  }),
  deletes({
    id: 'containers/one',
    group: 'Containers',
    title: 'One container',
    command: 'docker container rm CONTAINER_NAME',
    replace: 'CONTAINER_NAME',
    deletes: 'this container and every file saved inside it. Docker refuses while it runs.',
    stays: 'its image and its volumes. Its volumes may then look unused.',
    asksFirst: false,
    getBack: CONTAINER_BACK,
  }),
  deletes({
    id: 'containers/stopped',
    group: 'Containers',
    title: 'All stopped containers',
    command: 'docker container prune',
    deletes: 'every stopped container and every file saved inside them.',
    stays: 'running containers, all images and all volumes. Volumes of the deleted containers may then look unused.',
    asksFirst: true,
    getBack: CONTAINER_BACK,
  }),
];

export const IMAGE_CLEANUP: readonly CleanupOption[] = [
  lists({
    id: 'images/list',
    group: 'Images',
    title: 'See the names',
    command: 'docker image ls',
    shows: 'all images with their names and sizes. Images share parts, so removing one can free less than its size.',
  }),
  deletes({
    id: 'images/one',
    group: 'Images',
    title: 'One image',
    command: 'docker image rm IMAGE_NAME',
    replace: 'IMAGE_NAME',
    deletes: 'this name, and the image itself when it has no other name. Docker refuses while a container uses '
      + 'it, also a stopped one.',
    stays: 'containers, volumes and the parts other images share.',
    asksFirst: false,
    getBack: IMAGE_BACK,
  }),
  deletes({
    id: 'images/unused',
    group: 'Images',
    title: 'All images no container uses',
    command: 'docker image prune -a',
    deletes: 'every image that no container, running or stopped, uses.',
    stays: 'images in use, all containers and all volumes.',
    asksFirst: true,
    getBack: IMAGE_BACK,
  }),
];

export const VOLUME_CLEANUP: readonly CleanupOption[] = [
  lists({
    id: 'volumes/list',
    group: 'Volumes',
    title: 'See the unused ones',
    command: 'docker volume ls --filter dangling=true',
    shows: 'the volumes no container uses. A long random name means a volume without a name of its own.',
  }),
  deletes({
    id: 'volumes/one',
    group: 'Volumes',
    title: 'One volume',
    command: 'docker volume rm VOLUME_NAME',
    replace: 'VOLUME_NAME',
    deletes: 'this volume and all data in it. Docker refuses while a container uses it, also a stopped one.',
    stays: 'everything else.',
    asksFirst: false,
    getBack: VOLUME_BACK,
  }),
  deletes({
    id: 'volumes/unnamed',
    group: 'Volumes',
    title: 'All unused volumes without a name',
    command: 'docker volume prune',
    deletes: 'every unused volume that Docker named itself, with all data in it.',
    stays: 'volumes with a name of their own, and volumes a container uses.',
    asksFirst: true,
    getBack: VOLUME_BACK,
  }),
  deletes({
    id: 'volumes/unused',
    group: 'Volumes',
    title: 'All unused volumes',
    command: 'docker volume prune -a',
    warning: 'Not advised: this also deletes volumes with a name, which can hold the only copy of a database.',
    deletes: 'every volume no container uses, with all data in it.',
    stays: 'volumes a container uses, containers and images.',
    asksFirst: true,
    getBack: VOLUME_BACK,
  }),
];

/** Shown wherever the volume commands are. */
export const VOLUME_WARNING = 'A volume can hold the only copy of a database or uploads. "Unused" only means that no '
  + 'container points to it now, and removing containers makes more volumes look unused. Back up what you need first.';

/** Everything, for "Docker's disk space". */
export const DOCKER_CLEANUP: readonly CleanupOption[] = [
  ...CONTAINER_CLEANUP,
  ...IMAGE_CLEANUP,
  ...VOLUME_CLEANUP,
  deletes({
    id: 'all/unused',
    group: 'Everything unused except volumes',
    title: 'Containers, images, networks and build cache',
    command: 'docker system prune -a',
    deletes: 'all stopped containers with the files inside them, all images no running container uses, unused '
      + 'networks and the build cache.',
    stays: 'running containers with their images, and all volumes. More volumes may then look unused.',
    asksFirst: true,
    getBack: 'Mostly: images are pulled or built again and builds are slower at first. Files that were only inside '
      + 'a container are gone for good.',
  }),
];

/** Docker's pages for these commands, next to the pruning guide. */
export const CONTAINER_SOURCES: readonly Source[] = [
  { kind: 'official', title: 'docker container rm | Docker Docs', url: 'https://docs.docker.com/reference/cli/docker/container/rm/' },
  { kind: 'official', title: 'docker container prune | Docker Docs', url: 'https://docs.docker.com/reference/cli/docker/container/prune/' },
];
export const IMAGE_SOURCES: readonly Source[] = [
  { kind: 'official', title: 'docker image rm | Docker Docs', url: 'https://docs.docker.com/reference/cli/docker/image/rm/' },
  { kind: 'official', title: 'docker image prune | Docker Docs', url: 'https://docs.docker.com/reference/cli/docker/image/prune/' },
];
export const VOLUME_SOURCES: readonly Source[] = [
  { kind: 'official', title: 'docker volume rm | Docker Docs', url: 'https://docs.docker.com/reference/cli/docker/volume/rm/' },
  { kind: 'official', title: 'docker volume prune | Docker Docs', url: 'https://docs.docker.com/reference/cli/docker/volume/prune/' },
];
export const SYSTEM_PRUNE: Source = {
  kind: 'official',
  title: 'docker system prune | Docker Docs',
  url: 'https://docs.docker.com/reference/cli/docker/system/prune/',
};
