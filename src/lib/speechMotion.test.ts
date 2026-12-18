import { expect, test } from "vitest";
import { SpeechMotion } from "./speechMotion";

test("a sustained vowel produces one smooth, bounded gesture and settles in silence", () => {
  const motion = new SpeechMotion();
  let beats = 0;
  for (let i = 0; i < 200; i++) {
    const prev = motion.beat;
    motion.step(0.8, 16);
    if (!prev && motion.beat) beats++;
    expect(motion.energy).toBeLessThanOrEqual(1);
    expect(Math.abs(motion.tilt)).toBeLessThanOrEqual(1);
  }
  expect(beats).toBe(1);
  expect(motion.tilt).toBeGreaterThan(0.5);
  for (let i = 0; i < 100; i++) motion.step(0, 16);
  expect(motion.tilt).toBeCloseTo(0, 1);
  expect(motion.energy).toBeCloseTo(0);
  for (let i = 0; i < 30; i++) motion.step(0.4, 16);
  expect(motion.tilt).toBeLessThan(0);
});

test("syllables cannot retrigger a beat before the cooldown expires", () => {
  const motion = new SpeechMotion();
  const beats: number[] = [];
  for (let t = 0; t < 4000; t += 20) {
    const prev = motion.beat;
    motion.step(t % 240 < 100 ? 0.55 : 0, 20);
    if (!prev && motion.beat) beats.push(t);
  }
  expect(beats.length).toBeGreaterThan(1);
  beats.slice(1).forEach((t, i) => expect(t - beats[i]).toBeGreaterThanOrEqual(850));
});
