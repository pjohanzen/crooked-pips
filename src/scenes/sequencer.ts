/** A timed script: each yield waits that many milliseconds of scene time. */
export type Script = Generator<number, void, void>;

/** Runs one script at a time. Anything that must not overlap goes through here. */
export class Sequencer {
  private script: Script | null = null;
  private wait = 0;

  get busy(): boolean {
    return this.script !== null;
  }

  run(script: Script): void {
    this.script = script;
    this.wait = 0;
    this.update(0);
  }

  update(dt: number): void {
    this.wait -= dt;
    // Several short steps may fit in one frame at high speed.
    while (this.script && this.wait <= 0) {
      const { done, value } = this.script.next();
      if (done) this.script = null;
      else this.wait += value;
    }
  }
}
