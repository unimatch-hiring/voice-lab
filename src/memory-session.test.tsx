import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { SessionDeps } from "./lib/pipeline/session";
import { App } from "./App";

vi.mock("./lib/tokenStore", () => ({
  loadToken: () => Promise.resolve("vibe_test_token"),
  saveToken: () => Promise.resolve(),
}));

interface MockSession {
  deps: SessionDeps;
  isRunning: boolean;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}

const sessions: MockSession[] = [];

vi.mock("./lib/pipeline/createSession", () => ({
  createSession: (_engine: string, deps: SessionDeps) => {
    const sess: MockSession = {
      deps,
      isRunning: false,
      start: vi.fn(async () => {
        sess.isRunning = true;
      }),
      stop: vi.fn(async () => {
        sess.isRunning = false;
        deps.onEnded("user");
      }),
    };
    sessions.push(sess);
    return {
      get isRunning() {
        return sess.isRunning;
      },
      mouthSpectrum: () => null,
      start: sess.start,
      stop: sess.stop,
    };
  },
}));

beforeEach(() => {
  sessions.length = 0;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("TG-2 / UC-1 / UC-3 / UC-5 Child voice memory & mid-session reconnect", () => {
  test("injects stored facts at start, remembers spoken facts, and reconnects VoiceSession on voice deletion", async () => {
    const initialFacts = [
      { id: "f-1", text: "Name is Leo", createdAt: "2026-12-10T10:00:00Z" },
      { id: "f-2", text: "Has a dog named Max", createdAt: "2026-12-10T10:01:00Z" },
    ];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/engine")) {
        return new Response(JSON.stringify({ engine: "elevenlabs" }), { status: 200 });
      }
      if (url.endsWith("/api/facts")) {
        return new Response(JSON.stringify({ facts: initialFacts }), { status: 200 });
      }
      if (url.endsWith("/api/memory/utterance")) {
        return new Response(
          JSON.stringify({
            status: "deleted",
            deletedIds: ["f-2"],
            addedFacts: [],
            ambiguousCandidates: [],
            facts: [initialFacts[0]],
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 404 });
    });

    render(<App />);

    // Subtle link to ?parent exists; no child-side delete panel exists.
    const parentLink = screen.getByRole("link", { name: /Parent/i });
    expect(parentLink.getAttribute("href")).toBe("?parent");
    expect(screen.queryByRole("button", { name: /Delete all/i })).toBeNull();

    const startBtn = await screen.findByRole("button", { name: /Start conversation/i });
    await waitFor(() => expect(startBtn.hasAttribute("disabled")).toBe(false));

    // Wait for initial facts load before starting session.
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledWith(expect.stringMatching(/\/api\/facts$/), expect.anything()));

    fireEvent.click(startBtn);
    await waitFor(() => expect(sessions).toHaveLength(1));
    expect(sessions[0].deps.systemPrompt).toContain("Has a dog named Max");
    expect(sessions[0].deps.systemPrompt).toContain("Name is Leo");

    // Child issues a voice delete command during active session -> server deletes f-2 -> session reconnects.
    await act(async () => {
      sessions[0].deps.bus.emit({
        type: "stt-result",
        result: { text: "Forget that I have a dog named Max", words: [] },
      });
    });

    await waitFor(() => expect(sessions).toHaveLength(2));
    expect(sessions[0].stop).toHaveBeenCalledTimes(1);
    expect(sessions[1].deps.systemPrompt).toContain("Name is Leo");
    expect(sessions[1].deps.systemPrompt).not.toContain("Has a dog named Max");
    expect(await screen.findByText(/Forgot 1 fact/i)).toBeTruthy();
  });

  test("UC-5 fails open when memory server is offline while keeping voice start available", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/engine")) {
        return new Response(JSON.stringify({ engine: "elevenlabs" }), { status: 200 });
      }
      throw new Error("ECONNREFUSED");
    });

    render(<App />);
    expect(await screen.findByText(/Memory server offline/i)).toBeTruthy();

    const startBtn = await screen.findByRole("button", { name: /Start conversation/i });
    await waitFor(() => expect(startBtn.hasAttribute("disabled")).toBe(false));
    fireEvent.click(startBtn);
    await waitFor(() => expect(sessions).toHaveLength(1));
  });
});
