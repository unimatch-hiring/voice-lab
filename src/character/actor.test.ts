import { describe, expect, test } from "vitest";
import { Actor } from "./actor";
import type { Mood } from "./mood";
import type { Senses } from "./performer";
import { STAND, type BodyPose } from "./rig/bodyPose";
import { length, sub, type Vec3 } from "./rig/math";
import { FLOOR, type Limbs, type Skeleton } from "./rig/skeleton";
import { TRICK_NAMES, TRICKS, type TrickName } from "./tricks";
import { TOUCH_DOWN } from "./tricks/backflip";

const STEP = 1 / 60;

function seeded(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

const senses = (mood: Mood): Senses => ({ mood, interruptions: 0, voice: null, shape: "MBP", heard: mood === "hearing" ? 0.7 : 0 });

interface Frame {
  t: number;
  body: BodyPose;
  skeleton: Skeleton;
  trick: TrickName | null;
}

/** Runs an actor and keeps what it did; `act` may give orders as the time goes. */
function run(actor: Actor, seconds: number, mood: (t: number) => Mood = () => "listening", act: (t: number, actor: Actor) => void = () => {}): Frame[] {
  const frames: Frame[] = [];
  for (let i = 0; i < Math.round(seconds / STEP); i++) {
    const t = i * STEP;
    act(t, actor);
    const { body: skeleton } = actor.update(STEP, senses(mood(t)));
    frames.push({ t, body: { ...actor.body }, skeleton, trick: actor.trick });
  }
  return frames;
}

function perform(name: TrickName, seconds = TRICKS[name].seconds + 1, mood?: (t: number) => Mood, act?: (t: number, actor: Actor) => void) {
  const actor = new Actor(seeded(7));
  run(actor, 0.5);
  actor.play(name);
  return { frames: run(actor, seconds, mood, act) };
}

const JOINTS = ["shoulder", "elbow", "wrist", "knee", "ankle"] as const;
const limbs = (s: Skeleton): Limbs[] => [s.joints.left, s.joints.right];
const joints = (s: Skeleton): Vec3[] => limbs(s).flatMap((l) => JOINTS.map((j) => l[j]));

/** The hardest kick any joint gets between two frames, units a second. */
function jerkiest(frames: Frame[]): number {
  let worst = 0;
  for (let i = 2; i < frames.length; i++) {
    const [a, b, c] = [frames[i - 2], frames[i - 1], frames[i]].map((f) => joints(f.skeleton));
    c.forEach((p, k) => (worst = Math.max(worst, length(sub(sub(p, b[k]), sub(b[k], a[k]))) / STEP)));
  }
  return worst;
}

const isHome = (b: BodyPose) =>
  b.air < 0.01 && Math.abs(b.flip) < 0.02 && b.footLUp < 0.001 && b.footRUp < 0.001 && Math.abs(b.footLX - STAND.footLX) < 0.06 && Math.abs(b.footRX - STAND.footRX) < 0.06 && Math.abs(b.lift - STAND.lift) < 0.06;

describe.each(TRICK_NAMES)("%s", (name) => {
  test("starts and ends standing at home, as the registry asks", () => {
    for (const t of [0, TRICKS[name].seconds]) {
      const body = { ...STAND, ...TRICKS[name].body(t) };
      body.flip %= Math.PI * 2;
      for (const key of ["lift", "flip", "x", "bend", "footLX", "footRX", "footLUp", "footRUp", "air", "handLOut", "handRUp"] as const) {
        expect(Math.abs(body[key] - STAND[key]), `${key} at ${t}`).toBeLessThan(0.08);
      }
    }
  });

  test("a planted foot does not slide and nothing goes through the floor", () => {
    const { frames } = perform(name);
    for (let i = 1; i < frames.length; i++) {
      const [before, now] = [frames[i - 1], frames[i]];
      limbs(now.skeleton).forEach((l, k) => {
        const old = limbs(before.skeleton)[k];
        const up = k ? [before.body.footRUp, now.body.footRUp] : [before.body.footLUp, now.body.footLUp];
        if (up[0] === 0 && up[1] === 0 && before.body.air === 0 && now.body.air === 0) {
          expect(Math.hypot(l.ball[0] - old.ball[0], l.ball[2] - old.ball[2]), `slide at ${now.t.toFixed(2)}`).toBeLessThan(0.004);
        }
        for (const point of [l.ball, l.heel, l.wrist, l.knuckles]) expect(point[1], `floor at ${now.t.toFixed(2)}`).toBeGreaterThan(FLOOR - 0.03);
      });
    }
  });

  test("the paws stay out of the body", () => {
    const { frames } = perform(name);
    for (const { skeleton, t } of frames) {
      const { chest } = skeleton;
      limbs(skeleton).forEach(({ wrist }) => {
        const [x, y, z] = toChest(chest, wrist);
        if (y < -1.1 && y > -2.0) expect(Math.hypot(x / 0.72, (z + 0.08) / 0.55), `at ${t.toFixed(2)}`).toBeGreaterThan(0.99);
      });
    }
  });

  test("broken off at any moment, it ends on both feet without a jerk", () => {
    const whole = jerkiest(perform(name).frames);
    const { seconds } = TRICKS[name];
    // Fractions that do not fall on the beat, so that different phases of the steps are met.
    for (let at = 0.4; at < seconds; at += seconds / 17.3) {
      const { frames } = perform(name, at + 3.2, undefined, (t, actor) => {
        if (Math.abs(t - at) < STEP / 2) actor.stop();
      });
      expect(jerkiest(frames), `stopped at ${at.toFixed(2)}`).toBeLessThan(whole + 2);
      expect(isHome(frames.at(-1)!.body), `home after ${at.toFixed(2)}`).toBe(true);
    }
  });
});

/** A point as the chest sees it. */
function toChest({ turn, shift }: Skeleton["chest"], p: Vec3): Vec3 {
  const v = sub(p, shift);
  const [x, y, z, w] = [-turn[0], -turn[1], -turn[2], turn[3]];
  const t: Vec3 = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])];
  return [v[0] + w * t[0] + y * t[2] - z * t[1], v[1] + w * t[1] + z * t[0] - x * t[2], v[2] + w * t[2] + x * t[1] - y * t[0]];
}

