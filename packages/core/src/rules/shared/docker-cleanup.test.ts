import { describe, expect, it } from 'vitest';

import { DOCKER_CLEANUP } from './docker-cleanup.ts';

describe('Docker\'s cleanup commands', () => {
  it('are exactly the ones of the spec, narrowest first in each group', () => {
    expect(DOCKER_CLEANUP.filter((o) => o.effect === 'deletes').map((o) => [o.group, o.command, o.asksFirst])).toEqual([
      ['Containers', 'docker container rm CONTAINER_NAME', false],
      ['Containers', 'docker container prune', true],
      ['Images', 'docker image rm IMAGE_NAME', false],
      ['Images', 'docker image prune -a', true],
      ['Volumes', 'docker volume rm VOLUME_NAME', false],
      ['Volumes', 'docker volume prune', true],
      ['Volumes', 'docker volume prune -a', true],
      ['Everything unused except volumes', 'docker system prune -a', true],
    ]);
  });

  it('never force, skip a question or shrink the disk file, and name the word to replace', () => {
    for (const option of DOCKER_CLEANUP) {
      expect(option.command).not.toMatch(/\s(-f|--force|-v|--volumes)\b|reclaim|Docker\.raw/);
      expect(option.replace ?? null).toBe(/\b[A-Z]+_NAME\b/.exec(option.command)?.[0] ?? null);
    }
    expect(new Set(DOCKER_CLEANUP.map((o) => o.id)).size).toBe(DOCKER_CLEANUP.length);
  });

  it('say that volume data is gone for good, and advise against deleting all of them', () => {
    const volumes = DOCKER_CLEANUP.filter((o) => o.effect === 'deletes').filter((o) => o.group === 'Volumes');
    expect(volumes.map((o) => o.getBack)).toEqual(Array(3).fill('No. Without a backup the data is gone for good.'));
    expect(volumes.map((o) => o.warning === undefined)).toEqual([true, true, false]);
    expect(volumes[2]?.warning).toMatch(/^Not advised: .*only copy of a database/);
  });
});
