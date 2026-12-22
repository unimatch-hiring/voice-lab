import type { Shape } from "../lib/mouthFrames";
import type { Mood } from "./mood";
import { REST, type Pose } from "./pose";
import { clamp, smooth } from "./rig/math";
import { Spring } from "./rig/spring";

/** What the character can sense this frame. */
export interface Senses {
  mood: Mood;
  /** Counter from `MoodReader`: a change is a barge-in. */
  interruptions: number;
  /** Loudness of the reply leaving the speaker, or null when nothing is playing. */
  voice: number | null;
  shape: Shape;
  /** Loudness of the visitor, 0…1. */
  heard: number;
}

/** Moves a share of the way that does not depend on the frame rate. */
const ease = (from: number, to: number, seconds: number, dt: number) =>
  to + (from - to) * Math.exp(-dt / seconds);
/** One hump over a gesture's life: quick in, slower out. */
const hump = (t: number, peak: number) => smooth(0, peak, t) * (1 - smooth(peak, 1, t));

type Part = Partial<Record<keyof Pose, number>>;

/** What a trick asks of the face: `face` through its springs, `jolt` straight on top. */
export interface Direction {
  face?: Part;
  jolt?: Part;
}

interface Gesture {
  age: number;
  length: number;
  /** Offsets over the pose at a moment of its life, 0…1. */
  at: (t: number) => Part;
}

/** Standing attitude of each mood. Everything else is added on top. */
const STANCE: Record<Mood, Part> = {
  resting: { lidL: 0.80, lidR: 0.80, smileL: 0.40, smileR: 0.34, squint: 0.12, pupil: 0.5, glow: 0.8, earSwivelL: 0.10, earSwivelR: 0.12, pitch: 0.01 },
  listening: { lidL: 0.90, lidR: 0.90, smileL: 0.50, smileR: 0.44, squint: 0.14, pupil: 0.62, glow: 1, push: 0.03, lean: 0.010, browInL: 0.12, browInR: 0.10, browOutL: 0.10, browOutR: 0.05, earSwivelL: -0.06, earSwivelR: -0.06, earFoldL: -0.06, earFoldR: -0.06 },
  hearing: { lidL: 0.94, lidR: 0.94, smileL: 0.36, smileR: 0.30, squint: 0.16, pupil: 0.74, glow: 1.12, push: 0.07, lean: 0.022, browInL: 0.26, browInR: 0.18, browOutL: 0.24, browOutR: 0.08, earSwivelL: -0.16, earSwivelR: -0.16, earFoldL: -0.12, earFoldR: -0.12 },
  thinking: { lidL: 0.82, lidR: 0.74, smileL: 0.62, smileR: 0.24, press: 0.40, squint: 0.34, pupil: 0.42, glow: 1, push: -0.03, lean: -0.012, pitch: -0.05, browInL: 0.42, browOutL: 0.62, browInR: -0.42, browOutR: -0.12, earSwivelL: 0.10, earFoldL: 0.02, earSwivelR: 0.46, earFoldR: 0.20 },
  speaking: { lidL: 0.88, lidR: 0.88, smileL: 0.48, smileR: 0.42, squint: 0.16, pupil: 0.58, glow: 1.05, push: 0.02, browInL: 0.08, browInR: 0.08, browOutL: 0.10, browOutR: 0.08, earSwivelL: 0.06, earSwivelR: 0.08 },
  troubled: { lidL: 0.70, lidR: 0.72, smileL: -0.22, smileR: -0.10, squint: 0.10, pupil: 0.5, glow: 0.35, push: -0.02, lean: -0.008, pitch: 0.05, roll: -0.06, browInL: 0.72, browInR: 0.62, browOutL: -0.30, browOutR: -0.22, earSwivelL: 0.34, earSwivelR: 0.30, earFoldL: 0.46, earFoldR: 0.40, shoulderL: -0.012, shoulderR: -0.012 },
};

