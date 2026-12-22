import type { BodyPose } from "./bodyPose";
import {
  about, add, bendLimb, between, blend, carry, clamp, cross, euler, length, lerp3, mul, rotate, scale, smooth, square, sub, unit,
  type Quat, type Vec3,
} from "./math";

/** Joints as sculpted, right side; the left one is its mirror image. */
export const JOINT = {
  hips: [0, -2.02, -0.12],
  belly: [0, -1.72, -0.12],
  chest: [0, -1.38, -0.14],
  collarbone: [0.30, -0.95, -0.12],
  shoulder: [0.80, -1.03, -0.14],
  elbow: [1.1606, -1.4583, -0.1287],
  wrist: [1.4415, -1.8595, -0.0284],
  hip: [0.34, -2.16, -0.10],
  knee: [0.40, -2.77, -0.02],
  ankle: [0.42, -3.35, -0.12],
  ball: [0.46, -3.55, 0.20],
  heel: [0.42, -3.60, -0.36],
  tail: [0, -2.04, -0.62],
} as const satisfies Record<string, Vec3>;

/** Knuckle and middle joint: four fingers, then the thumb. */
const FINGERS: readonly (readonly [Vec3, Vec3])[] = [
  [[1.5705, -2.035, 0.1119], [1.6285, -2.143, 0.1686]],
  [[1.5946, -2.0538, 0.0541], [1.6661, -2.1759, 0.0945]],
  [[1.5952, -2.0588, -0.0102], [1.6661, -2.1798, 0.0082]],
  [[1.5785, -2.0542, -0.0724], [1.6341, -2.1531, -0.0784]],
  [[1.4528, -1.9265, 0.097], [1.4751, -1.9939, 0.2036]],
];
const THUMB = 4;
const PALM: Vec3 = [-0.8185, -0.5745, -0.0064];

export const FLOOR = -3.6;
/** What the body turns about when no foot holds it. */
const CENTRE: Vec3 = [0, -1.72, -0.08];

/** Slots a vertex can name, in the order the model was packed with. */
export const BONE = {
  hips: 0, belly: 1, chest: 2, collarbone: 3, upperArm: 4, forearm: 5, cuff: 6, hand: 7,
  finger: 8, thigh: 18, shin: 19, foot: 20, toe: 21, otherCollarbone: 22,
} as const;
export const BONES = 23;

/** A rigid move: turn about the origin, then shift. */
export interface Rigid {
  turn: Quat;
  shift: Vec3;
}

export const apply = (r: Rigid, p: Vec3): Vec3 => add(rotate(r.turn, p), r.shift);
/** Turns by `turn` and brings the point `rest` to `now`. */
const pinned = (turn: Quat, rest: Vec3, now: Vec3): Rigid => ({ turn, shift: sub(now, rotate(turn, rest)) });

export interface Limbs {
  shoulder: Vec3;
  elbow: Vec3;
  wrist: Vec3;
  knuckles: Vec3;
  hip: Vec3;
  knee: Vec3;
  ankle: Vec3;
  ball: Vec3;
  heel: Vec3;
}

export interface Skeleton {
  hips: Rigid;
  chest: Rigid;
  /** Dual quaternions, eight floats a bone: what the shader takes. */
  left: Float32Array;
  right: Float32Array;
  joints: { left: Limbs; right: Limbs };
}

const mirror = (v: Vec3, side: number): Vec3 => [v[0] * side, v[1], v[2]];
const dist = (a: Vec3, b: Vec3) => length(sub(a, b));

const UPPER_ARM = dist(JOINT.shoulder, JOINT.elbow);
const FOREARM = dist(JOINT.elbow, JOINT.wrist);
const THIGH = dist(JOINT.hip, JOINT.knee);
const SHIN = dist(JOINT.knee, JOINT.ankle);
const LEG = THIGH + SHIN;

/** An upright tube the hands have to stay out of: the trunk, a sleeve's width around it. */
const TRUNK = { out: 0.80, fore: 0.62, z: -0.08, top: -0.95, bottom: -2.35 };
/** How gradually its surface is felt, a share of its width. */
const SKIN = 0.04;

