import type { BodyPart } from "../rig/bodyPose";
import { smooth } from "../rig/math";
import { at, both, curveBetween, during, keyed } from "./timeline";
import type { Trick } from "./trick";

/** Units a second squared. He is about five units tall; a little under true weight reads better. */
const GRAVITY = 30;
const CROUCH = 0.72;
const TAKE_OFF = 0.87;
const FLIGHT = 0.74;
export const TOUCH_DOWN = TAKE_OFF + FLIGHT;
const ABSORBED = TOUCH_DOWN + 0.16;
const END = 3.5;

/** Pelvis over standing at each contact: low with the legs loaded, high on the toes. */
const LOADED = -0.60;
const LEAVING = 0.10;
const LANDING = -0.10;
const LAUNCH = (LANDING - LEAVING) / FLIGHT + (GRAVITY * FLIGHT) / 2;
const IMPACT = LAUNCH - GRAVITY * FLIGHT;
/** Legs as a spring that swallows the fall without a bounce; softer is a deeper landing. */
const LEGS = 7.6;

const push = curveBetween(LOADED, 0, LEAVING, LAUNCH, TAKE_OFF - CROUCH);
const sink = keyed<"lift">([[0, { lift: -0.045 }], [0.24, { lift: 0.02 }], [CROUCH - 0.06, { lift: LOADED }], [CROUCH, { lift: LOADED }]]);

function lift(t: number): number {
  if (t < CROUCH) return sink(t).lift!;
  if (t < TAKE_OFF) return push(t - CROUCH);
  if (t < TOUCH_DOWN) {
    const s = t - TAKE_OFF;
    return LEAVING + LAUNCH * s - (GRAVITY * s * s) / 2;
  }
  const s = t - TOUCH_DOWN;
  const from = LANDING + 0.045;
  return -0.045 + (from + (IMPACT + LEGS * from) * s) * Math.exp(-LEGS * s);
}

/** How tightly he is folded, over the flight's life 0…1. */
const tuck = (u: number) => smooth(0.06, 0.34, u) * (1 - smooth(0.60, 0.90, u));

/** Leaves the ground already leaning back, lands a touch short of upright, over his feet. */
const LEAN = 0.30;
const SHORT = 0.16;

/** Nothing turns him in the air: folded he spins faster, stretched slower, as a skater does. */
const spin = (() => {
  const count = 200;
  const turned = [0];
  for (let i = 0; i < count; i++) turned.push(turned[i] + 1 / (1 - 0.62 * tuck((i + 0.5) / count)));
  return (u: number) => {
    const x = Math.min(Math.max(u, 0), 1) * count;
    const i = Math.min(Math.floor(x), count - 1);
    return (turned[i] + (turned[i + 1] - turned[i]) * (x - i)) / turned[count];
  };
})();

function flip(t: number): number {
  if (t < TAKE_OFF) return -LEAN * smooth(CROUCH, TAKE_OFF + 0.05, t) ** 1.5;
  const start = -LEAN * smooth(CROUCH, TAKE_OFF + 0.05, TAKE_OFF) ** 1.5;
  const end = -2 * Math.PI + SHORT;
  if (t < TOUCH_DOWN) return start + (end - start) * spin((t - TAKE_OFF) / FLIGHT);
  return -2 * Math.PI + SHORT * (1 - smooth(0, 0.34, t - TOUCH_DOWN));
}

const UP = both({ handOut: 0.92, handUp: -0.05, handFore: 0.42, palmOut: -0.6, palmUp: 0.1, palmFore: 0.6, grip: 0.15, elbow: 0.2 });
const KNEES = both({ handOut: 0.66, handUp: -1.72, handFore: 0.66, palmOut: -0.9, palmUp: -0.1, palmFore: -0.4, grip: 0.55, elbow: 0.25 });
const SPREAD = both({ handOut: 1.52, handUp: -0.72, handFore: 0.32, palmOut: 0.1, palmUp: 0.25, palmFore: 1, grip: 0, spread: 0.9, elbow: 0.1 });
const HANG = both({ handOut: 1.09, handUp: -1.95, handFore: 0.10, palmOut: -1, palmUp: -0.1, palmFore: -0.35, grip: 0.24, spread: 0, elbow: 0 });