/** Lips for each sound class: jaw at full loudness, then the shape of the opening. */
const LIPS: Record<Shape, { jaw: number; round: number; wide: number; upperLip: number; press: number }> = {
  AI: { jaw: 0.78, round: 0, wide: 0.30, upperLip: 0.25, press: 0 },
  L: { jaw: 0.50, round: 0, wide: 0.55, upperLip: 0.30, press: 0 },
  O: { jaw: 0.56, round: 0.95, wide: 0, upperLip: 0, press: 0 },
  FV: { jaw: 0.20, round: 0, wide: 0.40, upperLip: 0.55, press: 0.8 },
  MBP: { jaw: 0.10, round: 0.2, wide: 0, upperLip: 0, press: 1 },
};

/** Loudness range of speech, see `mouthFrame.ts` where it was measured on the fixtures. */
const VOICE_FLOOR = 0.1;
const VOICE_FULL = 0.5;
/** How far eyes turn in the head before the head has to follow. */
const EYE_REACH = 0.42;

/** Speeds are radians a second of the free spring: 6 is a lazy move, 20 a twitch. */
const WEIGHT: Partial<Record<keyof Pose, [number, number]>> = {
  roll: [5.5, 0.85], push: [5, 1], sway: [2.4, 0.95], twist: [2.8, 0.9], lean: [3.2, 0.95],
  shoulderL: [6, 0.9], shoulderR: [5.4, 0.9], squint: [9, 1],
  smileL: [7, 0.95], smileR: [6.2, 0.95], press: [16, 1], pupil: [3.2, 1], glow: [7, 1],
  browInL: [15, 0.75], browOutL: [13, 0.75], browInR: [14, 0.78], browOutR: [12, 0.78],
  earSwivelL: [14, 0.55], earFoldL: [15, 0.55], earSwivelR: [13, 0.55], earFoldR: [14, 0.55],
};
const WEIGHTED = Object.keys(WEIGHT) as (keyof Pose)[];

export class Performer {
  readonly pose: Pose = { ...REST };
  /** Counters the hands follow: phrases begun, stressed syllables, and how strong the last was. */
  phrases = 0;
  beats = 0;
  force = 0;

  private readonly springs = Object.fromEntries(
    WEIGHTED.map((k) => [k, new Spring(REST[k], ...WEIGHT[k]!)]),
  ) as Record<keyof Pose, Spring>;
  private readonly yaw = new Spring(0, 7.5, 0.86);
  private readonly pitch = new Spring(0, 8.5, 0.80);
  private readonly dragX = new Spring(0, 13, 0.32);
  private readonly dragY = new Spring(0, 13, 0.32);

  private mood: Mood = "resting";
  private moodAge = 0;
  private seenInterruptions: number | null = null;
  private gestures: Gesture[] = [];
  private time = 0;

  /** Where the eyes are aimed in the room; 0,0 is the visitor's face. */
  private aim = { x: 0, y: 0 };
  private look = { x: 0, y: 0 };
  private onVisitor = true;
  private nextLook = 1.2;
  /** Which way this thought looks; a new one may look the other way. */
  private side = 1;

  private nextBlink = 1.6;
  private blinkAge = Infinity;
  private blinkDepth = 1;
  private blinkAgain = false;

  private lungs = 0.3;
  private breathAge = 0;
  private breathLength = 4.2;

  private nextShift = 3;
  private stand = { sway: 0, twist: 0, shoulderL: 0, shoulderR: 0 };
  private nextFlick = 4;
  private nextSniff = 7;

  private jaw = 0;
  private lips = { round: 0, wide: 0, upperLip: 0, press: 0 };
  private loud = 0;
  private slow = 0;
  private quiet = 0;
  private nextBeat = 0;
  private carriage = { yaw: 0, roll: 0, pitch: 0 };

  private heardSlow = 0;
  private spokenFor = 0;
  private silentFor = 0;
  private nextNod = 0;
  private nextAttend = 0;

  constructor(private readonly random: () => number = Math.random) {}

