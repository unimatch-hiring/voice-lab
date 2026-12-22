import { expect, test } from "vitest";
import type { Mood } from "./mood";
import { Performer, type Senses } from "./performer";
import type { Pose } from "./pose";

const STEP = 1 / 60;

function seeded(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

const senses = (mood: Mood, over: Partial<Senses> = {}): Senses => ({
  mood, interruptions: 0, voice: null, shape: "MBP", heard: 0, ...over,
});

function run(performer: Performer, seconds: number, input: (t: number) => Senses): Pose[] {
  const poses: Pose[] = [];
  for (let t = 0; t < seconds; t += STEP) poses.push({ ...performer.update(STEP, input(t)) });
  return poses;
}

const mean = (poses: Pose[], key: keyof Pose) => poses.reduce((s, p) => s + p[key], 0) / poses.length;
const range = (poses: Pose[], key: keyof Pose) =>
  Math.max(...poses.map((p) => p[key])) - Math.min(...poses.map((p) => p[key]));

/** Four syllables a second, with a pause every two seconds. */
const speech = (t: number) => (t % 2 > 1.6 ? 0.02 : 0.1 + 0.4 * Math.max(0, Math.sin(t * 25)));

test("the mouth opens with the voice and shuts within a tenth of a second of silence", () => {
  const performer = new Performer(seeded(1));
  const loud = run(performer, 0.5, () => senses("speaking", { voice: 0.5, shape: "AI" }));
  expect(loud.at(-1)!.jaw).toBeGreaterThan(0.6);
  const silent = run(performer, 0.12, () => senses("speaking", { voice: null }));
  expect(silent.at(-1)!.jaw).toBeLessThan(0.05);
  expect(run(performer, 0.3, () => senses("speaking")).at(-1)!.jaw).toBe(0);
});

test("sound classes make different mouths", () => {
  const at = (shape: Senses["shape"]) =>
    run(new Performer(seeded(1)), 0.5, () => senses("speaking", { voice: 0.45, shape })).at(-1)!;
  expect(at("O").round).toBeGreaterThan(0.8);
  expect(at("AI").round).toBe(0);
  expect(at("AI").jaw).toBeGreaterThan(at("FV").jaw * 2);
  expect(at("MBP").press).toBeGreaterThan(0.8);
});

test("the mouth stays shut whatever is heard from the visitor", () => {
  const poses = run(new Performer(seeded(2)), 6, (t) => senses("hearing", { heard: speech(t) * 2 }));
  expect(Math.max(...poses.map((p) => p.jaw))).toBe(0);
});

test("most of the visitor's finished phrases get a nod", () => {
  const nodded = Array.from({ length: 20 }, (_, seed) => {
    const performer = new Performer(seeded(seed + 1));
    run(performer, 2.5, () => senses("hearing", { heard: 0.8 }));
    const poses = run(performer, 1.2, () => senses("hearing"));
    return Math.max(...poses.map((p) => p.pitch)) - poses[0].pitch > 0.05;
  });
  expect(nodded.filter(Boolean).length).toBeGreaterThan(10);
});

test("thinking looks up and away, listening looks at the visitor", () => {
  const upward = (mood: Mood) => {
    const performer = new Performer(seeded(4));
    run(performer, 1, () => senses("listening"));
    // Where the eyes point in the room is the head's turn plus their own.
    const poses = run(performer, 5, () => senses(mood));
    return { up: poses.reduce((s, p) => s + p.gazeY - p.pitch, 0) / poses.length, aside: poses.reduce((s, p) => s + Math.abs(p.gazeX + p.yaw), 0) / poses.length };
  };
  const thinking = upward("thinking");
  const listening = upward("listening");
  expect(thinking.up).toBeGreaterThan(0.15);
  expect(thinking.aside).toBeGreaterThan(listening.aside + 0.1);
  expect(Math.abs(listening.up)).toBeLessThan(0.08);
});

test("being interrupted flattens the ears, then they come back up", () => {
  const performer = new Performer(seeded(5));
  run(performer, 2, (t) => senses("speaking", { voice: speech(t), shape: "AI" }));
  const jolt = run(performer, 0.4, () => senses("hearing", { interruptions: 1, heard: 0.6 }));
  expect(Math.max(...jolt.map((p) => p.earFoldL))).toBeGreaterThan(0.5);
  const settled = run(performer, 1.5, () => senses("hearing", { interruptions: 1, heard: 0.6 }));
  expect(settled.at(-1)!.earFoldL).toBeLessThan(0.2);
});

test("an interruption that happened before the character appeared is not news", () => {
  const poses = run(new Performer(seeded(5)), 0.5, () => senses("listening", { interruptions: 7 }));
  expect(Math.max(...poses.map((p) => p.earFoldL))).toBeLessThan(0.5);
});

test("trouble dims the lights and lowers the ears", () => {
  const poses = run(new Performer(seeded(6)), 4, () => senses("troubled")).slice(-60);
  expect(mean(poses, "glow")).toBeLessThan(0.5);
  expect(mean(poses, "earFoldL")).toBeGreaterThan(0.25);
});

test("it blinks at a living rate and never bulges its eyes", () => {
  const poses = run(new Performer(seeded(7)), 60, () => senses("listening"));
  const blinks = poses.filter((p, i) => i > 0 && p.lidL < 0.3 && poses[i - 1].lidL >= 0.3).length;
  expect(blinks).toBeGreaterThan(8);
  expect(blinks).toBeLessThan(40);
  expect(Math.max(...poses.map((p) => p.lidL))).toBeLessThanOrEqual(1.08);
});

test("nothing jumps: no part covers its range in a couple of frames", () => {
  const performer = new Performer(seeded(8));
  const moods: Mood[] = ["resting", "listening", "hearing", "thinking", "speaking", "hearing", "troubled"];
  const poses = run(performer, 28, (t) => {
    const step = Math.floor(t / 4);
    return senses(moods[step], { voice: moods[step] === "speaking" ? speech(t) : null, shape: "AI", heard: speech(t), interruptions: step >= 5 ? 1 : 0 });
  });
  for (const key of ["yaw", "pitch", "roll", "sway", "twist", "push"] as const) {
    const fastest = Math.max(...poses.slice(1).map((p, i) => Math.abs(p[key] - poses[i][key])));
    expect(fastest, key).toBeLessThan(0.045);
  }
});

test("a waiting character is never still and never repeats itself", () => {
  const poses = run(new Performer(seeded(9)), 40, () => senses("listening"));
  for (let i = 0; i + 180 < poses.length; i += 180) {
    expect(range(poses.slice(i, i + 180), "yaw"), `at ${i / 60}s`).toBeGreaterThan(0.004);
  }
  const first = poses.slice(0, 600).map((p) => p.yaw);
  const second = poses.slice(1200, 1800).map((p) => p.yaw);
  const gap = first.reduce((s, v, i) => s + Math.abs(v - second[i]), 0) / first.length;
  expect(gap).toBeGreaterThan(0.005);
});

test("a long stall is survived without a lurch or a broken number", () => {
  const performer = new Performer(seeded(10));
  run(performer, 1, () => senses("speaking", { voice: 0.4, shape: "O" }));
  const pose = performer.update(0.05, senses("listening"));
  for (const value of Object.values(pose)) expect(Number.isFinite(value)).toBe(true);
});
