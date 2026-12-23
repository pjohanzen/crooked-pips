import type { Assets } from '../assets/assetLoader';
import { Actor } from '../assets/spriteAnim';
import { TOTAL_ROUNDS, roundDef } from '../engine/catalog';

export type HostMood = 'deal' | 'flinch' | 'gloat' | 'beaten';
export type HostName = 'the_dealer' | 'the_croupier_skull';

/** The two hosts were drawn with different strips, so scenes ask for a mood and never for a strip. */
export const HOST_STRIPS: Record<HostName, Record<HostMood, string>> = {
  the_dealer: { deal: 'deal', flinch: 'lose', gloat: 'win', beaten: 'lose' },
  the_croupier_skull: { deal: 'curse', flinch: 'curse', gloat: 'curse', beaten: 'defeated' },
};

/** The skull runs the final round and every boss round of Endless. The dealer runs the rest. */
export function hostName(round: number): HostName {
  const { boss } = roundDef(round);
  const skull = boss === 'the_house' || (boss !== null && round > TOTAL_ROUNDS);
  return skull ? 'the_croupier_skull' : 'the_dealer';
}

/** Whoever sits across the table this round. */
export class Host extends Actor {
  readonly isSkull: boolean;
  private readonly strips: Record<HostMood, string>;

  constructor(assets: Assets, round: number) {
    const name = hostName(round);
    super(assets, name);
    this.isSkull = name === 'the_croupier_skull';
    this.strips = HOST_STRIPS[name];
  }

  react(mood: HostMood, after: string | null = 'idle'): void {
    this.play(this.strips[mood], after);
  }

  /** The dealer enjoys a bust for good. The skull laughs once and waits for the next player. */
  gloatOverBust(): void {
    this.react('gloat', this.isSkull ? 'idle' : null);
  }
}