  update(dt: number, sensed: Senses, trick: Direction | null = null): Pose {
    // Nobody ponders in mid-somersault: performing, he is with the visitor.
    const busy = trick && (sensed.mood === "thinking" || sensed.mood === "resting");
    const senses: Senses = busy ? { ...sensed, mood: "listening" } : sensed;
    if (trick) this.lookAtVisitor(0.4);
    this.time += dt;
    this.moodAge += dt;
    if (senses.mood !== this.mood) this.turnTo(senses.mood);
    if (this.seenInterruptions !== null && senses.interruptions > this.seenInterruptions) this.startle();
    this.seenInterruptions = senses.interruptions;

    this.listen(senses, dt);
    this.speak(senses, dt);
    this.fidget(dt);
    this.aimEyes(dt);

    const target = this.compose(trick?.face);
    const pose = this.pose;
    for (const key of WEIGHTED) pose[key] = this.springs[key].to(target[key], dt);

    this.turnHead(target, dt);
    this.blink(target, dt);
    this.breathe(senses, dt);

    pose.jaw = this.jaw;
    pose.round = this.lips.round;
    pose.wide = this.lips.wide;
    pose.upperLip = this.lips.upperLip;
    pose.press = clamp(Math.max(this.lips.press, pose.press), 0, 1);
    pose.sniff = target.sniff;
    pose.pupil = clamp(pose.pupil, 0, 1);
    pose.glow = Math.max(0, pose.glow);
    // Springs start from their own values each frame, so what is added here does not pile up.
    for (const [key, value] of Object.entries(trick?.jolt ?? {}) as [keyof Pose, number][]) {
      // A trick may laugh, but never talks over the reply.
      pose[key] = key === "jaw" || key === "wide" ? Math.max(pose[key], value) : pose[key] + value;
    }
    return pose;
  }

  private between(lo: number, hi: number): number {
    return lo + (hi - lo) * this.random();
  }

  private play(length: number, at: Gesture["at"]): void {
    this.gestures.push({ age: 0, length, at });
  }

  // ── changes of mood ────────────────────────────────────────────────────────

  private turnTo(next: Mood): void {
    const before = this.mood;
    this.mood = next;
    this.moodAge = 0;
    this.gestures = this.gestures.filter((g) => g.age / g.length > 0.4);
    this.nextLook = this.time + this.between(0.05, 0.25);

    if (before === "resting" && next !== "troubled") {
      // Someone is here: a glance, a lift of the brows, a small nod.
      this.lookAtVisitor(2.5);
      this.flashBrows(0.8);
      this.nod(0.11, 0.62);
    } else if (next === "thinking") {
      this.side = this.random() < 0.72 ? this.side : -this.side;
    } else if (next === "speaking") {
      this.quickBreath();
      this.phrases += 1;
      if (before === "thinking") this.flashBrows(0.45);
      if (this.random() < 0.6) this.triggerBlink();
    } else if (next === "listening" && before === "speaking") {
      // Handing the floor over: eyes back, chin a little up, waiting.
      this.lookAtVisitor(3);
      this.play(0.9, (t) => ({ pitch: -0.045 * hump(t, 0.4), browInL: 0.35 * hump(t, 0.35), browInR: 0.30 * hump(t, 0.4) }));
    } else if (next === "troubled") {
      this.aim = { x: 0.10, y: -0.26 };
      this.onVisitor = false;
      this.nextLook = this.time + 1.5;
      this.play(1.5, (t) => {
        const up = hump(t, 0.35);
        return { shoulderL: 0.055 * up, shoulderR: 0.048 * up, roll: -0.05 * up };
      });
    }
  }

  /** Talked over: the mouth is already shut by the sound stopping, the rest reacts. */
  private startle(): void {
    this.lookAtVisitor(2.2);
    this.play(0.95, (t) => {
      const jolt = hump(t, 0.11);
      const yieldFloor = hump(clamp((t - 0.28) / 0.72, 0, 1), 0.4);
      return {
        push: -0.16 * jolt + 0.03 * yieldFloor,
        pitch: -0.13 * jolt + 0.10 * yieldFloor,
        roll: 0.07 * yieldFloor * this.side,
        browInL: 0.85 * jolt, browOutL: 0.75 * jolt, browInR: 0.80 * jolt, browOutR: 0.80 * jolt,
        lidL: 0.10 * jolt, lidR: 0.10 * jolt,
        earFoldL: 0.85 * jolt, earFoldR: 0.72 * jolt, earSwivelL: 0.4 * jolt, earSwivelR: 0.35 * jolt,
        shoulderL: 0.030 * jolt, shoulderR: 0.026 * jolt,
        press: 0.9 * jolt,
        glow: 0.7 * jolt,
      };
    });
    this.nextBlink = Math.min(this.nextBlink, this.time + 0.20);
  }

