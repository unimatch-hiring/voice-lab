import { STAND } from "../rig/bodyPose";
import { at, during, keyed } from "./timeline";
import type { Trick } from "./trick";

const UP = 0.42;
const DOWN = 2.25;
const END = 2.85;
/** Waves a second. */
const PACE = 2.3;

const RAISED = { handROut: 1.42, handRUp: -0.50, handRFore: 0.34, palmROut: 0, palmRUp: 0.05, palmRFore: 1, gripR: 0.06, spreadR: 0.8, flexR: -0.10, elbowR: -0.15 };
const HANG = { handROut: STAND.handROut, handRUp: STAND.handRUp, handRFore: STAND.handRFore, palmROut: STAND.palmROut, palmRUp: STAND.palmRUp, palmRFore: STAND.palmRFore, gripR: STAND.gripR, spreadR: 0, flexR: STAND.flexR, elbowR: 0 };

const body = keyed([
  at(0, HANG, { side: 0, x: 0, hipRoll: 0, twist: 0, lift: STAND.lift }),
  at(0.16, { handROut: 1.16, handRUp: -1.62, handRFore: 0.46, lift: STAND.lift - 0.05 }),
  at(UP, RAISED, { side: -0.10, x: -0.10, hipRoll: 0.07, twist: 0.06, lift: STAND.lift }),
  at(DOWN, RAISED, { side: -0.10, x: -0.10, hipRoll: 0.07, twist: 0.06, lift: STAND.lift }),
  at(END, HANG, { side: 0, x: 0, hipRoll: 0, twist: 0 }),
]);

export const wave: Trick = {
  label: "Wave",
  icon: "M8.5 21v-3.2C6.9 16.7 6 15 6 13V9.2a1.2 1.2 0 0 1 2.4 0V12M8.4 11.5V6.7a1.25 1.25 0 0 1 2.5 0v4.6M10.9 11.3V6a1.25 1.25 0 0 1 2.5 0v5.3M13.4 11.5V7.7a1.2 1.2 0 0 1 2.4 0v5.8c0 1.9-.7 3.3-2 4.3V21M18.3 4.2c1.3 1 2 2.3 2.2 3.9M3.5 8.1c.2-1.6.9-2.9 2.2-3.9",
  seconds: END,
  body: (t) => {
    const pose = body(t);
    const swing = Math.sin((t - UP) * PACE * 2 * Math.PI) * during(t, UP - 0.05, DOWN, 0.2);
    // The forearm swings from the elbow, so the wrist runs along an arc and the paw trails it.
    pose.handROut = pose.handROut! + 0.19 * swing;
    pose.handRUp = pose.handRUp! - 0.07 * swing * swing;
    pose.palmROut = pose.palmROut! - 0.22 * Math.cos((t - UP) * PACE * 2 * Math.PI) * during(t, UP, DOWN, 0.2);
    pose.side = pose.side! + 0.018 * swing;
    pose.tailSide = 0.35 * Math.sin(t * 7) * during(t, 0.2, END, 0.4);
    return pose;
  },
  face: keyed([
    [0, { roll: 0, browInL: 0, browInR: 0, browOutL: 0, browOutR: 0, smileL: 0, smileR: 0, squint: 0, pitch: 0 }],
    [UP, { roll: 0.13, browInL: 0.7, browInR: 0.7, browOutL: 0.6, browOutR: 0.6, smileL: 0.5, smileR: 0.5, squint: 0.25, pitch: -0.05 }],
    [DOWN, { roll: 0.13, browInL: 0.3, browInR: 0.3, browOutL: 0.3, browOutR: 0.3, smileL: 0.5, smileR: 0.5, squint: 0.35, pitch: -0.02 }],
    [END, { roll: 0, browInL: 0, browInR: 0, browOutL: 0, browOutR: 0, smileL: 0.1, smileR: 0.1, squint: 0, pitch: 0 }],
  ]),
  jolt: keyed([[UP, { jaw: 0, wide: 0 }], [UP + 0.25, { jaw: 0.28, wide: 0.8 }], [1.5, { jaw: 0.22, wide: 0.8 }], [1.9, { jaw: 0, wide: 0 }]]),
  shot: () => ({ y: -1.02, height: 5.5, width: 3.7 }),
};
