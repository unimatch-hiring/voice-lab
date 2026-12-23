import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Outbox, clearOutbox, type Line, type Monitoring } from "./outbox";

const URL_ = "http://safety.test";
const line = (over: Partial<Line> = {}): Line => ({
  id: crypto.randomUUID(), conversationId: "c", seq: 0, speaker: "child", kind: "speech", text: "hi", rev: 0, at: Date.now(), ...over,
});
let answer: () => Response | Promise<Response>;
let posted: (Line & { keepalive?: boolean })[];
let states: Monitoring[];
let outbox: Outbox;
const waiting = () => Object.keys(localStorage).filter((k) => k.startsWith("safety-line:")).length;

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  posted = [];
  states = [];
  answer = () => new Response(null, { status: 202 });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    if (String(url).endsWith("/lines")) posted.push({ ...JSON.parse(init!.body as string), keepalive: init!.keepalive });
    return answer();
  });
  outbox = new Outbox(URL_, (s) => states.push(s));
});
afterEach(() => {
  outbox.stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const settle = () => vi.advanceTimersByTimeAsync(0);
const down = () => {
  throw new TypeError("Failed to fetch");
};

it("is on disk before it is sent, outlives the tab, and is forgotten once accepted", async () => {
  outbox.add(line());
  expect(waiting()).toBe(1);
  expect(posted[0].keepalive).toBe(true);
  await settle();
  expect(waiting()).toBe(0);
});

it("keeps lines while the server is down, says so, and sends them in order when it is back", async () => {
  answer = down;
  outbox.start();
  await settle();
  outbox.add(line({ text: "one", at: Date.now() - 2 }));
  outbox.add(line({ text: "two", at: Date.now() - 1 }));
  await settle();
  expect(states).toEqual(["offline"]);
  expect(waiting()).toBe(2);
  posted = [];
  answer = () => new Response(null, { status: 202 });
  await vi.advanceTimersByTimeAsync(5000);
  expect(posted.map((l) => l.text)).toEqual(["one", "two"]);
  expect(waiting()).toBe(0);
  expect(states).toEqual(["offline", "on"]);
});

it("another tab, or the page after a reload, sends what was left", async () => {
  answer = down;
  outbox.add(line({ text: "left behind" }));
  await settle();
  outbox.stop();
  answer = () => new Response(null, { status: 202 });
  const next = new Outbox(URL_);
  next.start();
  await settle();
  next.stop();
  expect(posted.at(-1)!.text).toBe("left behind");
  expect(waiting()).toBe(0);
});

it("does not forget a newer revision when an older one is accepted", async () => {
  let accept = (_: Response) => {};
  answer = () => new Promise((r) => (accept = r));
  const reply = line({ speaker: "agent" });
  outbox.add(reply);
  const acceptOld = accept;
  answer = down;
  outbox.add({ ...reply, rev: 1, text: "corrected" });
  acceptOld(new Response(null, { status: 202 }));
  await settle();
  expect(waiting()).toBe(1);
});

it.each([[410, 0], [400, 0], [413, 0], [415, 0], [500, 1], [403, 1], [504, 1]])("after a %i, %i lines are kept", async (status, left) => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  answer = () => new Response(null, { status });
  outbox.add(line());
  await settle();
  expect(waiting()).toBe(left);
});

it("a server that never answers counts as down, and the line is kept", async () => {
  const limits: number[] = [];
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    limits.push(ms);
    return AbortSignal.abort();
  });
  vi.mocked(fetch).mockImplementation(async (_url, init) => {
    init!.signal!.throwIfAborted();
    return new Response(null, { status: 202 });
  });
  outbox.start();
  outbox.add(line());
  await settle();
  expect(limits.length).toBeGreaterThan(0);
  expect(waiting()).toBe(1);
  expect(states).toEqual(["offline"]);
});

it("with storage full or blocked, still sends from memory until accepted", async () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  answer = down;
  outbox.start();
  outbox.add(line({ text: "held" }));
  await settle();
  posted = [];
  answer = () => new Response(null, { status: 202 });
  await vi.advanceTimersByTimeAsync(5000);
  expect(posted.map((l) => l.text)).toEqual(["held"]);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(posted).toHaveLength(1);
});

it("a spoiled entry does not hold up the rest", async () => {
  localStorage.setItem("safety-line:spoiled", "{");
  localStorage.setItem("something-else", "kept");
  answer = down;
  outbox.add(line({ text: "good" }));
  await settle();
  answer = () => new Response(null, { status: 202 });
  outbox.start();
  await settle();
  expect(posted.at(-1)!.text).toBe("good");
  expect(Object.keys(localStorage)).toEqual(["something-else"]);
});

it("holds 500 lines at most and lets the oldest go", async () => {
  answer = down;
  const now = Date.now();
  for (let i = 0; i <= 500; i++) outbox.add(line({ text: `${i}`, at: now + i }));
  await settle();
  expect(waiting()).toBe(500);
  const texts = Object.values({ ...localStorage }).map((raw) => (JSON.parse(raw as string) as Line).text);
  expect(texts).not.toContain("0");
  expect(texts).toContain("500");
});

it("keeps a line for exactly a day", async () => {
  answer = down;
  outbox.add(line({ at: Date.now() - 24 * 3600_000 }));
  outbox.add(line({ at: Date.now() - 24 * 3600_000 - 1 }));
  await settle();
  outbox.start();
  await settle();
  expect(waiting()).toBe(1);
});

it("drops lines a day old, and at a deletion everything from before it", async () => {
  answer = down;
  outbox.add(line({ at: Date.now() - 25 * 3600_000 }));
  outbox.add(line());
  outbox.add(line({ at: Date.now() + 10 }));
  await settle();
  outbox.start();
  await settle();
  expect(waiting()).toBe(2);
  clearOutbox(Date.now());
  expect(waiting()).toBe(1);
});
