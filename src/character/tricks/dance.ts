import { FOOT_X, STAND, type BodyPart } from "../rig/bodyPose";
import { at, both, during, keyed, steps, type Step } from "./timeline";
import type { Trick } from "./trick";

/** 118 beats a minute; four bars of four and a pose to finish on. */
const BEAT = 60 / 118;
const beat = (n: number) => n * BEAT;
const POSE = 16;
const END = beat(20);

const HANG = both({ handOut: STAND.handLOut, handUp: STAND.handLUp, handFore: STAND.handLFore, palmOut: STAND.palmLOut, palmUp: STAND.palmLUp, palmFore: STAND.palmLFore, grip: STAND.gripL, spread: 0, elbow: 0, flex: STAND.flexL, point: 0 });

/** Swaps the sides of a pose, so a move learnt to the right is danced to the left. */
function mirrored(part: BodyPart): BodyPart {
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(part) as [string, number][]) {
    const swapped = key.replace(/^(hand|elbow|palm|flex|grip|point|spread|shrug)([LR])/, (_, limb: string, side: string) => limb + (side === "L" ? "R" : "L"));
    out[swapped] = ["x", "hipRoll", "hipTurn", "side", "twist", "tailSide"].includes(key) ? -value : value;
  }
  return out;
}

// ── the moves, one side of each ──────────────────────────────────────────────

const FISTS = both({ grip: 0.95, palmOut: -0.9, palmUp: -0.1, palmFore: -0.3, elbow: 0.42, flex: 0 });
/** Step to the right: the right fist up, the left one back. */
const groove: BodyPart = { ...FISTS, handROut: 0.86, handRUp: -0.92, handRFore: 0.72, handLOut: 1.12, handLUp: -1.62, handLFore: 0.12, x: 0.34, hipRoll: -0.17, side: 0.20, twist: -0.32, hipTurn: 0.14 };
/** The same place with the feet together: the fists change over. */
const grooveIn: BodyPart = { ...FISTS, handROut: 1.12, handRUp: -1.62, handRFore: 0.12, handLOut: 0.86, handLUp: -0.92, handLFore: 0.72, x: 0.42, hipRoll: 0.14, side: -0.15, twist: 0.32, hipTurn: -0.14 };

const HIP_HAND = { handLOut: 0.82, handLUp: -1.80, handLFore: 0.26, palmLOut: -1, palmLUp: 0, palmLFore: -0.2, gripL: 0.55, elbowL: 0.75 };
/** Saturday night: a paw to the sky… */
const skyward: BodyPart = { ...HIP_HAND, handROut: 1.52, handRUp: -0.16, handRFore: 0.22, palmROut: -0.2, palmRUp: 0.1, palmRFore: 1, gripR: 0.95, pointR: 1, elbowR: 0, flexR: 0, x: 0.20, hipRoll: -0.20, side: 0.12, twist: -0.24, hipTurn: 0.10 };
/** …and across to the floor. */
const floorward: BodyPart = { ...HIP_HAND, handROut: 0.04, handRUp: -1.60, handRFore: 0.80, palmROut: -0.2, palmRUp: -0.5, palmRFore: -0.8, gripR: 0.95, pointR: 1, elbowR: 0.35, flexR: 0, x: -0.20, hipRoll: 0.18, side: -0.12, twist: 0.36, hipTurn: -0.12, bend: 0.10 };

const PALMS = { ...both({ palmOut: 0, palmUp: 0.1, palmFore: 1, grip: 0.04, spread: 0.8, flex: 0, elbow: -0.1, point: 0 }), bend: 0 };
/** Both paws in the air, the whole of him swaying under them. */
const swayRight: BodyPart = { ...PALMS, handROut: 1.52, handRUp: -0.34, handRFore: 0.28, handLOut: 1.20, handLUp: -0.10, handLFore: 0.28, x: 0.24, hipRoll: -0.18, side: 0.26, twist: 0, hipTurn: 0 };

/** The last chord: the sky again, and a wink. */
const finale: BodyPart = { ...skyward, handROut: 1.50, handRUp: -0.10, x: 0.14, hipRoll: -0.18, side: 0.06, bend: -0.10 };

const moves = keyed([
  at(0, HANG, { x: 0, hipRoll: 0, side: 0, twist: 0, hipTurn: 0, bend: 0 }),
  at(beat(0.9), groove), at(beat(1.9), grooveIn), at(beat(2.9), mirrored(groove), { x: -0.02 }), at(beat(3.9), mirrored(grooveIn), { x: 0 }),
  at(beat(4.9), mirrored(groove)), at(beat(5.9), mirrored(grooveIn)), at(beat(6.9), groove, { x: 0.02 }), at(beat(7.9), grooveIn, { x: 0 }),
  at(beat(8.8), skyward), at(beat(9.2), skyward), at(beat(9.8), floorward), at(beat(10.2), floorward), at(beat(10.8), skyward), at(beat(11.2), skyward), at(beat(11.8), floorward), at(beat(12.1), floorward),
  at(beat(12.9), swayRight), at(beat(13.9), mirrored(swayRight)), at(beat(14.9), swayRight), at(beat(15.7), mirrored(swayRight)),
  at(beat(POSE + 0.45), finale), at(beat(18.4), finale),
  at(END, HANG, { x: 0, hipRoll: 0, side: 0, twist: 0, hipTurn: 0, bend: 0 }),
]);

