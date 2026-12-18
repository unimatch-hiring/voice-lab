import { LEVEL_FLOOR, LEVEL_FULL } from "./mouthFrame";

/** Milliseconds throughout. The slow envelope follows phrases, the fast one
 * catches a rise above the current phrase without following every syllable. */
export class SpeechMotion {
  energy = 0;
  tilt = 0;
  beat = 0;
  private fast = 0;
  private quiet = 500;
  private elapsed = Infinity;
  private direction = -1;
  private prominent = false;

  step(level: number, dt: number) {
    const strength = Math.max(0, Math.min(1, (level - LEVEL_FLOOR) / (LEVEL_FULL - LEVEL_FLOOR)));
    const onset = strength > 0.15 && this.quiet >= 350;
    if (onset) this.direction *= -1;
    this.quiet = strength > 0.15 ? 0 : this.quiet + dt;
    this.energy += (strength - this.energy) * (1 - Math.exp(-dt / 190));
    this.fast += (strength - this.fast) * (1 - Math.exp(-dt / 55));

    const rise = this.fast - this.energy;
    this.elapsed += dt;
    if (rise < 0.06) this.prominent = false;
    if (rise > 0.19 && !this.prominent) {
      this.prominent = true;
      if (this.elapsed >= 850) this.elapsed = 0;
    }
    this.beat = this.elapsed < 420 ? Math.sin(Math.PI * this.elapsed / 420) ** 2 : 0;
    const target = this.quiet < 220 ? this.direction * this.energy : 0;
    this.tilt += (target - this.tilt) * (1 - Math.exp(-dt / 300));
  }
}
