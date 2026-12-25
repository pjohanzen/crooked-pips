import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HOST_STRIPS, hostName } from '../../src/scenes/host';

const animations = Object.keys(
  (JSON.parse(readFileSync('public/assets/crooked_pips/data/animations.json', 'utf8')) as { animations: object })
    .animations,
);

describe('the host across the table', () => {
  it('has a drawn strip for every mood, whoever is hosting', () => {
    const wanted = Object.entries(HOST_STRIPS).flatMap(([name, moods]) =>
      ['idle', ...Object.values(moods)].map((strip) => `${name}_${strip}`),
    );
    expect(wanted.filter((name) => !animations.includes(name))).toEqual([]);
  });

  it('is the skull in round 8 and in every boss round of Endless', () => {
    const rounds = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(rounds.filter((round) => hostName(round) === 'the_croupier_skull')).toEqual([8, 11, 14, 17, 20]);
  });
});