// ── the feet ─────────────────────────────────────────────────────────────────

const go = (foot: Step["foot"], n: number, x: number, up = 0.12): Step => ({ foot, from: beat(n), to: beat(n + 0.62), x, up });
const WIDE = 0.66;
const feet = steps([
  go("R", 0.2, 0.86), go("L", 1.2, 0.02), go("L", 2.2, -FOOT_X), go("R", 3.2, 0.12),
  // the other way; he goes on from where he stands
  go("L", 4.2, -0.86), go("R", 5.2, -0.02), go("R", 6.2, FOOT_X), go("L", 7.2, -0.12),
  go("R", 8.05, WIDE), go("L", 8.35, -WIDE),
  go("R", 18.5, FOOT_X), go("L", 19.0, -FOOT_X),
]);

/** Down on every beat and up between: the knees are where the music gets in. */
const bounce = (t: number) => Math.cos((t / BEAT) * 2 * Math.PI) * during(t, 0.1, beat(POSE), 0.35);

export const dance: Trick = {
  label: "Dance",
  icon: "M13.6 2.8a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4M12.6 8.6 11 14l3.6 2.6-.8 4.9M11 14l-1.6 3.6-4 .6M5.2 7.2l3.6 2.6 3.8-1.2 2.8 2.6 3.8-2",
  seconds: END,
  body: (t) => {
    const pose = moves(t);
    const down = bounce(t);
    return {
      ...pose,
      ...feet(t),
      lift: STAND.lift - 0.085 * during(t, 0, END, 0.4) - 0.10 * down,
      bend: pose.bend! + 0.08 * down,
      shrugL: 0.022 * down, shrugR: 0.022 * down,
      tailSide: 0.75 * Math.sin((t / BEAT) * Math.PI) * during(t, 0.1, beat(POSE), 0.4),
      tailUp: 0.30 * during(t, 0.2, END, 0.5),
    };
  },
  face: (t) => ({
    ...expression(t),
    pitch: 0.17 * bounce(t),
    roll: 0.17 * Math.sin((t / BEAT) * Math.PI) * during(t, 0.1, beat(8)) + (expression(t).roll ?? 0),
  }),
  jolt: keyed([
    [beat(8), { jaw: 0, wide: 0 }], [beat(8.8), { jaw: 0.30, wide: 0.8 }], [beat(11.8), { jaw: 0.24, wide: 0.8 }], [beat(12.5), { jaw: 0, wide: 0 }],
    [beat(POSE), { jaw: 0.10, wide: 0.6, lidR: 0 }], [beat(16.5), { lidR: 0 }], [beat(16.8), { lidR: -0.95 }], [beat(17.4), { lidR: -0.95 }], [beat(17.8), { lidR: 0 }], [beat(18.4), { jaw: 0, wide: 0 }],
  ]),
  shot: () => ({ y: -1.02, height: 5.7, width: 4.1 }),
};

const expression = keyed([
  [0, { smileL: 0, smileR: 0, squint: 0, browInL: 0, browInR: 0, browOutL: 0, browOutR: 0, yaw: 0, roll: 0 }],
  [beat(1), { smileL: 0.4, smileR: 0.5, squint: 0.3, browInL: 0.1, browInR: 0.1, yaw: 0 }],
  [beat(8), { smileL: 0.4, smileR: 0.5, squint: 0.3, browInL: 0.1, browInR: 0.1, yaw: 0, roll: 0 }],
  [beat(8.8), { yaw: 0.22, browInL: 0.6, browInR: 0.6, browOutL: 0.4, browOutR: 0.4 }],
  [beat(9.8), { yaw: -0.18 }], [beat(10.8), { yaw: 0.22 }], [beat(11.8), { yaw: -0.18 }],
  [beat(12.6), { yaw: 0, browInL: 0.2, browInR: 0.2 }],
  [beat(POSE), { yaw: 0.10, roll: -0.13, smileL: 0.35, smileR: 0.75, squint: 0.35, browInL: 0.5, browInR: 0, browOutL: 0.5, browOutR: 0 }],
  [beat(18.4), { roll: -0.13, smileL: 0.35, smileR: 0.75, squint: 0.35, browInL: 0.5, browOutL: 0.5 }],
  [END, { roll: 0, smileL: 0.1, smileR: 0.1, squint: 0, browInL: 0, browOutL: 0, browInR: 0, browOutR: 0, yaw: 0 }],
]);