/** Moves a wrist that would be inside the body to its surface, without a kink where it meets it. */
function clearOfTrunk([x, y, z]: Vec3): Vec3 {
  const off = Math.max(Math.hypot(x / TRUNK.out, (z - TRUNK.z) / TRUNK.fore), 0.05);
  const kept = 1 + SKIN * Math.log1p(Math.exp((off - 1) / SKIN));
  const height = smooth(TRUNK.bottom, TRUNK.bottom + 0.15, y) * (1 - smooth(TRUNK.top - 0.15, TRUNK.top, y));
  const push = 1 + height * (kept / off - 1);
  return [x * push, y, TRUNK.z + (z - TRUNK.z) * push];
}

function writeBone(out: Float32Array, slot: number, { turn: q, shift: t }: Rigid) {
  const o = slot * 8;
  out[o] = q[0];
  out[o + 1] = q[1];
  out[o + 2] = q[2];
  out[o + 3] = q[3];
  out[o + 4] = 0.5 * (t[0] * q[3] + t[1] * q[2] - t[2] * q[1]);
  out[o + 5] = 0.5 * (t[1] * q[3] + t[2] * q[0] - t[0] * q[2]);
  out[o + 6] = 0.5 * (t[2] * q[3] + t[0] * q[1] - t[1] * q[0]);
  out[o + 7] = -0.5 * (t[0] * q[0] + t[1] * q[1] + t[2] * q[2]);
}

interface Arm {
  hand: Vec3;
  elbow: number;
  palm: Vec3;
  flex: number;
  grip: number;
  point: number;
  spread: number;
  shrug: number;
}

interface Foot {
  at: Vec3;
  turn: number;
  roll: number;
}

function collarbone(side: number, arm: Arm, chest: Rigid): Rigid {
  // Nobody lifts a hand overhead from the shoulder joint alone.
  const raise = arm.shrug * 1.7 + 0.42 * smooth(-1.25, -0.2, arm.hand[1]);
  const reach = 0.30 * smooth(0.35, 0.95, arm.hand[2]);
  const local = mul(about([0, 0, 1], side * raise), about([0, 1, 0], -side * reach));
  const at = mirror(JOINT.collarbone, side);
  return pinned(mul(chest.turn, local), at, apply(chest, at));
}

function poseArm(out: Float32Array, side: number, arm: Arm, chest: Rigid, collar: Rigid) {
  const rest = (v: Vec3) => mirror(v, side);
  const shoulder = apply(collar, rest(JOINT.shoulder));
  const target = apply(chest, rest(clearOfTrunk(arm.hand)));
  const way = unit(sub(target, shoulder));
  // The elbow of a hanging arm points back and a little out; wherever the arm swings it is
  // carried along the shortest way, so it never flips over.
  const loose = rotate(carry(rotate(chest.turn, [0, -1, 0]), way), rotate(chest.turn, rest([0.42, 0, -0.91])));
  const pole = rotate(about(way, side * arm.elbow), loose);
  const { middle: elbow, end: wrist, hinge } = bendLimb(shoulder, target, UPPER_ARM, FOREARM, pole, 0.09);

  const upper = unit(sub(elbow, shoulder));
  const fore = unit(sub(wrist, elbow));
  const restUpper = rest(unit(sub(JOINT.elbow, JOINT.shoulder)));
  const restFore = rest(unit(sub(JOINT.wrist, JOINT.elbow)));
  const restHinge = cross(restFore, restUpper);
  writeBone(out, BONE.upperArm, pinned(between(restUpper, restHinge, upper, hinge), rest(JOINT.shoulder), shoulder));
  writeBone(out, BONE.forearm, pinned(between(restFore, restHinge, fore, hinge), rest(JOINT.elbow), elbow));

  const palm = square(rotate(chest.turn, rest(arm.palm)), fore);
  const cuff = between(restFore, rest(PALM), fore, palm);
  writeBone(out, BONE.cuff, pinned(cuff, rest(JOINT.wrist), wrist));
  const hand = pinned(mul(about(cross(fore, palm), arm.flex), cuff), rest(JOINT.wrist), wrist);
  writeBone(out, BONE.hand, hand);

  const curlAxis = cross(restFore, rest(PALM));
  FINGERS.forEach(([knuckle, middle], i) => {
    const thumb = i === THUMB;
    const grip = arm.grip * (i === 0 ? 1 - arm.point : 1);
    const along = unit(sub(rest(middle), rest(knuckle)));
    // The thumb folds across the palm, not into it.
    const axis = thumb ? unit(cross(along, add(scale(rest(PALM), 0.75), scale(sub(rest(FINGERS[2][0]), rest(knuckle)), 2)))) : curlAxis;
    const fan = thumb ? 0.35 : (1.5 - i) * 0.16;
    const first = mul(about(rest(PALM), -side * arm.spread * fan), about(axis, grip * (thumb ? 0.75 : 1.35)));
    const second = mul(first, about(axis, grip * (thumb ? 0.80 : 1.55)));
    const a = pinned(mul(hand.turn, first), rest(knuckle), apply(hand, rest(knuckle)));
    writeBone(out, BONE.finger + 2 * i, a);
    writeBone(out, BONE.finger + 2 * i + 1, pinned(mul(hand.turn, second), rest(middle), apply(a, rest(middle))));
  });
  return { shoulder, elbow, wrist, knuckles: apply(hand, rest(FINGERS[2][1])) };
}

