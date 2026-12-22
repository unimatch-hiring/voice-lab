import type { Mood } from "./mood";
import type { Pose } from "./pose";
import { BODY_KEYS, STAND, type BodyPart, type BodyPose } from "./rig/bodyPose";
import { Spring } from "./rig/spring";
import { both } from "./tricks/timeline";

/** What the face half of the performance tells the body: counters, so that nothing is missed. */
export interface Cues {
  /** A new phrase of the reply began. */
  readonly phrases: number;
  /** A stressed syllable, and how strong it was. */
  readonly beats: number;
  readonly force: number;
}

const LOW = both({ handOut: 1.0, handUp: -1.88, handFore: 0.24, palmOut: -1, palmUp: 0, palmFore: -0.2 });

/** How the hands are held in each mood; talking has its own below. */
const HOLD: Record<Exclude<Mood, "speaking">, BodyPart> = {
  resting: {},
  listening: both({ handOut: 1.04, handUp: -1.90, handFore: 0.20 }),
  // loosely together over the belt: all attention
  hearing: { ...both({ handOut: 0.30, handUp: -1.72, handFore: 0.66, palmOut: -0.6, palmUp: 0.35, palmFore: -0.75, grip: 0.42, elbow: 0.18 }), handRFore: 0.72, handRUp: -1.66, bend: 0.05 },
  // a paw at the chin, the other one on the belt
  thinking: {
    handROut: 0.24, handRUp: -0.84, handRFore: 0.80, palmROut: -0.55, palmRUp: 0.45, palmRFore: -0.7, gripR: 0.58, flexR: 0.45, elbowR: -0.10,
    handLOut: 0.74, handLUp: -1.78, handLFore: 0.34, palmLOut: -1, palmLUp: -0.1, palmLFore: -0.3, gripL: 0.45, elbowL: 0.45,
    side: 0.05, bend: -0.03,
  },
  troubled: { ...both({ handOut: 1.0, handUp: -1.93, handFore: 0.26, grip: 0.2 }), bend: 0.13, lift: -0.09, tailUp: -0.35 },
};

const SHRUG = both({ handOut: 1.18, handUp: -1.42, handFore: 0.50, palmOut: 0.1, palmUp: 1, palmFore: 0.35, grip: 0.12, spread: 0.6, elbow: 0.05, shrug: 0.05 });

/** Talking hands: each phrase takes another one. */
const TALK: readonly BodyPart[] = [
  both({ handOut: 0.84, handUp: -1.50, handFore: 0.64, palmOut: -0.35, palmUp: 0.85, palmFore: 0.3, grip: 0.16, spread: 0.3 }),
  { ...LOW, handROut: 0.72, handRUp: -1.20, handRFore: 0.76, palmROut: -0.65, palmRUp: 0.55, palmRFore: 0.35, gripR: 0.14, spreadR: 0.3 },
  { ...LOW, handLOut: 0.72, handLUp: -1.20, handLFore: 0.76, palmLOut: -0.65, palmLUp: 0.55, palmLFore: 0.35, gripL: 0.14, spreadL: 0.3 },
  both({ handOut: 0.46, handUp: -1.42, handFore: 0.80, palmOut: -1, palmUp: 0.12, palmFore: 0.1, grip: 0.18 }),
  { ...LOW, handROut: 0.16, handRUp: -1.36, handRFore: 0.70, palmROut: -0.1, palmRUp: 0.05, palmRFore: -1, gripR: 0.10, elbowR: 0.15 },
  LOW,
];

/** One gesture is enough for this much talk. */
const HELD_S = 1.7;

/** Speeds are radians a second of the free spring, as in the face. */
const weight = (key: keyof BodyPose): [number, number] =>
  /^hand/.test(key) ? [7.2, 0.82] : /^(palm|flex|elbow)/.test(key) ? [7.5, 0.95] : /^(grip|point|spread)/.test(key) ? [9, 1] : [3.4, 0.95];

