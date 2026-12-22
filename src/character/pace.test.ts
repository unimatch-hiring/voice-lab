import { expect, test } from "vitest";
import { Pace, QUALITIES } from "./pace";

const feed = (pace: Pace, ms: number, frames: number) =>
  Array.from({ length: frames }, () => pace.frame(ms)).filter((v) => v !== "keep");

test("a smooth page keeps full quality", () => {
  const pace = new Pace(0);
  expect(feed(pace, 16.7, 600)).toEqual([]);
  expect(pace.level).toBe(0);
  expect(Math.round(pace.fps)).toBe(60);
});

test("a slow one gives up quality step by step and settles", () => {
  const pace = new Pace(0);
  expect(feed(pace, 33, 600)).toEqual(["lower", "lower"]);
  expect(pace.level).toBe(QUALITIES.length - 1);
});

test("a hopeless one stops, but only after the simplest drawing failed too", () => {
  const pace = new Pace(0);
  expect(feed(pace, 60, 60)).toEqual(["lower", "lower", "stop"]);
});

test("software rendering is found out in seconds, not after a full minute of frames", () => {
  const pace = new Pace(0);
  expect(feed(pace, 500, 12)).toEqual(["lower", "lower", "stop"]);
});

test("waking up from the background is not slowness", () => {
  const pace = new Pace(0);
  for (let i = 0; i < 20; i++) {
    feed(pace, 16.7, 50);
    expect(pace.frame(5000)).toBe("keep");
  }
  expect(pace.level).toBe(0);
});
