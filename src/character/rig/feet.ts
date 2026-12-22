import { stride } from "../tricks/timeline";
import { FOOT_X, FOOT_Z, STAND, type BodyPart, type BodyPose } from "./bodyPose";

interface Foot {
  x: number;
  z: number;
  turn: number;
  up: number;
  roll: number;
  /** The step it is taking, or null when it carries weight. */
  step: { from: { x: number; z: number; turn: number; up: number; roll: number }; age: number } | null;
}

const STEP_S = 0.30;
const LIFT = 0.12;
/** Closer to home than this a foot stays put: nobody shuffles for a centimetre. */
const NEAR = 0.05;

/**
 * The feet of somebody who just stands: where a trick left them, until one after the other
 * they step back home. A planted foot is never moved, that would be sliding.
 */
export class Feet {
  private readonly home = [-FOOT_X, FOOT_X];
  private readonly feet: [Foot, Foot] = [this.planted(0), this.planted(1)];

  private planted(i: number): Foot {
    return { x: this.home[i], z: FOOT_Z, turn: STAND.footLTurn, up: 0, roll: 0, step: null };
  }

  private away(i: number): number {
    const { x, z, turn } = this.feet[i];
    return Math.hypot(x - this.home[i], z - FOOT_Z) + 0.2 * Math.abs(turn - STAND.footLTurn);
  }

  get atHome(): boolean {
    return this.feet.every((foot, i) => !foot.step && this.away(i) < NEAR);
  }

  /** Takes the feet over from a trick, one of them perhaps in mid-air. */
  take(b: BodyPose): void {
    const read = [
      { x: b.footLX, z: b.footLZ, turn: b.footLTurn, up: b.footLUp, roll: b.footLRoll },
      { x: b.footRX, z: b.footRZ, turn: b.footRTurn, up: b.footRUp, roll: b.footRRoll },
    ];
    read.forEach((now, i) => {
      const lifted = now.up > 0.005 || Math.abs(now.roll) > 0.02;
      // A hair above the floor is on it: no step will come to put it down.
      Object.assign(this.feet[i], now, lifted ? { step: { from: now, age: 0 } } : { up: 0, roll: 0, step: null });
    });
  }

  update(dt: number, free: boolean): void {
    this.feet.forEach((foot, i) => this.move(foot, i, dt));
    if (!free || this.feet.some((f) => f.step)) return;
    const far = this.away(0) > this.away(1) ? 0 : 1;
    if (this.away(far) < NEAR) return;
    const { x, z, turn, up, roll } = this.feet[far];
    this.feet[far].step = { from: { x, z, turn, up, roll }, age: 0 };
  }

  private move(foot: Foot, i: number, dt: number): void {
    if (!foot.step) return;
    const { from } = foot.step;
    foot.step.age += dt;
    const u = Math.min(1, foot.step.age / STEP_S);
    const { share, height } = stride(u);
    foot.x = from.x + (this.home[i] - from.x) * share;
    foot.z = from.z + (FOOT_Z - from.z) * share;
    foot.turn = from.turn + (STAND.footLTurn - from.turn) * share;
    // Already lifted, it only has to come down.
    const left = (1 - u) ** 2;
    foot.up = from.up * left + LIFT * height * (from.up > 0.005 ? 0.4 : 1);
    foot.roll = from.roll * left + 0.4 * height * (1 - u);
    if (u >= 1) foot.step = null;
  }

  get pose(): BodyPart {
    const [l, r] = this.feet;
    return {
      footLX: l.x, footLZ: l.z, footLTurn: l.turn, footLUp: l.up, footLRoll: l.roll,
      footRX: r.x, footRZ: r.z, footRTurn: r.turn, footRUp: r.up, footRRoll: r.roll,
    };
  }
}
