import type { Shot } from "./camera";
import type { Mood } from "./mood";
import { Performer, type Senses } from "./performer";
import type { Pose } from "./pose";
import { Feet } from "./rig/feet";
import { BODY_KEYS, STAND, type BodyPart, type BodyPose } from "./rig/bodyPose";
import { clamp, scale, sub, type Vec3 } from "./rig/math";
import { apply, poseSkeleton, type Skeleton } from "./rig/skeleton";
import { Spring } from "./rig/spring";
import { Tail } from "./rig/tail";
import { Stance } from "./stance";
import type { Reports } from "./show";
import { TRICKS, type TrickName } from "./tricks";
import type { Trick } from "./tricks/trick";

/** Standing about, whole; closer while he talks, so that lips can be read; `shot` of a trick wins. */
const FULL: Shot = { x: 0, y: -1.10, height: 5.6, width: 3.3, orbit: 0 };
const TALK: Shot = { x: 0, y: -0.53, height: 3.95, width: 2.75, orbit: 0 };

/**
 * On a stage of his own he is never cut off: boots and tail stay in sight, and talk only
 * brings the camera a step closer.
 */
const STAGE_FULL: Shot = { x: 0, y: -1.20, height: 5.4, width: 3.3, orbit: 0 };
const STAGE_TALK: Shot = { x: 0, y: -1.21, height: 5.1, width: 3.1, orbit: 0 };

/** A pause between two phrases is still the conversation: the camera does not leave for it. */
const STAY_S = 6;

/** How fast what is left of the last move dies out in the next one, 1/s. */
const FORGET = 11;
/** A word this long is somebody talking, not a cough or a chair. */
const SPOKEN_OVER_S = 0.25;
const FEET_KEYS = new Set(BODY_KEYS.filter((k) => k.startsWith("foot")));
const CARRIED_KEYS = BODY_KEYS.filter((k) => !FEET_KEYS.has(k));

interface Playing {
  name: TrickName;
  trick: Trick;
  t: number;
  /** Asked to stop; does so as soon as he can stand. */
  leaving: boolean;
}

/**
 * The whole character: decides whether he stands and talks or performs, and joins the two.
 *
 * A change of plan never moves him at once. Whatever the body was doing, place and speed
 * alike, is kept as a remainder over the new plan and dies out; the feet are the exception,
 * they step.
 */
export class Actor {
  private readonly performer: Performer;
  private readonly stance: Stance;
  private readonly feet = new Feet();
  private readonly tail: Tail;
  private playing: Playing | null = null;
  private next: TrickName | null = null;

  private readonly shown: BodyPose = { ...STAND };
  private readonly speed = zeros();
  private readonly rest = zeros();
  private readonly restSpeed = zeros();

  private skeleton: Skeleton = poseSkeleton(STAND);
  private head: Vec3 = apply(this.skeleton.chest, HEAD);
  private readonly lag = [new Spring(0, 14, 0.38), new Spring(0, 14, 0.38), new Spring(0, 14, 0.38)];
  private readonly camera: (readonly [keyof Shot, Spring])[];
  private talkedAgo = Infinity;
  private heardFor = 0;
  private wasHearing = false;

  constructor(
    private readonly random: () => number = Math.random,
    private readonly alwaysWhole = false,
    private readonly reports?: Reports,
  ) {
    const start = alwaysWhole ? STAGE_FULL : FULL;
    this.camera = (Object.keys(start) as (keyof Shot)[]).map((key) => [key, new Spring(start[key], 3.6, 1)]);
    this.performer = new Performer(random);
    this.stance = new Stance(random);
    this.tail = new Tail(this.skeleton.hips);
  }

  get trick(): TrickName | null {
    return this.playing?.name ?? null;
  }

  /** The body as last shown; for tests and the bench. */
  get body(): Readonly<BodyPose> {
    return this.shown;
  }

  /** Performs a trick as soon as he stands ready for it; one that is on gives way. */
  play(trick: TrickName): void {
    this.next = trick;
    if (this.playing) this.playing.leaving = true;
  }

  /** Breaks off what he is doing; in the air that means after landing. */
  stop(): void {
    if (this.next) this.reports?.dropped();
    this.next = null;
    if (this.playing) this.playing.leaving = true;
  }

  update(dt: number, senses: Senses) {
    this.mind(senses, dt);
    const part = this.perform(dt);
    const trick = this.playing;
    const pose = this.performer.update(dt, senses, trick ? { face: trick.trick.face?.(trick.t), jolt: trick.trick.jolt?.(trick.t) } : null);
    this.settle(part ?? this.standing(dt, senses.mood, pose), dt);

    this.skeleton = poseSkeleton(this.shown);
    this.tail.update(dt, this.skeleton.hips, this.shown.tailUp, this.shown.tailSide);
    this.fling(pose, dt);
    return { pose, body: this.skeleton, tail: this.tail, shot: this.frame(senses.mood, dt) };
  }

