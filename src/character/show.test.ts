import { expect, test, vi } from "vitest";
import { Show, type Artist, type Request } from "./show";
import { TRICK_NAMES } from "./tricks";

const artist = () => ({ play: vi.fn<Artist["play"]>(), stop: vi.fn<Artist["stop"]>() });

test("with nobody on the stage there is nobody to ask", () => {
  const show = new Show();
  expect(show.play("dance")).toBe(false);
  expect(show.read()).toEqual({ ready: false, next: null, playing: null, last: null });
});

test("a trick is awaited, on, and over", () => {
  const show = new Show();
  const him = artist();
  show.enter(him);
  expect(show.play("bow")).toBe(true);
  expect(him.play).toHaveBeenCalledExactlyOnceWith("bow");
  expect(show.read()).toMatchObject({ next: "bow", playing: null });
  show.began("bow");
  expect(show.read()).toMatchObject({ next: null, playing: "bow" });
  show.ended("bow", "finished");
  expect(show.read()).toMatchObject({ playing: null, last: { trick: "bow", outcome: "finished" } });
});

test("another one called over it is awaited until the first gives way", () => {
  const show = new Show();
  show.enter(artist());
  show.play("dance");
  show.began("dance");
  show.play("wave");
  expect(show.read()).toMatchObject({ next: "wave", playing: "dance" });
  show.ended("dance", "interrupted");
  show.began("wave");
  expect(show.read()).toMatchObject({ next: null, playing: "wave", last: { trick: "dance", outcome: "interrupted" } });
});

test("one that will not begin is not awaited any more", () => {
  const show = new Show();
  show.enter(artist());
  show.play("dance");
  show.dropped();
  expect(show.read()).toMatchObject({ next: null, playing: null, last: null });
});

test("left to choose, he does not do the same one twice in a row", () => {
  let seed = 3;
  const show = new Show(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
  const him = artist();
  show.enter(him);
  const requests: Request[] = ["dance", ...Array<Request>(40).fill("any")];
  for (const request of requests) show.play(request);
  const chosen = him.play.mock.calls.map(([trick]) => trick);
  chosen.slice(1).forEach((trick, i) => expect(trick).not.toBe(chosen[i]));
  expect(new Set(chosen).size).toBe(TRICK_NAMES.length);
});

test("an artist who leaves takes the trick along, and his late word counts for nothing", () => {
  const show = new Show();
  const exit = show.enter(artist());
  show.play("dance");
  show.began("dance");
  exit();
  expect(show.read()).toEqual({ ready: false, next: null, playing: null, last: { trick: "dance", outcome: "interrupted" } });
  const portrait = artist();
  show.enter(portrait);
  exit();
  show.ended("dance", "finished");
  expect(show.read()).toMatchObject({ ready: true, last: { outcome: "interrupted" } });
});

test("watchers hear of every change until they stop watching", () => {
  const show = new Show();
  const seen = vi.fn();
  const unwatch = show.watch(seen);
  show.enter(artist());
  expect(seen).toHaveBeenCalledTimes(1);
  unwatch();
  show.play("bow");
  expect(seen).toHaveBeenCalledTimes(1);
});
