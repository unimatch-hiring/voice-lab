import type { Pose } from "../pose";
import { FOOT_X, FOOT_Z, STAND, type BodyPart, type BodyPose } from "../rig/bodyPose";
import { smooth } from "../rig/math";

export type FacePart = Partial<Pose>;

type Numbers<K extends string> = Partial<Record<K, number>>;

/**
 * Smooth curves through poses at moments: `[seconds, pose]`. A pose names only what matters
 * in it, everything else keeps travelling between the neighbours that do name it. The curves
 * never swing past a pose: an overshoot has to be drawn, it does not just happen.
 */
export function keyed<K extends string>(keys: readonly (readonly [number, Numbers<K>])[]): (t: number) => Numbers<K> {
  const names = [...new Set(keys.flatMap(([, pose]) => Object.keys(pose)))] as K[];
  const curves = names.map((name) => {
    const own = keys.filter(([, pose]) => pose[name] !== undefined);
    return { name, curve: through(own.map(([t]) => t), own.map(([, pose]) => pose[name]!)) };
  });
  return (t) => {
    const pose: Numbers<K> = {};
    for (const { name, curve } of curves) pose[name] = curve(t);
    return pose;
  };
}

/** Monotone cubic through points, flat before the first and after the last. */
function through(times: number[], values: number[]): (t: number) => number {
  const slopes = times.slice(1).map((t, i) => (values[i + 1] - values[i]) / (t - times[i]));
  const tangents = times.map((_, i) => {
    const [a, b] = [slopes[i - 1], slopes[i]];
    return a === undefined || b === undefined || a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return (t) => {
    const last = times.length - 1;
    if (t <= times[0]) return values[0];
    if (t >= times[last]) return values[last];
    const i = times.findIndex((at) => at > t) - 1;
    return curveBetween(values[i], tangents[i], values[i + 1], tangents[i + 1], times[i + 1] - times[i])((t - times[i]));
  };
}

/** From one value and speed to another in `length` seconds. */
export function curveBetween(a: number, va: number, b: number, vb: number, length: number): (t: number) => number {
  return (t) => {
    const u = Math.min(1, Math.max(0, t / length));
    const [u2, u3] = [u * u, u * u * u];
    return a * (2 * u3 - 3 * u2 + 1) + va * length * (u3 - 2 * u2 + u) + b * (3 * u2 - 2 * u3) + vb * length * (u3 - u2);
  };
}

export interface Step {
  foot: "L" | "R";
  from: number;
  to: number;
  x: number;
  z?: number;
  turn?: number;
  /** How high the foot is carried. */
  up?: number;
}

/** A foot only travels through the air, so nothing can slide. Feet start and are assumed to stand at home. */
export function steps(list: readonly Step[]): (t: number) => BodyPart {
  const track = (foot: "L" | "R") => {
    const mine = list.filter((s) => s.foot === foot);
    const home = { x: foot === "L" ? -FOOT_X : FOOT_X, z: FOOT_Z, turn: STAND.footLTurn };
    return (t: number) => {
      let at = { ...home };
      let up = 0;
      let roll = 0;
      for (const s of mine) {
        const next = { x: s.x, z: s.z ?? at.z, turn: s.turn ?? at.turn };
        if (t < s.from) break;
        const u = Math.min(1, (t - s.from) / (s.to - s.from));
        const { share, height } = stride(u);
        at = { x: at.x + (next.x - at.x) * share, z: at.z + (next.z - at.z) * share, turn: at.turn + (next.turn - at.turn) * share };
        up = height * (s.up ?? 0.13);
        roll = 0.55 * height * (1 - u);
      }
      return { ...at, up, roll };
    };
  };
  const [left, right] = [track("L"), track("R")];
  return (t) => {
    const [l, r] = [left(t), right(t)];
    return {
      footLX: l.x, footLZ: l.z, footLUp: l.up, footLTurn: l.turn, footLRoll: l.roll,
      footRX: r.x, footRZ: r.z, footRUp: r.up, footRTurn: r.turn, footRRoll: r.roll,
    };
  };
}

/** A step's life, 0…1: it leaves the floor before it moves and stops before it lands. */
export function stride(u: number): { share: number; height: number } {
  return { share: smooth(0.10, 0.90, u), height: smooth(0, 0.42, u) * (1 - smooth(0.55, 1, u)) };
}

/** 0 before `from`, 1 between, 0 after `to`, with soft edges. */
export const during = (t: number, from: number, to: number, soft = 0.15) =>
  smooth(from, from + soft, t) * (1 - smooth(to - soft, to, t));

/** The same limb pose for both sides: `both({ handOut: 1 })` sets `handLOut` and `handROut`. */
export function both(part: Record<string, number>): BodyPart {
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(part)) {
    const [, limb, rest] = /^(hand|elbow|palm|flex|grip|point|spread|shrug|foot)(.*)$/.exec(key)!;
    out[`${limb}L${rest}`] = out[`${limb}R${rest}`] = value;
  }
  return out as BodyPart;
}

export const at = (t: number, ...parts: BodyPart[]): readonly [number, Partial<BodyPose>] => [t, Object.assign({}, ...parts)];
