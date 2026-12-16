import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { EventBus } from "../events";
import { DialogRecorder } from "./dialogRecorder";

const BASE = "/safety-api";
type Reply = Response | Error | undefined;

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

function harness(override: (path: string, attempt: number) => Reply = () => undefined) {
  const bus = new EventBus();
  const requests: { path: string; body: unknown }[] = [];
  let dialogs = 0;
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input).slice(BASE.length);
    requests.push({ path, body: JSON.parse(String(init?.body)) });
    const reply = override(path, requests.filter((request) => request.path === path).length);
    if (reply instanceof Error) throw reply;
    if (reply) return reply;
    if (path === "/dialogs") return json(201, { id: `dialog-${++dialogs}`, startedAt: 0 });
    if (path.endsWith("/lines")) return json(201, { index: 0 });
    return json(200, {});
  });
  const beacons: { url: string; data: Blob }[] = [];
  let pageHide = () => {};
  const recorder = new DialogRecorder(bus, BASE, {
    fetch: fetch as typeof globalThis.fetch,
    sendBeacon: (url, data) => {
      beacons.push({ url, data });
      return true;
    },
    addPageHideListener: (listener) => {
      pageHide = listener;
    },
    retryDelayMs: 0,
  });
  return {
    recorder,
    requests,
    beacons,
    pageHide: () => pageHide(),
    paths: () => requests.map((request) => request.path),
    child: (text: string) => bus.emit({ type: "stt-result", result: { text, words: [] } }),
    agent: (text: string) => bus.emit({ type: "agent-final", text, at: 0 }),
  };
}

const readText = (blob: Blob) =>
  new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(blob);
  });