  // ── gestures ───────────────────────────────────────────────────────────────

  private nod(depth: number, length: number, twice = false): void {
    this.play(twice ? length * 1.7 : length, (t) => {
      const first = twice ? hump(clamp(t * 1.75, 0, 1), 0.38) : hump(t, 0.38);
      const second = twice ? 0.55 * hump(clamp((t - 0.46) / 0.54, 0, 1), 0.38) : 0;
      return { pitch: depth * (first + second), squint: 0.10 * (first + second), smileL: 0.10 * first, smileR: 0.12 * first };
    });
  }

  private flashBrows(size: number): void {
    const lead = this.random() < 0.5;
    this.play(0.55, (t) => ({
      browInL: size * hump(t, lead ? 0.28 : 0.38), browOutL: size * 0.8 * hump(t, lead ? 0.30 : 0.42),
      browInR: size * hump(t, lead ? 0.38 : 0.28), browOutR: size * 0.8 * hump(t, lead ? 0.42 : 0.30),
    }));
  }

  private flickEar(): void {
    const left = this.random() < 0.5;
    const turns = this.random() < 0.4 ? 2 : 1;
    this.play(0.26 * turns, (t) => {
      const v = hump((t * turns) % 1, 0.3);
      return left ? { earSwivelL: 0.75 * v, earFoldL: 0.45 * v } : { earSwivelR: 0.75 * v, earFoldR: 0.45 * v };
    });
  }

  // ── hearing the visitor ────────────────────────────────────────────────────

  private listen({ heard, mood }: Senses, dt: number): void {
    const voiced = mood === "hearing";
    this.heardSlow = ease(this.heardSlow, heard, 0.4, dt);
    if (voiced && heard > this.heardSlow * 1.5 + 0.08 && this.random() < dt * 5) {
      // Ears catch the stressed words, one a little before the other.
      const lead = this.random();
      this.play(0.34, (t) => ({ earSwivelL: -0.24 * hump(t, 0.25 + 0.2 * lead), earSwivelR: -0.24 * hump(t, 0.45 - 0.2 * lead), earFoldL: -0.10 * hump(t, 0.3), earFoldR: -0.10 * hump(t, 0.4) }));
      if (this.random() < 0.3) this.nod(0.06, 0.4);
    }
    if (voiced && this.time > this.nextAttend) this.attend();

    if (voiced && heard > 0.05) {
      this.spokenFor += dt;
      this.silentFor = 0;
    } else {
      this.silentFor += dt;
    }
    // People nod when a phrase ends, not while it runs.
    const floor = mood === "hearing" || mood === "listening";
    if (floor && this.spokenFor > 1.1 && this.silentFor > 0.16 && this.time > this.nextNod) {
      const long = this.spokenFor > 4;
      if (this.random() < (long ? 0.95 : 0.7)) this.nod(this.between(0.13, 0.20), this.between(0.5, 0.72), long && this.random() < 0.6);
      this.nextNod = this.time + this.between(1.8, 4.2);
      this.spokenFor = 0;
    }
    if (!floor) this.spokenFor = 0;
  }

  /** A listener keeps finding a better angle to hear from. */
  private attend(): void {
    this.nextAttend = this.time + this.between(1.8, 4.2);
    this.side = this.random() < 0.65 ? -this.side : this.side;
    this.carriage = { yaw: -this.side * this.between(0.02, 0.09), roll: this.side * this.between(0.04, 0.13), pitch: this.between(-0.02, 0.05) };
  }

  // ── the reply ──────────────────────────────────────────────────────────────

