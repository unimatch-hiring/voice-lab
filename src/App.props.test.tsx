import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";
import type { SessionDeps } from "./lib/pipeline/session";

vi.mock("./lib/tokenStore", () => ({
  loadToken: () => Promise.resolve("vibe_test"),
  saveToken: () => Promise.resolve(),
}));

const deps: SessionDeps[] = [];
vi.mock("./lib/pipeline/createSession", () => ({
  createSession: (_e: unknown, d: SessionDeps) => {
    deps.push(d);
    return { isRunning: true, mouthSpectrum: () => null, start: async () => {}, stop: async () => {} };
  },
}));

beforeEach(() => {
  deps.length = 0;
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 404 }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function startTalking() {
  const btn = await screen.findByRole("button", { name: /start conversation/i });
  await waitFor(() => expect((btn as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(btn);
  await waitFor(() => expect(deps).toHaveLength(1));
}

test("systemPrompt reaches the session deps", async () => {
  render(<App systemPrompt="Be kind" />);
  await startTalking();
  expect(deps[0].systemPrompt).toBe("Be kind");
});

test("onEvent receives bus events and is unsubscribed on unmount", async () => {
  const onEvent = vi.fn();
  const { unmount } = render(<App onEvent={onEvent} />);
  await startTalking();
  const ev = { type: "stt-result" as const, result: { text: "hi", words: [] } };
  act(() => deps[0].bus.emit(ev));
  expect(onEvent).toHaveBeenCalledWith(ev);
  unmount();
  deps[0].bus.emit(ev);
  expect(onEvent).toHaveBeenCalledTimes(1);
});