test("a somersault stopped in the air is flown to the end, once round, and landed", () => {
  const { frames } = perform("backflip", 4, (t) => (t > 1.0 ? "hearing" : "listening"));
  const inAir = frames.filter((f) => f.body.air > 0.5);
  expect(inAir.length).toBeGreaterThan(30);
  expect(Math.min(...frames.map((f) => f.body.flip))).toBeLessThan(-Math.PI * 1.9);
  const left = frames.find((f) => f.trick === null)!;
  expect(left.t).toBeGreaterThan(TOUCH_DOWN);
  expect(left.t).toBeLessThan(TOUCH_DOWN + 0.4);
  expect(isHome(frames.at(-1)!.body)).toBe(true);
});

test("in the air he falls like anything else", () => {
  const { frames } = perform("backflip");
  const air = frames.filter((f) => f.body.air > 0.99).map((f) => f.body.lift);
  const falls = air.slice(2).map((v, i) => (v - 2 * air[i + 1] + air[i]) / STEP ** 2);
  for (const g of falls) expect(g).toBeCloseTo(-30, 0);
});

test("the visitor speaking up stops a dance", () => {
  const { frames } = perform("dance", 4, (t) => (t > 2 ? "hearing" : "listening"));
  const left = frames.find((f) => f.t > 0.5 && f.trick === null)!;
  expect(left.t).toBeGreaterThan(2.2);
  expect(left.t).toBeLessThan(2.4);
});