  private speak({ voice, shape }: Senses, dt: number): void {
    const level = voice === null ? 0 : clamp((voice - VOICE_FLOOR) / (VOICE_FULL - VOICE_FLOOR), 0, 1);
    const lips = LIPS[shape];
    // Square root: quiet syllables still have to be seen, loud ones must not gape.
    const open = level > 0 ? lips.jaw * (0.22 + 0.78 * Math.sqrt(level)) * smooth(0, 0.12, level) : 0;
    this.jaw = ease(this.jaw, open, open > this.jaw ? 0.030 : 0.042, dt);
    if (this.jaw < 0.004) this.jaw = 0;
    const share = smooth(0, 0.15, level);
    for (const key of ["round", "wide", "upperLip", "press"] as const) {
      this.lips[key] = ease(this.lips[key], lips[key] * share, key === "press" ? 0.035 : 0.055, dt);
    }

    this.loud = ease(this.loud, level, 0.05, dt);
    this.slow = ease(this.slow, level, 0.55, dt);
    this.quiet = level > 0.04 ? 0 : this.quiet + dt;

    if (this.mood !== "speaking") return;
    if (this.quiet > 0.22 && this.quiet - dt <= 0.22) this.newPhrase();
    if (this.loud > this.slow * 1.28 + 0.07 && this.time > this.nextBeat) {
      this.beat(clamp((this.loud - this.slow) * 2.2, 0.3, 1));
      this.nextBeat = this.time + this.between(0.42, 1.05);
    }
  }

  /** Each phrase is said to the visitor from a slightly different angle. */
  private newPhrase(): void {
    this.phrases += 1;
    const turn = this.random() < 0.5 ? -1 : 1;
    this.carriage = { yaw: turn * this.between(0.03, 0.15), roll: turn * this.between(-0.03, 0.10), pitch: this.between(-0.03, 0.03) };
    this.quickBreath();
    if (this.random() < 0.45) this.triggerBlink();
  }

  /** A stressed syllable: the head marks it, sometimes the brows or a shoulder do. */
  private beat(force: number): void {
    this.beats += 1;
    this.force = force;
    const kind = this.random();
    const tilt = (this.random() < 0.5 ? -1 : 1) * force;
    this.play(this.between(0.34, 0.5), (t) => ({ pitch: 0.085 * force * hump(t, 0.32), roll: kind > 0.6 ? 0.055 * tilt * hump(t, 0.4) : 0, yaw: kind > 0.8 ? 0.05 * tilt * hump(t, 0.4) : 0 }));
    if (kind < 0.38) this.flashBrows(0.35 + 0.45 * force);
    else if (kind > 0.85) this.play(0.7, (t) => ({ [tilt > 0 ? "shoulderR" : "shoulderL"]: 0.040 * force * hump(t, 0.35) }));
  }

  // ── being alive in between ─────────────────────────────────────────────────

  private fidget(dt: number): void {
    if (this.time > this.nextShift) {
      this.nextShift = this.time + this.between(4.5, 11);
      const side = this.stand.sway > 0 ? -1 : 1;
      const size = this.mood === "hearing" ? 0.5 : 1;
      this.stand = {
        sway: side * this.between(0.015, 0.055) * size, twist: -side * this.between(0, 0.06) * size,
        shoulderL: this.between(-0.012, 0.014), shoulderR: this.between(-0.012, 0.014),
      };
    }
    if (this.time > this.nextFlick) {
      this.nextFlick = this.time + this.between(3.5, 10);
      this.flickEar();
    }
    if (this.time > this.nextSniff) {
      this.nextSniff = this.time + this.between(8, 18);
      if (this.mood === "resting" || this.mood === "listening" || this.mood === "thinking") {
        this.play(0.75, (t) => ({ sniff: Math.sin(t * Math.PI * 6) ** 2 * (1 - t), pitch: -0.02 * hump(t, 0.3) }));
      }
    }
    for (const g of this.gestures) g.age += dt;
    this.gestures = this.gestures.filter((g) => g.age < g.length);
  }

  // ── eyes ───────────────────────────────────────────────────────────────────

  private lookAtVisitor(seconds: number): void {
    this.onVisitor = true;
    this.aim = { x: this.between(-0.02, 0.02), y: this.between(-0.02, 0.025) };
    this.nextLook = this.time + seconds;
  }

