import { FOOT_X, FOOT_Z, STAND } from "../rig/bodyPose";
import { at, both, during, keyed, steps } from "./timeline";
import type { Trick } from "./trick";

const DEEP = 1.20;
const HELD = 1.75;
const END = 3.3;

const HANG = both({ handOut: STAND.handLOut, handUp: STAND.handLUp, handFore: STAND.handLFore, palmOut: STAND.palmLOut, palmUp: STAND.palmLUp, palmFore: STAND.palmLFore, grip: STAND.gripL, spread: 0, elbow: 0, flex: STAND.flexL });

const body = keyed([
  at(0, HANG, { bend: 0, hipNod: 0, lift: STAND.lift, x: 0, z: 0, twist: 0, side: 0 }),
  // the right paw draws a flourish in the air before it is laid across the belt
  at(0.38, { handROut: 1.28, handRUp: -0.92, handRFore: 0.62, palmROut: 0.2, palmRUp: 0.7, palmRFore: 0.6, gripR: 0.05, spreadR: 0.7, handLOut: 1.30, handLUp: -1.55, handLFore: 0.05, palmLOut: -0.2, palmLUp: 0.2, palmLFore: 1, gripL: 0.12, bend: -0.10, twist: -0.12, lift: 0 }),
  at(0.66, { handROut: 0.78, handRUp: -0.86, handRFore: 0.84, palmROut: -0.5, palmRUp: 0.6, palmRFore: -0.2 }),
  at(DEEP, { handROut: 0.02, handRUp: -1.66, handRFore: 0.70, palmROut: -0.2, palmRUp: 0.15, palmRFore: -1, gripR: 0.15, spreadR: 0, elbowR: 0.45, handLOut: 1.46, handLUp: -1.12, handLFore: -0.42, palmLOut: 0.1, palmLUp: 0.5, palmLFore: 0.8, gripL: 0.05, spreadL: 0.7, elbowL: 0.35, bend: 0.44, hipNod: 0.36, twist: 0.05, lift: -0.15, z: -0.16, x: -0.05 }),
  at(HELD, { handROut: 0.02, handRUp: -1.66, handRFore: 0.70, elbowR: 0.45, handLOut: 1.46, handLUp: -1.06, handLFore: -0.46, elbowL: 0.35, bend: 0.47, hipNod: 0.38, twist: 0.05, lift: -0.16, z: -0.16, x: -0.05 }),
  at(2.40, { handROut: 0.86, handRUp: -1.55, handRFore: 0.55, palmROut: -0.6, palmRUp: 0.5, palmRFore: 0.2, bend: -0.04, hipNod: 0, lift: STAND.lift, z: 0, x: 0, handLOut: 1.22, handLUp: -1.70, handLFore: 0.10, elbowR: 0.1, elbowL: 0 }),
  at(END, HANG, { bend: 0, twist: 0 }),
]);

const feet = steps([
  { foot: "R", from: 0.50, to: 0.86, x: 0.40, z: FOOT_Z - 0.46, turn: 0.42 },
  { foot: "R", from: 2.02, to: 2.40, x: FOOT_X, z: FOOT_Z, turn: STAND.footRTurn },
]);

export const bow: Trick = {
  label: "Bow",
  icon: "M8 20.5v-8.2c0-2.7 1.7-3.9 4.2-3.5l3 .5M18.3 9.2a1.9 1.9 0 1 1 0 3.8 1.9 1.9 0 0 1 0-3.8M12.8 9l-.6 5.2 2.2 1.3M4.5 20.5h15",
  seconds: END,
  body: (t) => ({ ...body(t), ...feet(t), tailUp: 0.95 * during(t, 0.6, 2.3, 0.5), tailSide: -0.25 * during(t, 0.8, 2.2, 0.4) }),
  face: keyed([
    [0, { pitch: 0, roll: 0, smileL: 0, smileR: 0, lidL: 0, lidR: 0, browInL: 0, browInR: 0 }],
    [0.4, { pitch: -0.12, roll: 0.05, smileL: 0.4, smileR: 0.4, browInL: 0.4, browInR: 0.4, lidL: 0, lidR: 0 }],
    [DEEP, { pitch: 0.12, roll: 0, lidL: -0.55, lidR: -0.55, browInL: 0.2, browInR: 0.2 }],
    [HELD, { pitch: 0.12, lidL: -0.55, lidR: -0.55 }],
    [2.4, { pitch: -0.10, lidL: 0, lidR: 0, smileL: 0.5, smileR: 0.5, browInL: 0.5, browInR: 0.5 }],
    [END, { pitch: 0, smileL: 0.1, smileR: 0.1, browInL: 0, browInR: 0 }],
  ]),
  shot: () => ({ y: -1.12, height: 5.6, width: 3.9, orbit: 0.30 }),
};