/** A foot standing where it was put: on its sole, on the ball with the heel up, or on the heel. */
function standFoot(side: number, foot: Foot): Rigid {
  const flat = euler(side * foot.turn, 0, 0);
  const tipped = euler(side * foot.turn, foot.roll, 0);
  const ball = mirror(JOINT.ball, side);
  const standing = pinned(flat, ball, [foot.at[0], foot.at[1] + ball[1], foot.at[2]]);
  if (foot.roll >= 0) return pinned(tipped, ball, apply(standing, ball));
  const heel = mirror(JOINT.heel, side);
  return pinned(tipped, heel, apply(standing, heel));
}

function poseLeg(out: Float32Array, side: number, foot: Foot, body: BodyPose, hips: Rigid) {
  const rest = (v: Vec3) => mirror(v, side);
  const hip = apply(hips, rest(JOINT.hip));
  const onFloor = standFoot(side, foot);
  const carried = pinned(mul(hips.turn, euler(side * 0.12, body.legNod, 0)), rest(JOINT.ankle),
    add(hip, rotate(hips.turn, rest([body.legOut, body.legUp, body.legFore]))));
  const turn = blend(onFloor.turn, carried.turn, body.air);
  const target = lerp3(apply(onFloor, rest(JOINT.ankle)), apply(carried, rest(JOINT.ankle)), body.air);

  const ahead = add(rotate(onFloor.turn, [0, 0.15, 1]), rotate(hips.turn, rest([0.12, 0, 1])));
  const pole = lerp3(ahead, rotate(hips.turn, rest([0.16, 0.5, 1])), body.air);
  const { middle: knee, end: ankle, hinge } = bendLimb(hip, target, THIGH, SHIN, pole);
  const thigh = unit(sub(knee, hip));
  const shin = unit(sub(ankle, knee));
  const restThigh = rest(unit(sub(JOINT.knee, JOINT.hip)));
  const restShin = rest(unit(sub(JOINT.ankle, JOINT.knee)));
  const restHinge = cross(restShin, restThigh);
  writeBone(out, BONE.thigh, pinned(between(restThigh, restHinge, thigh, hinge), rest(JOINT.hip), hip));
  writeBone(out, BONE.shin, pinned(between(restShin, restHinge, shin, hinge), rest(JOINT.knee), knee));
  const boot = pinned(turn, rest(JOINT.ankle), ankle);
  writeBone(out, BONE.foot, boot);
  // Up on the ball of the foot, the toes stay flat.
  const lifted = Math.max(foot.roll, 0) * (1 - body.air);
  const toes = mul(turn, about([1, 0, 0], -lifted));
  const ball = apply(boot, rest(JOINT.ball));
  writeBone(out, BONE.toe, pinned(toes, rest(JOINT.ball), ball));
  return { hip, knee, ankle, ball, heel: apply(boot, rest(JOINT.heel)) };
}

