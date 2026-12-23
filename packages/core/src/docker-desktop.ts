// Docker Desktop's data folder: where it is and what it holds, in one place for the disk rule, the
// app inventory and the leftovers rule (specs/20261223-160139-docker-space-explained/).

export const DOCKER_DESKTOP_ID = 'com.docker.docker';

/** Its default data folder, relative to the home folder; Docker's disk file is inside. */
export const DOCKER_DESKTOP_FOLDER = `Library/Containers/${DOCKER_DESKTOP_ID}`;

/** The socket of Docker Desktop's own engine, relative to the home folder. */
export const DOCKER_DESKTOP_SOCKET = '.docker/run/docker.sock';

/** What is lost with the folder. */
export const DOCKER_DESKTOP_HOLDS = 'It holds everything in Docker: images, containers and volumes. Volumes can '
  + 'hold the only copy of a database or uploads.';