const body = keyed([
  at(0, HANG, { bend: 0, hipNod: 0 }, both({ footRoll: 0 })),
  // up on the toes with the arms rising: the breath before
  at(0.26, both({ handOut: 0.98, handUp: -0.62, handFore: 0.86, palmOut: -0.6, palmUp: -0.5, palmFore: 0.4, grip: 0.2, footRoll: 0.16 }), { bend: -0.05, hipNod: 0 }),
  // down, arms thrown back
  at(CROUCH - 0.08, both({ handOut: 1.16, handUp: -1.72, handFore: -0.58, palmOut: -0.8, palmUp: -0.2, palmFore: 0.2, grip: 0.5, footRoll: 0 }), { bend: 0.42, hipNod: 0.42 }),
  // everything goes up at once
  at(TAKE_OFF, UP, { bend: -0.16, hipNod: -0.08 }, both({ footRoll: 0.75 })),
  at(TAKE_OFF + 0.26 * FLIGHT, KNEES, { bend: 0.62, hipNod: 0.20 }),
  at(TAKE_OFF + 0.64 * FLIGHT, KNEES, { bend: 0.62, hipNod: 0.20 }, both({ footRoll: 0 })),
  at(TOUCH_DOWN, both({ handOut: 1.18, handUp: -1.05, handFore: 0.55, palmOut: -0.3, palmUp: -0.8, palmFore: 0.3, grip: 0.1 }), { bend: 0.10, hipNod: 0.10 }),
  at(ABSORBED + 0.02, both({ handOut: 1.22, handUp: -1.38, handFore: 0.62, palmOut: -0.2, palmUp: -1, palmFore: 0.2 }), { bend: 0.24, hipNod: 0.34 }),
  // arms wide: there!
  at(2.28, SPREAD, { bend: -0.10, hipNod: 0, shrugL: 0.02, shrugR: 0.02 }),
  at(2.80, SPREAD, { bend: -0.10, hipNod: 0, shrugL: 0.02, shrugR: 0.02 }),
  at(END, HANG, { bend: 0, hipNod: 0, shrugL: 0, shrugR: 0 }),
]);

const legs = keyed([
  at(TAKE_OFF, { legOut: 0.06, legUp: -1.14, legFore: -0.10, legNod: 0.95 }),
  at(TAKE_OFF + 0.30 * FLIGHT, { legOut: 0.12, legUp: -0.36, legFore: 0.46, legNod: 0.55 }),
  at(TAKE_OFF + 0.62 * FLIGHT, { legOut: 0.12, legUp: -0.36, legFore: 0.46, legNod: 0.45 }),
  at(TOUCH_DOWN - 0.04, { legOut: 0.10, legUp: -1.10, legFore: 0.16, legNod: -0.10 }),
]);

export const backflip: Trick = {
  label: "Backflip",
  icon: "M5.5 15.5a7.5 7.5 0 1 1 13 0M5.5 15.5 2.6 13.6M5.5 15.5l1.2-3.3M12 9a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5M4 20.5h16",
  seconds: END,
  // Once he has loaded his legs there is no way back but over.
  committed: [CROUCH - 0.10, ABSORBED],
  body: (t): BodyPart => ({
    ...body(t),
    ...legs(t),
    lift: lift(t),
    flip: flip(t),
    air: smooth(TAKE_OFF, TAKE_OFF + 0.13, t) * (1 - smooth(TOUCH_DOWN - 0.12, TOUCH_DOWN, t)),
    tailUp: 0.5 * during(t, TAKE_OFF, TOUCH_DOWN) - 0.3 * during(t, 0.3, TAKE_OFF),
  }),
  face: keyed([
    [0, { pitch: 0, browInL: 0, browInR: 0, smileL: 0, smileR: 0, squint: 0, press: 0, lidL: 0, lidR: 0 }],
    [0.55, { pitch: -0.24, browInL: -0.5, browInR: -0.5, squint: 0.3, press: 0.5, lidL: 0, lidR: 0, smileL: 0, smileR: 0 }],
    [TAKE_OFF, { pitch: -0.10, press: 0.8, lidL: 0.05, lidR: 0.05 }],
    [TAKE_OFF + 0.2, { pitch: 0.22, lidL: -0.5, lidR: -0.5, squint: 0.6, browInL: -0.6, browInR: -0.6 }],
    [TOUCH_DOWN - 0.1, { pitch: 0.16, lidL: 0.1, lidR: 0.1, press: 0.6 }],
    [ABSORBED, { pitch: -0.34, browInL: 0.6, browInR: 0.6, press: 0.2, squint: 0.1 }],
    [2.2, { pitch: -0.10, smileL: 0.6, smileR: 0.6, browInL: 0.7, browInR: 0.7, lidL: 0.08, lidR: 0.08, squint: 0.3, press: 0 }],
    [2.8, { pitch: -0.08, smileL: 0.6, smileR: 0.6, browInL: 0.5, browInR: 0.5, squint: 0.3 }],
    [END, { pitch: 0, smileL: 0.1, smileR: 0.1, browInL: 0, browInR: 0, squint: 0, lidL: 0, lidR: 0 }],
  ]),
  jolt: keyed([
    [ABSORBED + 0.1, { jaw: 0, wide: 0 }],
    [2.15, { jaw: 0.42, wide: 0.9 }],
    [2.75, { jaw: 0.34, wide: 0.9 }],
    [3.1, { jaw: 0, wide: 0 }],
  ]),
  // From the side a flip is a flip; from the front it is a disappearing act.
  shot: (t) => ({ y: -0.46, height: 7.4, width: 4.2, orbit: t < TOUCH_DOWN ? 0.62 : 0 }),
};