test("what they were already saying when it began does not", () => {
  const { frames } = perform("dance", 3, (t) => (t < 1 ? "hearing" : "thinking"));
  expect(frames.at(-1)!.trick).toBe("dance");
});

test("nor does a short noise, nor the reply", () => {
  const { frames } = perform("dance", 5, (t) => (t > 2 && t < 2.15 ? "hearing" : t > 3 ? "speaking" : "listening"));
  expect(frames.at(-1)!.trick).toBe("dance");
});

test("another trick called in the middle of one follows it", () => {
  const { frames } = perform("dance", 5, undefined, (t, actor) => {
    if (Math.abs(t - 1.5) < STEP / 2) actor.play("wave");
  });
  const order = frames.map((f) => f.trick).filter((v, i, all) => v !== all[i - 1]);
  expect(order).toEqual(["dance", null, "wave", null]);
  expect(jerkiest(frames)).toBeLessThan(jerkiest(perform("dance").frames) + 1.5);
});

test("he reports what becomes of every trick", () => {
  const log: string[] = [];
  const actor = new Actor(seeded(7), false, {
    began: (trick) => log.push(`began ${trick}`),
    ended: (trick, outcome) => log.push(`${outcome} ${trick}`),
    dropped: () => log.push("dropped"),
  });
  run(actor, 0.5);
  actor.play("bow");
  run(actor, TRICKS.bow.seconds + 1);
  actor.play("backflip");
  run(actor, 1);
  actor.play("wave");
  actor.stop();
  run(actor, 0.2);
  expect(log.at(-1), "in the air he cannot stop yet").toBe("dropped");
  run(actor, 3);
  expect(log).toEqual(["began bow", "finished bow", "began backflip", "dropped", "interrupted backflip"]);
});

test("with the window to himself he stays whole while he talks", () => {
  const actor = new Actor(seeded(4), true);
  const feet = (mood: Mood) => {
    let shot = actor.update(STEP, senses(mood)).shot;
    for (let i = 0; i < 5 / STEP; i++) shot = actor.update(STEP, senses(mood)).shot;
    return shot.y - shot.height / 2;
  };
  expect(feet("resting")).toBeLessThan(FLOOR - 0.1);
  expect(feet("speaking")).toBeLessThan(FLOOR - 0.1);
});

test("trouble in the conversation ends the show", () => {
  const { frames } = perform("dance", 3, (t) => (t > 1 ? "troubled" : "listening"));
  expect(frames.at(-1)!.trick).toBeNull();
});

test("standing and talking, both feet stay where they are", () => {
  const actor = new Actor(seeded(5));
  const moods: Mood[] = ["resting", "listening", "hearing", "thinking", "speaking", "troubled"];
  const frames = run(actor, 24, (t) => moods[Math.floor(t / 4)]);
  for (const { skeleton } of frames) {
    expect(length(sub(skeleton.joints.left.ball, frames[0].skeleton.joints.left.ball))).toBeLessThan(0.004);
    expect(length(sub(skeleton.joints.right.ball, frames[0].skeleton.joints.right.ball))).toBeLessThan(0.004);
  }
  expect(jerkiest(frames)).toBeLessThan(2.5);
});

test("the camera is close while they talk, stays for a pause, and steps back for a trick", () => {
  const actor = new Actor(seeded(4));
  const height = (seconds: number, mood: Mood) => {
    let shot = 0;
    for (let i = 0; i < seconds / STEP; i++) shot = actor.update(STEP, senses(mood)).shot.height;
    return shot;
  };
  const whole = height(1, "resting");
  const close = height(4, "speaking");
  expect(close).toBeLessThan(whole * 0.8);
  expect(height(3, "listening")).toBeCloseTo(close, 1);
  actor.play("backflip");
  expect(height(1.5, "listening")).toBeGreaterThan(whole);
  height(4, "listening");
  expect(height(8, "listening")).toBeCloseTo(whole, 1);
});
