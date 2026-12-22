/**
 * One instant of the body below the neck, as plain numbers: they can be blended, sprung and
 * asserted on one by one, and no pose can be half of something.
 *
 * Every limb has its own side and `out` runs away from the body on both, so the same numbers
 * on both sides are a symmetrical pose. "L" and "R" are the viewer's, as in `Pose`.
 */
export interface BodyPose {
  /** Pelvis over the floor: aside, up from standing, towards the viewer. */
  x: number;
  lift: number;
  z: number;
  /** The whole body about its centre of mass; `flip` runs forwards, a backflip is negative. */
  turn: number;
  flip: number;
  tilt: number;
  /** Pelvis alone: tilt, turn, nod. */
  hipRoll: number;
  hipTurn: number;
  hipNod: number;
  /** Spine: forwards, aside (+ to the viewer's right), turned. */
  bend: number;
  side: number;
  twist: number;

  shrugL: number;
  shrugR: number;

  /** Wrist, as seen from the chest at rest: out from the middle, up, forward. */
  handLOut: number;
  handLUp: number;
  handLFore: number;
  handROut: number;
  handRUp: number;
  handRFore: number;
  /** Elbow swung about the line from shoulder to wrist; + lifts it outwards. */
  elbowL: number;
  elbowR: number;
  /** Where the palm faces, from the chest: out, up, forward. */
  palmLOut: number;
  palmLUp: number;
  palmLFore: number;
  palmROut: number;
  palmRUp: number;
  palmRFore: number;
  /** Wrist bent towards the palm. */
  flexL: number;
  flexR: number;
  /** Fingers: 0 flat … 1 fist; `point` keeps the first one straight; `spread` fans them. */
  gripL: number;
  gripR: number;
  pointL: number;
  pointR: number;
  spreadL: number;
  spreadR: number;

  /** Ball of the foot on the floor: aside on screen, up, towards the viewer. */
  footLX: number;
  footLUp: number;
  footLZ: number;
  footRX: number;
  footRUp: number;
  footRZ: number;
  /** Toes outwards; heel off the floor (below zero the toes are). */
  footLTurn: number;
  footRTurn: number;
  footLRoll: number;
  footRRoll: number;

  /** 0 the feet belong to the floor … 1 to the pelvis, and the four below place them. */
  air: number;
  /** Ankle from the hip joint: out, up, forward; and the foot's nod. */
  legOut: number;
  legUp: number;
  legFore: number;
  legNod: number;

  /** Tail: raised, swung to the viewer's right. */
  tailUp: number;
  tailSide: number;
}

export const FOOT_X = 0.5;
export const FOOT_Z = 0.2;

/** Standing easy: knees soft, arms hanging, palms to the thighs. */
export const STAND: Readonly<BodyPose> = {
  x: 0, lift: -0.045, z: 0,
  turn: 0, flip: 0, tilt: 0,
  hipRoll: 0, hipTurn: 0, hipNod: 0,
  bend: 0, side: 0, twist: 0,
  shrugL: 0, shrugR: 0,
  handLOut: 1.09, handLUp: -1.95, handLFore: 0.10,
  handROut: 1.09, handRUp: -1.95, handRFore: 0.10,
  elbowL: 0, elbowR: 0,
  palmLOut: -1, palmLUp: -0.1, palmLFore: -0.35,
  palmROut: -1, palmRUp: -0.1, palmRFore: -0.35,
  flexL: 0.12, flexR: 0.12,
  gripL: 0.24, gripR: 0.24, pointL: 0, pointR: 0, spreadL: 0, spreadR: 0,
  footLX: -FOOT_X, footLUp: 0, footLZ: FOOT_Z,
  footRX: FOOT_X, footRUp: 0, footRZ: FOOT_Z,
  footLTurn: 0.16, footRTurn: 0.16, footLRoll: 0, footRRoll: 0,
  air: 0, legOut: 0.06, legUp: -1.12, legFore: 0.02, legNod: 0.35,
  tailUp: 0, tailSide: 0,
};

export type BodyPart = Partial<BodyPose>;
export const BODY_KEYS = Object.keys(STAND) as (keyof BodyPose)[];