  /** The visitor speaking up ends a trick; if they were speaking when it began, they may finish. */
  private mind({ mood }: Senses, dt: number): void {
    if (mood === "troubled") this.stop();
    const hearing = mood === "hearing";
    this.heardFor = hearing ? this.heardFor + dt : 0;
    if (!hearing) this.wasHearing = false;
    if (!this.playing) {
      this.wasHearing = hearing;
    } else if (hearing && !this.wasHearing && this.heardFor > SPOKEN_OVER_S) {
      this.stop();
    }
  }

  /** Moves the trick on; null when there is none and he just stands. */
  private perform(dt: number): BodyPart | null {
    const now = this.playing;
    if (now) {
      now.t += dt;
      const [from, to] = now.trick.committed ?? [Infinity, Infinity];
      const steady = now.t < from || now.t >= to;
      const finished = now.t >= now.trick.seconds;
      if (finished || (now.leaving && steady)) {
        this.leave();
        this.reports?.ended(now.name, finished ? "finished" : "interrupted");
      }
    }
    if (!this.playing && this.next && this.feet.atHome) this.begin(this.next);
    return this.playing ? this.playing.trick.body(this.playing.t) : null;
  }

  private begin(name: TrickName): void {
    this.next = null;
    this.playing = { name, trick: TRICKS[name], t: 0, leaving: false };
    this.turnTo({ ...STAND, ...this.playing.trick.body(0) });
    this.reports?.began(name);
  }

  private leave(): void {
    this.playing = null;
    // Once round is where he started.
    this.shown.flip -= Math.PI * 2 * Math.round(this.shown.flip / (Math.PI * 2));
    this.shown.turn -= Math.PI * 2 * Math.round(this.shown.turn / (Math.PI * 2));
    this.feet.take(this.shown);
    this.stance.reset();
    this.turnTo(this.stance.pose);
  }

  /** A new plan: what the body has over it, place and speed, becomes the remainder. */
  private turnTo(plan: BodyPose): void {
    for (const key of CARRIED_KEYS) {
      this.rest[key] = this.shown[key] - plan[key];
      this.restSpeed[key] = this.speed[key];
    }
  }

  private standing(dt: number, mood: Mood, pose: Pose): BodyPart {
    const plan = this.stance.update(dt, mood, pose, this.performer);
    this.feet.update(dt, this.playing === null);
    return { ...plan, ...this.feet.pose };
  }

  private settle(part: BodyPart, dt: number): void {
    const fade = Math.exp(-FORGET * dt);
    for (const key of BODY_KEYS) {
      const plan = part[key] ?? STAND[key];
      const before = this.shown[key];
      if (FEET_KEYS.has(key)) {
        this.shown[key] = plan;
        continue;
      }
      // A critically damped return to nothing, in closed form: no frame rate can shake it.
      const [x, v] = [this.rest[key], this.restSpeed[key]];
      const pull = v + FORGET * x;
      this.rest[key] = (x + pull * dt) * fade;
      this.restSpeed[key] = (v - FORGET * pull * dt) * fade;
      this.shown[key] = plan + this.rest[key];
      if (dt > 0) this.speed[key] = (this.shown[key] - before) / dt;
    }
  }

  /** Fur and ears are the last to learn that the head has moved. */
  private fling(pose: Pose, dt: number): void {
    const now = apply(this.skeleton.chest, HEAD);
    // Looking down, the chin goes over the collar and not through it.
    const low = Math.max(0, pose.pitch - 0.10);
    pose.crane = 0.62 * low;
    pose.push += 0.45 * low;
    const velocity = scale(sub(now, this.head), 1 / Math.max(dt, 0.004));
    this.head = now;
    const [x, y, z] = velocity.map((v, i) => clamp(this.lag[i].to(clamp(-v * 0.020, -0.13, 0.13), dt), -0.17, 0.17));
    pose.dragX = clamp(pose.dragX + x, -0.24, 0.24);
    pose.dragY = clamp(pose.dragY + y, -0.24, 0.24);
    pose.dragZ = z;
    pose.earFoldL = clamp(pose.earFoldL - y * 3.2, -0.3, 1.0);
    pose.earFoldR = clamp(pose.earFoldR - y * 2.8, -0.3, 1.0);
  }

  private frame(mood: Mood, dt: number): Shot {
    const voices = mood === "speaking" || mood === "thinking" || mood === "hearing";
    this.talkedAgo = voices ? 0 : this.talkedAgo + dt;
    const talking = voices || (mood === "listening" && this.talkedAgo < STAY_S);
    const { playing, next } = this;
    const wanted = playing ? playing.trick.shot?.(playing.t) : next ? TRICKS[next].shot?.(0) : null;
    const [full, talk] = this.alwaysWhole ? [STAGE_FULL, STAGE_TALK] : [FULL, TALK];
    const goal = playing || next ? { ...full, ...wanted } : talking ? talk : full;
    return Object.fromEntries(this.camera.map(([key, spring]) => [key, spring.to(goal[key], dt)])) as unknown as Shot;
  }
}

/** Where the skull is over the chest at rest. */
const HEAD: Vec3 = [0, 0.4, 0];
const zeros = () => Object.fromEntries(BODY_KEYS.map((k) => [k, 0])) as unknown as BodyPose;
