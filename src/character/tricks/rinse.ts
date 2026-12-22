import { STAND } from "../rig/bodyPose";
import { smooth } from "../rig/math";
import { at, both, during, keyed } from "./timeline";
import type { Trick } from "./trick";

/**
 * What raccoons are named after in half the world's languages: he scrubs his paws in water
 * that is not there, checks the result with his nose, and shakes himself dry.
 */
const SCRUB = 0.45;
const SNIFF = 2.05;
const SHAKE = 3.05;
const DRY = 4.25;
const END = 5.2;

const HANG = both({ handOut: STAND.handLOut, handUp: STAND.handLUp, handFore: STAND.handLFore, palmOut: STAND.palmLOut, palmUp: STAND.palmLUp, palmFore: STAND.palmLFore, grip: STAND.gripL, spread: 0, elbow: 0, flex: STAND.flexL });
const TOGETHER = both({ handOut: 0.17, handUp: -1.52, handFore: 0.76, palmOut: -1, palmUp: 0.1, palmFore: -0.1, grip: 0.30, elbow: 0.25, flex: 0.1 });
const TO_NOSE = both({ handOut: 0.22, handUp: -0.90, handFore: 0.80, palmOut: -0.35, palmUp: 0.35, palmFore: -0.9, grip: 0.25, elbow: 0.2, flex: 0.35 });
const LOOSE = both({ handOut: 1.20, handUp: -1.66, handFore: 0.28, palmOut: -0.6, palmUp: -0.6, palmFore: 0.2, grip: 0.1, spread: 0.5, elbow: 0.3, flex: 0.1 });

const body = keyed([
  at(0, HANG, { bend: 0, hipNod: 0, lift: STAND.lift }),
  at(SCRUB, TOGETHER, { bend: 0.24, hipNod: 0.16, lift: -0.20 }),
  at(SNIFF - 0.30, TOGETHER, { bend: 0.24, hipNod: 0.16, lift: -0.20 }),
  at(SNIFF + 0.10, TO_NOSE, { bend: 0.04, hipNod: 0.02, lift: -0.08 }),
  at(SHAKE - 0.35, TO_NOSE, { bend: 0.04, hipNod: 0.02, lift: -0.08 }),
  at(SHAKE, LOOSE, { bend: 0.16, hipNod: 0.14, lift: -0.18 }),
  at(DRY - 0.10, LOOSE, { bend: 0.16, hipNod: 0.14, lift: -0.18 }),
  at(DRY + 0.35, both({ handOut: 0.92, handUp: -1.72, handFore: 0.24, palmOut: -1, palmUp: 0, palmFore: -0.2, grip: 0.5, spread: 0, elbow: 0.7, flex: 0.1 }), { bend: -0.09, hipNod: 0, lift: 0 }),
  at(END - 0.35, both({ handOut: 0.92, handUp: -1.72, handFore: 0.24 }), { bend: -0.09, lift: 0 }),
  at(END, HANG, { bend: 0, hipNod: 0, lift: STAND.lift }),
]);

const RUB = 2 * Math.PI * 3.6;
const SHIVER = 2 * Math.PI * 5.2;
/** The shake starts at the nose and runs out through the tail: each part a moment later. */
const shiver = (t: number, late: number) =>
  Math.sin((t - late) * SHIVER) * smooth(SHAKE, SHAKE + 0.25, t - late) * (1 - smooth(DRY - 0.45, DRY, t - late));

export const rinse: Trick = {
  label: "Wash up",
  icon: "M12 2.8c1.9 2.3 2.9 3.9 2.9 5.4a2.9 2.9 0 0 1-5.8 0c0-1.5 1-3.1 2.9-5.4M3.5 13.2c1.2 4.6 4.3 7.3 8.5 7.3s7.3-2.7 8.5-7.3M7.3 13.8c.8 2 2.4 3.2 4.7 3.2s3.9-1.2 4.7-3.2M5 8.2v.01M19 8.2v.01",
  seconds: END,
  body: (t) => {
    const pose = body(t);
    const rub = during(t, SCRUB - 0.1, SNIFF - 0.15, 0.2);
    const [a, b] = [Math.sin(t * RUB) * rub, Math.sin(t * RUB * 0.5) * rub];
    return {
      ...pose,
      // one paw over the other, back and forth, now this one on top and now that
      handLFore: pose.handLFore! + 0.075 * a, handRFore: pose.handRFore! - 0.075 * a,
      handLUp: pose.handLUp! + 0.055 * b, handRUp: pose.handRUp! - 0.055 * b,
      twist: 0.05 * a + 0.30 * shiver(t, 0.06),
      side: 0.02 * b,
      hipTurn: -0.20 * shiver(t, 0.13),
      x: 0.03 * shiver(t, 0.10),
      tailSide: 0.25 * Math.sin(t * 3) * rub + 0.95 * shiver(t, 0.20),
      tailUp: 0.35 * during(t, SHAKE, DRY + 0.6, 0.3),
    };
  },
  face: keyed([
    [0, { pitch: 0, browInL: 0, browInR: 0, squint: 0, press: 0, lidL: 0, lidR: 0, smileL: 0, smileR: 0, sniff: 0 }],
    [SCRUB, { pitch: 0.14, browInL: -0.45, browInR: -0.45, squint: 0.2, press: 0.6, lidL: -0.22, lidR: -0.22 }],
    [SNIFF - 0.3, { pitch: 0.14, browInL: -0.45, browInR: -0.45, squint: 0.2, press: 0.6, lidL: -0.22, lidR: -0.22 }],
    [SNIFF + 0.1, { pitch: 0.18, browInL: 0.6, browInR: 0.2, press: 0, lidL: -0.1, lidR: -0.1 }],
    [SHAKE - 0.35, { pitch: 0.12, browInL: 0.7, browInR: 0.7, lidL: 0, lidR: 0, squint: 0 }],
    [SHAKE + 0.05, { pitch: 0.14, lidL: -1, lidR: -1, squint: 0.8, browInL: -0.5, browInR: -0.5, press: 0.8 }],
    [DRY - 0.15, { pitch: 0.14, lidL: -1, lidR: -1, squint: 0.8, browInL: -0.5, browInR: -0.5, press: 0.8 }],
    [DRY + 0.3, { pitch: -0.12, lidL: 0, lidR: 0, squint: 0.3, browInL: 0.4, browInR: 0.4, press: 0, smileL: 0.6, smileR: 0.6 }],
    [END, { pitch: 0, squint: 0, browInL: 0, browInR: 0, smileL: 0.1, smileR: 0.1 }],
  ]),
  jolt: (t) => {
    const shake = shiver(t, 0);
    const wet = Math.abs(shiver(t, 0.03));
    return {
      yaw: 0.34 * shake, roll: 0.24 * shiver(t, 0.02),
      dragX: -0.16 * shiver(t, 0.05),
      earFoldL: 0.7 * wet, earFoldR: 0.6 * wet,
      sniff: Math.sin(t * 24) ** 2 * during(t, SNIFF + 0.05, SHAKE - 0.4, 0.1),
    };
  },
  shot: () => ({ y: -1.10, height: 5.4, width: 3.6 }),
};
