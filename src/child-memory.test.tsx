import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";
import type { SessionDeps } from "./lib/pipeline/session";

vi.mock("./lib/tokenStore", () => ({
  loadToken: () => Promise.resolve("vibe_test"),
  saveToken: () => Promise.resolve(),
}));

/** What the page handed each session it built. */
const deps: SessionDeps[] = [];

vi.mock("./lib/pipeline/createSession", () => ({
  createSession: (_engine: unknown, d: SessionDeps) => {
    deps.push(d);
    return { isRunning: false, mouthSpectrum: () => null, start: async () => {}, stop: async () => {} };
  },
}));

let fetchSpy: { mock: { calls: unknown[][] } };
const fetched = () => fetchSpy.mock.calls.map(([url]) => String(url));

beforeEach(() => {
  deps.length = 0;
  fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("[]", { status: 200 }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  history.replaceState(null, "", "/");
});

async function startConversation() {
  render(<App />);
  const button = await screen.findByRole("button", { name: /start conversation/i });
  await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
  fireEvent.click(button);
  await waitFor(() => expect(deps).toHaveLength(1));
  return deps[0];
}

test("without a memory server the session gets no memory", async () => {
  vi.stubEnv("VITE_MEMORY_URL", "");
  expect((await startConversation()).memory).toBeUndefined();
});

test("the child in the address is whose facts the session loads", async () => {
  vi.stubEnv("VITE_MEMORY_URL", "https://memory.test");
  history.replaceState(null, "", "/?child=mia");

  await (await startConversation()).memory?.load();

  expect(fetched()).toContain(
    "https://memory.test/children/mia/facts",
  );
});

test("with no child in the address the facts are kept under a default one", async () => {
  vi.stubEnv("VITE_MEMORY_URL", "https://memory.test");

  await (await startConversation()).memory?.load();

  expect(fetched()).toContain(
    "https://memory.test/children/default/facts",
  );
});
