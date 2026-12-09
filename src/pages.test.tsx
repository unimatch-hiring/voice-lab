import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { pageFor } from "./pages";

// jsdom has no IndexedDB; with no stored token App shows its gate.
vi.mock("./lib/tokenStore", () => ({
  loadToken: () => Promise.resolve(""),
  saveToken: () => Promise.resolve(),
}));

beforeEach(() => {
  vi.stubEnv("VITE_MEMORY_URL", "https://memory.test");
  vi.stubEnv("VITE_VIBE_TOKEN", "");
  history.replaceState(null, "", "/?parent&child=mia");
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify([{ id: 1, text: "Likes owls", createdAt: "2026-12-01" }])),
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  history.replaceState(null, "", "/");
});

test("?parent opens the parent page without asking for an interview token", async () => {
  // A parent has no token; behind App's gate the page would only offer the token field.
  render(pageFor("?parent&child=mia", false));

  expect(await screen.findByText("Likes owls")).toBeTruthy();
  expect(screen.queryByLabelText(/access token/i)).toBeNull();
});

test("?parent is not blocked on preview builds", async () => {
  render(pageFor("?parent&child=mia", true));

  expect(await screen.findByText("Likes owls")).toBeTruthy();
});