/** The highest the pelvis can be with both planted feet still reached. */
function reachable(hips: Rigid, feet: readonly Rigid[]): number {
  let drop = 0;
  feet.forEach((foot, i) => {
    const side = i ? 1 : -1;
    const hip = apply(hips, mirror(JOINT.hip, side));
    const ankle = apply(foot, mirror(JOINT.ankle, side));
    const flat = Math.hypot(hip[0] - ankle[0], hip[2] - ankle[2]);
    const tall = Math.sqrt(Math.max((LEG * 0.996) ** 2 - flat * flat, 0));
    drop = Math.max(drop, hip[1] - ankle[1] - tall);
  });
  return drop;
}

export function poseSkeleton(b: BodyPose): Skeleton {
  const whole = euler(b.turn, b.flip, b.tilt);
  const pelvis = mul(whole, euler(b.hipTurn, b.hipNod, b.hipRoll));
  const centre: Vec3 = [CENTRE[0] + b.x, CENTRE[1] + b.lift, CENTRE[2] + b.z];
  let hips = pinned(pelvis, JOINT.hips, add(centre, rotate(whole, sub(JOINT.hips, CENTRE))));

  const footL: Foot = { at: [b.footLX, b.footLUp, b.footLZ], turn: b.footLTurn, roll: b.footLRoll };
  const footR: Foot = { at: [b.footRX, b.footRUp, b.footRZ], turn: b.footRTurn, roll: b.footRRoll };
  // A leg only has its length: rather than let a planted foot slip, the body comes down to it.
  const drop = reachable(hips, [standFoot(-1, footL), standFoot(1, footR)]) * (1 - clamp(b.air * 4, 0, 1));
  hips = { turn: hips.turn, shift: add(hips.shift, [0, -drop, 0]) };

  const half = euler(b.twist / 2, b.bend / 2, b.side / 2);
  const belly = pinned(mul(hips.turn, half), JOINT.belly, apply(hips, JOINT.belly));
  const chest = pinned(mul(belly.turn, half), JOINT.chest, apply(belly, JOINT.chest));

  const armL: Arm = { hand: [b.handLOut, b.handLUp, b.handLFore], elbow: b.elbowL, palm: [b.palmLOut, b.palmLUp, b.palmLFore], flex: b.flexL, grip: b.gripL, point: b.pointL, spread: b.spreadL, shrug: b.shrugL };
  const armR: Arm = { hand: [b.handROut, b.handRUp, b.handRFore], elbow: b.elbowR, palm: [b.palmROut, b.palmRUp, b.palmRFore], flex: b.flexR, grip: b.gripR, point: b.pointR, spread: b.spreadR, shrug: b.shrugR };
  const collarL = collarbone(-1, armL, chest);
  const collarR = collarbone(1, armR, chest);

  const build = (side: number, arm: Arm, foot: Foot, mine: Rigid, other: Rigid) => {
    const out = new Float32Array(BONES * 8);
    writeBone(out, BONE.hips, hips);
    writeBone(out, BONE.belly, belly);
    writeBone(out, BONE.chest, chest);
    writeBone(out, BONE.collarbone, mine);
    writeBone(out, BONE.otherCollarbone, other);
    return { out, limbs: { ...poseArm(out, side, arm, chest, mine), ...poseLeg(out, side, foot, b, hips) } };
  };
  const left = build(-1, armL, footL, collarL, collarR);
  const right = build(1, armR, footR, collarR, collarL);
  return { hips, chest, left: left.out, right: right.out, joints: { left: left.limbs, right: right.limbs } };
}