const KEYS = BODY_KEYS.filter((k) => !k.startsWith("foot") && !k.startsWith("leg") && !["flip", "turn", "tilt", "air", "z"].includes(k));

/** The body of somebody standing and talking: attitude, talking hands, weight moving from leg to leg. */
export class Stance {
  readonly pose: BodyPose = { ...STAND };
  private springs = new Map(KEYS.map((k) => [k, new Spring(STAND[k], ...weight(k))]));
  private time = 0;
  private mood: Mood = "resting";
  private age = 0;
  private phrases = 0;
  private beats = 0;
  private gesture = 0;
  private gestureAge = 0;

  constructor(private readonly random: () => number) {}

  /** After a trick: standing easy again, whatever was going on before it. */
  reset(): void {
    this.springs = new Map(KEYS.map((k) => [k, new Spring(STAND[k], ...weight(k))]));
    Object.assign(this.pose, STAND);
  }

  update(dt: number, mood: Mood, face: Pose, cues: Cues): BodyPose {
    this.time += dt;
    this.age = mood === this.mood ? this.age + dt : 0;
    this.mood = mood;
    this.gestureAge += dt;
    const stressed = cues.beats !== this.beats && mood === "speaking";
    // A long phrase changes hands on a stressed word, not in between.
    if (cues.phrases !== this.phrases || (stressed && this.gestureAge > HELD_S)) this.another();
    else if (stressed) this.stroke(cues.force);
    this.phrases = cues.phrases;
    this.beats = cues.beats;

    const goal: BodyPose = { ...STAND, ...this.attitude() };
    this.shiftWeight(goal, face);
    for (const [key, spring] of this.springs) this.pose[key] = spring.to(goal[key], dt);
    return this.pose;
  }

  private another(): void {
    this.gesture = (this.gesture + 1 + Math.floor(this.random() * (TALK.length - 1))) % TALK.length;
    this.gestureAge = 0;
  }

  private attitude(): BodyPart {
    if (this.mood === "speaking") return TALK[this.gesture];
    if (this.mood === "troubled" && this.age < 1.5) return SHRUG;
    return HOLD[this.mood];
  }

  /** A stressed word comes down with the hands. */
  private stroke(force: number): void {
    for (const key of ["handLUp", "handRUp"] as const) this.springs.get(key)!.velocity -= 1.5 * force;
    for (const key of ["handLFore", "handRFore"] as const) this.springs.get(key)!.velocity += 0.6 * force;
  }

  private shiftWeight(goal: BodyPose, face: Pose): void {
    const t = this.time;
    // Weight on one leg: that hip rises, the shoulders lean back over it.
    goal.x += face.sway * 2.6;
    goal.lift -= Math.abs(face.sway) * 0.25;
    goal.hipRoll -= face.sway * 1.5;
    goal.side += face.sway * 2.4;
    goal.twist += face.twist * 1.2;
    goal.hipTurn -= face.twist * 0.4;
    goal.bend += face.lean * 2.4;
    goal.shrugL += face.shoulderL;
    goal.shrugR += face.shoulderR;
    goal.handLUp += 0.012 * Math.sin(t * 0.9) + 0.02 * face.breath;
    goal.handRUp += 0.012 * Math.sin(t * 0.8 + 1.7) + 0.02 * face.breath;
    goal.handLFore += 0.015 * Math.sin(t * 0.7 + 0.4);
    goal.handRFore += 0.015 * Math.sin(t * 0.6 + 2.1);
    const lively = this.mood === "hearing" ? 0.05 : this.mood === "troubled" ? 0.03 : this.mood === "speaking" ? 0.20 : 0.14;
    goal.tailSide += lively * (Math.sin(t * 1.3) + 0.5 * Math.sin(t * 2.9 + 1));
    goal.tailUp += 0.06 * Math.sin(t * 0.8);
  }
}