const settle = async () => {
  for (let turn = 0; turn < 20; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

test("nothing is sent until someone speaks; the first line creates the dialog", async () => {
  const h = harness();
  h.recorder.start("deepgram");
  await settle();
  expect(h.requests).toEqual([]);

  h.child("Hi there");
  await settle();

  expect(h.requests).toEqual([
    { path: "/dialogs", body: { engine: "deepgram" } },
    { path: "/dialogs/dialog-1/lines", body: { speaker: "child", text: "Hi there" } },
  ]);
});

test("lines keep the order they were said in, blank ones are skipped", async () => {
  const h = harness();
  h.recorder.start("elevenlabs");

  h.child("one");
  h.agent("  two  ");
  h.child("   ");
  h.agent("");
  h.child("three");
  await settle();

  expect(h.requests.slice(1).map((request) => request.body)).toEqual([
    { speaker: "child", text: "one" },
    { speaker: "agent", text: "two" },
    { speaker: "child", text: "three" },
  ]);
});

test("nothing is recorded outside a conversation", async () => {
  const h = harness();
  h.child("before");
  h.recorder.start("elevenlabs");
  h.recorder.stop("user");
  h.agent("after");
  await settle();

  expect(h.requests).toEqual([]);
});

test("the end goes after the pending lines, once", async () => {
  const h = harness();
  h.recorder.start("elevenlabs");
  h.child("hello");
  h.agent("hi");

  h.recorder.stop("agent");
  h.recorder.stop("user");
  await settle();

  expect(h.paths()).toEqual(["/dialogs", "/dialogs/dialog-1/lines", "/dialogs/dialog-1/lines", "/dialogs/dialog-1/end"]);
  expect(h.requests.at(-1)?.body).toEqual({ endedBy: "agent" });
});

test("a deleted dialog stops recording for the rest of the conversation", async () => {
  const h = harness((path) => (path.endsWith("/lines") ? json(404, { error: "dialog not found" }) : undefined));
  h.recorder.start("elevenlabs");

  h.child("first");
  h.agent("second");
  h.recorder.stop("user");
  await settle();

  expect(h.paths()).toEqual(["/dialogs", "/dialogs/dialog-1/lines"]);
  expect(warn).toHaveBeenCalledTimes(1);
});

test("an ended dialog is replaced by a new one and the line is sent again there", async () => {
  const h = harness((path) => (path === "/dialogs/dialog-1/lines" ? json(409, { error: "dialog ended" }) : undefined));
  h.recorder.start("elevenlabs");

  h.child("still talking");
  h.agent("me too");
  await settle();

  expect(h.requests.slice(1)).toEqual([
    { path: "/dialogs/dialog-1/lines", body: { speaker: "child", text: "still talking" } },
    { path: "/dialogs", body: { engine: "elevenlabs" } },
    { path: "/dialogs/dialog-2/lines", body: { speaker: "child", text: "still talking" } },
    { path: "/dialogs/dialog-2/lines", body: { speaker: "agent", text: "me too" } },
  ]);
});

test("a network error or server error is retried three times, then recording stops", async () => {
  const h = harness((path) => (path.endsWith("/lines") ? json(503, {}) : undefined));
  h.recorder.start("elevenlabs");

  h.child("lost");
  h.agent("also lost");
  await settle();

  expect(h.paths()).toEqual(["/dialogs", ...Array(4).fill("/dialogs/dialog-1/lines")]);
  expect(warn).toHaveBeenCalledTimes(1);
});

test("a failure that clears within the retries loses nothing", async () => {
  const h = harness((path, attempt) => (path.endsWith("/lines") && attempt < 3 ? new TypeError("fetch failed") : undefined));
  h.recorder.start("elevenlabs");

  h.child("kept");
  h.agent("also kept");
  await settle();

  expect(h.requests.filter((request) => request.path.endsWith("/lines")).map((request) => request.body)).toEqual([
    { speaker: "child", text: "kept" },
    { speaker: "child", text: "kept" },
    { speaker: "child", text: "kept" },
    { speaker: "agent", text: "also kept" },
  ]);
});

test("a dialog that cannot be created at first, while the server restarts, is created on a retry and nothing is lost", async () => {
  const h = harness((path, attempt) => (path === "/dialogs" && attempt === 1 ? new TypeError("fetch failed") : path === "/dialogs" && attempt === 2 ? json(500, {}) : undefined));
  h.recorder.start("elevenlabs");

  h.child("hello");
  h.agent("hi");
  await settle();

  expect(h.paths()).toEqual(["/dialogs", "/dialogs", "/dialogs", "/dialogs/dialog-1/lines", "/dialogs/dialog-1/lines"]);
  expect(warn).not.toHaveBeenCalled();
});

test("a dialog the server refuses is not asked for again", async () => {
  const h = harness((path) => (path === "/dialogs" ? json(400, { error: "engine must be elevenlabs or deepgram" }) : undefined));
  h.recorder.start("elevenlabs");

  h.child("hello");
  await settle();

  expect(h.paths()).toEqual(["/dialogs"]);
  expect(warn).toHaveBeenCalledTimes(1);
});

test("a dialog that cannot be created leaves the conversation unrecorded", async () => {
  const h = harness((path) => (path === "/dialogs" ? json(500, {}) : undefined));
  h.recorder.start("elevenlabs");

  h.child("hello");
  h.agent("hi");
  await settle();

  expect(h.paths().every((path) => path === "/dialogs")).toBe(true);
});

test("closing the page ends the dialog with a beacon", async () => {
  const h = harness();
  h.recorder.start("elevenlabs");
  h.child("hello");
  await settle();

  h.pageHide();

  expect(h.beacons).toHaveLength(1);
  expect(h.beacons[0].url).toBe("/safety-api/dialogs/dialog-1/end");
  expect(h.beacons[0].data.type).toBe("application/json");
  expect(await readText(h.beacons[0].data)).toBe('{"endedBy":"pagehide"}');
});

test("closing the page before anyone spoke sends nothing", () => {
  const h = harness();
  h.recorder.start("elevenlabs");

  h.pageHide();

  expect(h.beacons).toEqual([]);
});

test("each conversation gets its own dialog", async () => {
  const h = harness();
  h.recorder.start("elevenlabs");
  h.child("first conversation");
  h.recorder.stop("user");
  h.recorder.start("elevenlabs");
  h.child("second conversation");
  await settle();

  const dialogOf = (text: string) => h.requests.find((request) => (request.body as { text?: string }).text === text)?.path.split("/")[2];
  const first = dialogOf("first conversation");
  const second = dialogOf("second conversation");
  expect(h.paths().filter((path) => path === "/dialogs")).toHaveLength(2);
  expect(second).not.toBe(first);
  expect(h.paths()).toContain(`/dialogs/${first}/end`);
  expect(h.paths()).not.toContain(`/dialogs/${second}/end`);
});
