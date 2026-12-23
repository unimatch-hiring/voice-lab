import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";
import type { SessionDeps } from "./lib/pipeline/session";
import { StagePage } from "./stage/StagePage";

vi.mock("./lib/tokenStore", () => ({ loadToken: async () => "vibe_test", saveToken: async () => {} }));
let url: string;
vi.mock("./lib/safety/address", () => ({ safetyUrl: () => url }));

let deps: SessionDeps;
let steps: string[];
/** The other side hangs up, in the order the real sessions do it. */
let hangUp: () => void;
vi.mock("./lib/pipeline/createSession", () => ({
  createSession: (_: string, given: SessionDeps) => {
    deps = given;
    const session = {
      isRunning: false,
      mouthSpectrum: () => null,
      start: async () => void (session.isRunning = true),
      mute: () => steps.push("mute"),
      stop: async () => {
        steps.push("stop");
        session.isRunning = false;
      },
    };
    hangUp = () => {
      session.isRunning = false;
      given.onEnded("agent");
    };
    return session;
  },
}));

let posted: { kind: string; text: string }[];
let isUp: boolean;
beforeEach(() => {
  steps = [];
  posted = [];
  isUp = true;
  url = "http://safety.test";
  localStorage.clear();
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    if (!String(url).startsWith("http://safety.test")) return Response.json({ engine: "elevenlabs" });
    if (!isUp) throw new TypeError("Failed to fetch");
    if (String(url).endsWith("/lines")) posted.push(JSON.parse(String(init!.body)));
    return new Response(null, { status: 202 });
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function talk(page = <App />) {
  const view = render(page);
  const start = await screen.findByRole("button", { name: "Start conversation" });
  await waitFor(() => expect(start).toHaveProperty("disabled", false));
  fireEvent.click(start);
  return { ...view, end: await screen.findByRole("button", { name: "End conversation" }) };
}
const heard = (text: string) => act(async () => deps.bus.emit({ type: "stt-result", result: { text, words: [] } }));
const speaking = () => act(async () => deps.bus.emit({ type: "speech", speaking: true, at: 0 }));

test("ending waits for the last words with the microphone closed, and cannot be pressed twice", async () => {
  const { end } = await talk();
  await speaking();
  fireEvent.click(end);
  await waitFor(() => expect(end.textContent).toBe("Ending…"));
  expect(end).toHaveProperty("disabled", true);
  expect(steps).toEqual(["mute"]);
  await heard("he hurts me");
  expect(steps).toEqual(["mute", "stop"]);
  expect(posted).toMatchObject([{ kind: "speech", text: "he hurts me" }]);
  expect(await screen.findByRole("button", { name: "Start conversation" })).toBeTruthy();
});

test.each([
  ["the agent hangs up while the last words are awaited", true, "The agent ended"],
  ["nobody hangs up", false, null],
])("a recording is saved once when %s", async (_name, hangsUp, says) => {
  history.replaceState(null, "", "?record");
  const saved = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
  try {
    const { end } = await talk();
    await heard("hello");
    await speaking();
    fireEvent.click(end);
    await waitFor(() => expect(steps).toEqual(["mute"]));
    if (hangsUp) await act(async () => hangUp());
    await heard("bye");
    await screen.findByRole("button", { name: "Start conversation" });
    expect(saved).toHaveBeenCalledTimes(1);
    if (says) expect(document.body.textContent).toContain(says);
  } finally {
    history.replaceState(null, "", "/");
  }
});

test("speech without a word is reported when the connection drops or the tab closes", async () => {
  await talk();
  await speaking();
  await act(async () => deps.onEnded("error", "dropped"));
  expect(posted).toMatchObject([{ kind: "unrecognised", text: "" }]);
  await speaking();
  fireEvent(window, new Event("pagehide"));
  await waitFor(() => expect(posted).toHaveLength(2));
});

test("says that alerts are offline, and keeps what was said", async () => {
  isUp = false;
  await talk();
  await heard("I am scared");
  expect(await screen.findByText(/parent alerts are offline/i)).toBeTruthy();
  expect(Object.keys(localStorage)).toHaveLength(1);
});

test("the safety server going down or coming back does not touch the conversation", async () => {
  const { end } = await talk();
  isUp = false;
  await heard("hello");
  expect(await screen.findByText(/parent alerts are offline/i)).toBeTruthy();
  isUp = true;
  await heard("hello again");
  await waitFor(() => expect(screen.queryByText(/parent alerts are offline/i)).toBeNull());
  expect(steps).toEqual([]);
  expect(end.textContent).toBe("End conversation");
});

test("on the public site nothing is kept or sent, and ending does not wait", async () => {
  url = "";
  const { end } = await talk();
  await speaking();
  await heard("I am scared");
  fireEvent.click(end);
  await screen.findByRole("button", { name: "Start conversation" });
  expect(steps).toEqual(["stop"]);
  expect(localStorage).toHaveLength(0);
  expect(vi.mocked(fetch).mock.calls.filter(([to]) => /lines|health/.test(String(to)))).toEqual([]);
  expect(screen.queryByText(/parent alerts/i)).toBeNull();
});

test("the stage sends what is said too, and says when alerts are offline", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  await talk(<StagePage />);
  await heard("I am scared");
  expect(posted).toMatchObject([{ kind: "speech", text: "I am scared" }]);
  isUp = false;
  await heard("are you there");
  expect(await screen.findByText(/parent alerts are offline/i)).toBeTruthy();
});
