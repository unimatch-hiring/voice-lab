import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";
import type { SessionDeps } from "./lib/pipeline/session";

let safetyBase = "/safety-api";
let deps: SessionDeps | null = null;
let startFails = false;

vi.mock("./lib/safety/config", () => ({ safetyApiBase: () => safetyBase }));
vi.mock("./lib/tokenStore", () => ({
  loadToken: () => Promise.resolve("vibe_test"),
  saveToken: () => Promise.resolve(),
}));
vi.mock("./lib/pipeline/createSession", () => ({
  createSession: (_engine: string, sessionDeps: SessionDeps) => {
    deps = sessionDeps;
    const session = {
      isRunning: false,
      mouthSpectrum: () => null,
      start: async () => {
        if (startFails) {
          sessionDeps.bus.emit({ type: "stt-result", result: { text: "Hello?", words: [] } });
          throw new Error("the connection dropped while starting");
        }
        session.isRunning = true;
      },
      stop: async () => {
        session.isRunning = false;
      },
    };
    return session;
  },
}));

const safetyCalls: { path: string; body: unknown }[] = [];

beforeEach(() => {
  safetyBase = "/safety-api";
  deps = null;
  startFails = false;
  safetyCalls.length = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    if (!url.startsWith("/safety-api")) return new Response("{}", { status: 404 });
    const path = url.slice("/safety-api".length);
    safetyCalls.push({ path, body: JSON.parse(String(init?.body)) });
    if (path === "/dialogs") return new Response(JSON.stringify({ id: "d1", startedAt: 0 }), { status: 201 });
    return new Response("{}", { status: path.endsWith("/lines") ? 201 : 200 });
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const CHILD = "My uncle says it is a secret.";
const AGENT = "Thank you for telling me.";
const recorded = (endedBy: string) => [
  { path: "/dialogs", body: { engine: "elevenlabs" } },
  { path: "/dialogs/d1/lines", body: { speaker: "child", text: CHILD } },
  { path: "/dialogs/d1/lines", body: { speaker: "agent", text: AGENT } },
  { path: "/dialogs/d1/end", body: { endedBy } },
];

async function pressStart() {
  const rendered = render(<App />);
  const button = await screen.findByRole("button", { name: /start conversation/i });
  await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
  fireEvent.click(button);
  return rendered;
}

async function startTalking() {
  const rendered = await pressStart();
  await screen.findByRole("button", { name: /end conversation/i });
  act(() => {
    deps!.bus.emit({ type: "stt-result", result: { text: CHILD, words: [] } });
    deps!.bus.emit({ type: "agent-final", text: AGENT, at: 0 });
  });
  return rendered;
}

async function talk() {
  await startTalking();
  fireEvent.click(screen.getByRole("button", { name: /end conversation/i }));
  await screen.findByRole("button", { name: /start conversation/i });
}

test("a conversation on the child page is recorded: dialog, lines, end", async () => {
  await talk();

  await waitFor(() => expect(safetyCalls).toEqual(recorded("user")));
});

test("a conversation the agent hangs up is recorded as ended by the agent", async () => {
  await startTalking();

  act(() => deps!.onEnded("agent"));

  await waitFor(() => expect(safetyCalls).toEqual(recorded("agent")));
});

test("a conversation whose start fails after the child spoke is recorded as ended by an error", async () => {
  startFails = true;

  await pressStart();

  await screen.findByText("the connection dropped while starting");
  await waitFor(() =>
    expect(safetyCalls).toEqual([
      { path: "/dialogs", body: { engine: "elevenlabs" } },
      { path: "/dialogs/d1/lines", body: { speaker: "child", text: "Hello?" } },
      { path: "/dialogs/d1/end", body: { endedBy: "error" } },
    ]),
  );
});

test("leaving the page mid-conversation ends the recorded dialog", async () => {
  const { unmount } = await startTalking();

  unmount();

  await waitFor(() => expect(safetyCalls).toEqual(recorded("user")));
});

test("with the feature off the child page sends nothing to the safety server", async () => {
  safetyBase = "";

  await talk();
  await new Promise((resolve) => setTimeout(resolve, 20));

  expect(safetyCalls).toEqual([]);
  expect(vi.mocked(fetch).mock.calls.some(([input]) => String(input).includes("safety-api"))).toBe(false);
});