  private lookAway(x: number, y: number, seconds: number): void {
    if (Math.hypot(x - this.aim.x, y - this.aim.y) > 0.24 && this.random() < 0.6) this.triggerBlink();
    this.onVisitor = false;
    this.aim = { x, y };
    this.nextLook = this.time + seconds;
  }

  private chooseLook(): void {
    const either = this.random() < 0.5 ? -1 : 1;
    const again = this.random();
    switch (this.mood) {
      case "thinking":
        // Up and aside, wander there, now and then check on the visitor.
        if (this.moodAge > 1.4 && !this.onVisitor && again < 0.22) return this.lookAtVisitor(this.between(0.5, 0.9));
        if (again > 0.80) this.side = -this.side;
        return this.lookAway(this.side * this.between(0.30, 0.58), this.between(0.26, 0.50), this.between(0.7, 1.7));
      case "speaking":
        if (this.onVisitor && again < 0.42) return this.lookAway(either * this.between(0.16, 0.42), this.between(-0.14, 0.16), this.between(0.4, 1.0));
        return this.lookAtVisitor(this.between(1.3, 3.4));
      case "hearing":
      case "listening":
        if (this.onVisitor && again < 0.16) return this.lookAway(either * this.between(0.12, 0.3), this.between(-0.16, 0.05), this.between(0.35, 0.8));
        return this.lookAtVisitor(this.between(1.1, 3.2));
      case "troubled":
        if (this.onVisitor && again < 0.5) return this.lookAway(either * this.between(0.05, 0.2), this.between(-0.28, -0.16), this.between(0.8, 1.6));
        return this.lookAtVisitor(this.between(1.8, 3.4));
      case "resting":
        if (this.onVisitor && again < 0.62) return this.lookAway(either * this.between(0.2, 0.62), this.between(-0.16, 0.2), this.between(1.0, 2.6));
        return this.lookAtVisitor(this.between(1.6, 4));
    }
  }

  private aimEyes(dt: number): void {
    if (this.time > this.nextLook) this.chooseLook();
    // Eyes jump, they do not glide: most of the way in about 50 ms.
    this.look.x = ease(this.look.x, this.aim.x, 0.022, dt);
    this.look.y = ease(this.look.y, this.aim.y, 0.022, dt);
  }

  // ── putting it together ────────────────────────────────────────────────────

  private compose(asked: Part | undefined): Pose {
    const target: Pose = { ...REST, sniff: 0 };
    const add = (part: Part) => {
      for (const key in part) target[key as keyof Pose] += part[key as keyof Pose]!;
    };
    Object.assign(target, STANCE[this.mood]);
    add(this.stand);

    if (this.mood === "speaking") {
      add(this.carriage);
      add({ glow: 0.75 * this.loud, squint: 0.10 * this.loud, twist: this.carriage.yaw * 0.30 });
    } else if (this.mood === "thinking") {
      add({ roll: 0.10 * this.side, twist: 0.05 * this.side, glow: 0.28 * Math.sin(this.moodAge * 2.4) });
      // The weighing face swaps sides now and then: one brow up, then the other.
      if (this.side < 0) {
        [target.browInL, target.browInR] = [target.browInR, target.browInL];
        [target.browOutL, target.browOutR] = [target.browOutR, target.browOutL];
        [target.smileL, target.smileR] = [target.smileR, target.smileL];
        [target.earSwivelL, target.earSwivelR] = [target.earSwivelR, target.earSwivelL];
      }
    } else if (this.mood === "hearing") {
      add(this.carriage);
      add({ glow: 0.4 * this.heardSlow });
    }
    for (const g of this.gestures) add(g.at(clamp(g.age / g.length, 0, 1)));
    if (asked) add(asked);
    return target;
  }

  /** The head goes after the eyes, later and not all the way; the eyes hold their aim meanwhile. */
  private turnHead(target: Pose, dt: number): void {
    const { pose } = this;
    const follow = this.onVisitor ? 0.55 : 0.46;
    // Slow drift no muscle can avoid; three unrelated rates, so it never repeats.
    const t = this.time;
    const drift = 0.010 * Math.sin(t * 0.71) + 0.007 * Math.sin(t * 1.27 + 1.3);
    const nodDrift = 0.008 * Math.sin(t * 0.53 + 0.7) + 0.005 * Math.sin(t * 1.61);
    const wasYaw = this.yaw.value;
    const wasPitch = this.pitch.value;
    pose.yaw = this.yaw.to(target.yaw + this.aim.x * follow + drift, dt);
    pose.pitch = this.pitch.to(target.pitch - this.aim.y * follow * 0.8 + nodDrift, dt);
    pose.gazeX = clamp(this.look.x - pose.yaw - pose.twist * 0.5, -EYE_REACH, EYE_REACH);
    pose.gazeY = clamp(this.look.y + pose.pitch, -0.34, 0.40);

    const vx = clamp((pose.yaw - wasYaw) / Math.max(dt, 0.001), -4, 4);
    const vy = clamp((pose.pitch - wasPitch) / Math.max(dt, 0.001), -4, 4);
    pose.dragX = clamp(this.dragX.to(-vx * 0.10, dt), -0.22, 0.22);
    pose.dragY = clamp(this.dragY.to(vy * 0.08 - 0.01, dt), -0.2, 0.2);
  }

  private triggerBlink(): void {
    this.nextBlink = Math.min(this.nextBlink, this.time + 0.02);
  }

  private blink(target: Pose, dt: number): void {
    this.blinkAge += dt;
    if (this.time > this.nextBlink && this.blinkAge > 0.3) {
      this.blinkAge = 0;
      this.blinkDepth = this.random() < 0.14 ? 0.62 : 1;
      const again = !this.blinkAgain && this.random() < 0.13;
      this.blinkAgain = again;
      const rare = this.mood === "hearing" ? 1.35 : this.mood === "troubled" ? 1.2 : 1;
      this.nextBlink = this.time + (again ? 0.34 : this.between(1.7, 5.2) * rare);
    }
    // Down in 70 ms, up in twice that; a troubled blink is slower.
    const pace = this.mood === "troubled" ? 1.6 : 1;
    const shut = (age: number) => {
      const a = age / pace;
      return a < 0 ? 0 : a < 0.07 ? smooth(0, 0.07, a) : a < 0.1 ? 1 : 1 - smooth(0.1, 0.27, a);
    };
    const { pose } = this;
    // Lids ride on the eyeball: looking down lowers them, looking up lifts them.
    const ride = pose.gazeY * 0.55;
    this.lidL = ease(this.lidL, target.lidL, 0.07, dt);
    this.lidR = ease(this.lidR, target.lidR, 0.075, dt);
    pose.lidL = clamp((this.lidL + ride) * (1 - this.blinkDepth * shut(this.blinkAge)), 0, 1.08);
    pose.lidR = clamp((this.lidR + ride) * (1 - this.blinkDepth * shut(this.blinkAge - 0.012)), 0, 1.08);
  }

  private lidL = 0.8;
  private lidR = 0.8;

  // ── breath ─────────────────────────────────────────────────────────────────

  private quickBreath(): void {
    this.breathAge = 0;
    this.breathLength = 1.1;
  }

  private breathe({ voice }: Senses, dt: number): void {
    this.breathAge += dt;
    let goal: number;
    if (this.mood === "speaking" && voice !== null) {
      // Speech is breathed out: full at the start of a phrase, spent by its end.
      goal = this.breathAge < 0.35 ? 1 : Math.max(0.15, 0.95 - this.breathAge * 0.22);
    } else {
      if (this.breathAge > this.breathLength) {
        this.breathAge = 0;
        this.breathLength = this.between(3.4, 5) * (this.mood === "troubled" ? 1.25 : 1);
      }
      const t = this.breathAge / this.breathLength;
      goal = t < 0.4 ? smooth(0, 0.4, t) : 1 - smooth(0.42, 0.95, t);
    }
    this.lungs = ease(this.lungs, goal, 0.16, dt);
    this.pose.breath = this.lungs;
    this.pose.shoulderL += 0.014 * this.lungs;
    this.pose.shoulderR += 0.014 * this.lungs;
  }
}
