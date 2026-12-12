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
  askConfirmation: ReturnType<typeof vi.fn>;
}

const sessions: MockSession[] = [];
let nextStartGate: (() => Promise<void>) | null = null;

vi.mock("./lib/pipeline/createSession", () => ({
  createSession: (_engine: string, deps: SessionDeps) => {
    const sess: MockSession = {
      deps,
      isRunning: false,
      start: vi.fn(async () => {
        if (nextStartGate) {
          const gate = nextStartGate;
          nextStartGate = null;
          await gate();
        }
        sess.isRunning = true;
      }),
      stop: vi.fn(async () => {
        sess.isRunning = false;
        deps.onEnded("user");
      }),
      askConfirmation: vi.fn(),
    };
    sessions.push(sess);
    return {
      get isRunning() {
        return sess.isRunning;
      },
      mouthSpectrum: () => null,
      askConfirmation: sess.askConfirmation,
      start: sess.start,
      stop: sess.stop,
    };
  },
}));

beforeEach(() => {
  sessions.length = 0;
  nextStartGate = null;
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

  test("refreshes facts from server before starting a new session so ?parent deletions never resurrect", async () => {
    let serverFacts = [
      { id: "f-1", text: "Name is Leo", createdAt: "2026-12-10T10:00:00Z" },
      { id: "f-2", text: "Has a dog named Max", createdAt: "2026-12-10T10:01:00Z" },
    ];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/engine")) {
        return new Response(JSON.stringify({ engine: "elevenlabs" }), { status: 200 });
      }
      if (url.endsWith("/api/facts")) {
        return new Response(JSON.stringify({ facts: serverFacts }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });

    render(<App />);
    const startBtn = await screen.findByRole("button", { name: /Start conversation/i });
    await waitFor(() => expect(startBtn.hasAttribute("disabled")).toBe(false));

    // Simulate deletion from ?parent in another tab before user starts conversation.
    serverFacts = [serverFacts[0]];
    fireEvent.click(startBtn);
    await waitFor(() => expect(sessions).toHaveLength(1));
    expect(sessions[0].deps.systemPrompt).toContain("Name is Leo");
    expect(sessions[0].deps.systemPrompt).not.toContain("Has a dog named Max");
  });

  test("UC-4 notifies live VoiceSession on ambiguous delete, confirms on yes, and queues rapid deletes", async () => {
    const initialFacts = [
      { id: "f-1", text: "Likes drawing robots", createdAt: "2026-12-10T10:00:00Z" },
      { id: "f-2", text: "Likes drawing dinosaurs", createdAt: "2026-12-10T10:01:00Z" },
      { id: "f-3", text: "Name is Leo", createdAt: "2026-12-10T10:02:00Z" },
    ];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/engine")) {
        return new Response(JSON.stringify({ engine: "elevenlabs" }), { status: 200 });
      }
      if (url.endsWith("/api/facts")) {
        return new Response(JSON.stringify({ facts: initialFacts }), { status: 200 });
      }
      if (url.endsWith("/api/memory/utterance")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          text: string;
          pendingDeleteIds?: string[];
        };
        if (body.pendingDeleteIds?.length === 2 && /^yes$/i.test(body.text)) {
          return new Response(
            JSON.stringify({
              status: "deleted",
              deletedIds: ["f-1", "f-2"],
              addedFacts: [],
              ambiguousCandidates: [],
              facts: [initialFacts[2]],
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            status: "ambiguous",
            deletedIds: [],
            addedFacts: [],
            ambiguousCandidates: [initialFacts[0], initialFacts[1]],
            facts: initialFacts,
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 404 });
    });

    render(<App />);
    const startBtn = await screen.findByRole("button", { name: /Start conversation/i });
    await waitFor(() => expect(startBtn.hasAttribute("disabled")).toBe(false));
    fireEvent.click(startBtn);
    await waitFor(() => expect(sessions).toHaveLength(1));

    await act(async () => {
      sessions[0].deps.bus.emit({
        type: "stt-result",
        result: { text: "Forget what I like drawing", words: [] },
      });
    });

    await waitFor(() => expect(sessions[0].askConfirmation).toHaveBeenCalledTimes(1));
    expect(sessions[0].askConfirmation.mock.calls[0][0]).toContain("Likes drawing robots");
    expect(sessions).toHaveLength(1);

    await act(async () => {
      sessions[0].deps.bus.emit({
        type: "stt-result",
        result: { text: "yes", words: [] },
      });
    });

    await waitFor(() => expect(sessions).toHaveLength(2));
    expect(sessions[1].deps.systemPrompt).toContain("Name is Leo");
    expect(sessions[1].deps.systemPrompt).not.toContain("robots");
    expect(sessions[1].deps.systemPrompt).not.toContain("dinosaurs");
  });

  test("queues consecutive voice deletes during reconnect without losing the latest facts prompt", async () => {
    const initialFacts = [
      { id: "f-1", text: "Name is Leo", createdAt: "2026-12-10T10:00:00Z" },
      { id: "f-2", text: "Has a dog named Max", createdAt: "2026-12-10T10:01:00Z" },
      { id: "f-3", text: "Likes drawing dinosaurs", createdAt: "2026-12-10T10:02:00Z" },
    ];

    let utteranceCount = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/engine")) {
        return new Response(JSON.stringify({ engine: "elevenlabs" }), { status: 200 });
      }
      if (url.endsWith("/api/facts")) {
        return new Response(JSON.stringify({ facts: initialFacts }), { status: 200 });
      }
      if (url.endsWith("/api/memory/utterance")) {
        utteranceCount += 1;
        if (utteranceCount === 1) {
          return new Response(
            JSON.stringify({
              status: "deleted",
              deletedIds: ["f-2"],
              addedFacts: [],
              ambiguousCandidates: [],
              facts: [initialFacts[0], initialFacts[2]],
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            status: "deleted",
            deletedIds: ["f-3"],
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
    const startBtn = await screen.findByRole("button", { name: /Start conversation/i });
    await waitFor(() => expect(startBtn.hasAttribute("disabled")).toBe(false));
    fireEvent.click(startBtn);
    await waitFor(() => expect(sessions).toHaveLength(1));

    await act(async () => {
      sessions[0].deps.bus.emit({
        type: "stt-result",
        result: { text: "Forget Max", words: [] },
      });
      sessions[0].deps.bus.emit({
        type: "stt-result",
        result: { text: "Also forget dinosaurs", words: [] },
      });
    });

    await waitFor(() => expect(sessions.length).toBeGreaterThanOrEqual(3));
    const last = sessions[sessions.length - 1];
    expect(last.deps.systemPrompt).toContain("Name is Leo");
    expect(last.deps.systemPrompt).not.toContain("Max");
    expect(last.deps.systemPrompt).not.toContain("dinosaurs");
  });

  test("drains queued voice-delete reconnect when deletion finishes while toggleConversation is starting", async () => {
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

    let resolveStart!: () => void;
    nextStartGate = () => new Promise<void>((r) => (resolveStart = r));

    render(<App />);
    const startBtn = await screen.findByRole("button", { name: /Start conversation/i });
    await waitFor(() => expect(startBtn.hasAttribute("disabled")).toBe(false));

    fireEvent.click(startBtn);
    await waitFor(() => expect(sessions).toHaveLength(1));

    // Voice delete finishes while start() is still awaiting resolution -> must NOT be dropped.
    await act(async () => {
      sessions[0].deps.bus.emit({
        type: "stt-result",
        result: { text: "Forget Max", words: [] },
      });
    });

    await act(async () => {
      resolveStart();
    });

    await waitFor(() => expect(sessions.length).toBeGreaterThanOrEqual(2));
    const latest = sessions[sessions.length - 1];
    expect(latest.deps.systemPrompt).toContain("Name is Leo");
    expect(latest.deps.systemPrompt).not.toContain("Max");
  });

  test("late delete resolving after session stop does not hijack the next Start conversation", async () => {
    const initialFacts = [
      { id: "f-1", text: "Name is Leo", createdAt: "2026-12-10T10:00:00Z" },
      { id: "f-2", text: "Has a dog named Max", createdAt: "2026-12-10T10:01:00Z" },
    ];
    let serverFacts = [...initialFacts];
    let resolveUtterance!: (res: Response) => void;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/engine")) {
        return new Response(JSON.stringify({ engine: "elevenlabs" }), { status: 200 });
      }
      if (url.endsWith("/api/facts")) {
        return new Response(JSON.stringify({ facts: serverFacts }), { status: 200 });
      }
      if (url.endsWith("/api/memory/utterance")) {
        return new Promise<Response>((r) => {
          resolveUtterance = r;
        });
      }
      return new Response("{}", { status: 404 });
    });

    render(<App />);
    const btn = await screen.findByRole("button", { name: /Start conversation/i });
    await waitFor(() => expect(btn.hasAttribute("disabled")).toBe(false));

    fireEvent.click(btn);
    await waitFor(() => expect(sessions).toHaveLength(1));

    // Trigger voice delete, then user immediately stops session before HTTP response returns.
    act(() => {
      sessions[0].deps.bus.emit({
        type: "stt-result",
        result: { text: "Forget Leo", words: [] },
      });
    });

    const endBtn = await screen.findByRole("button", { name: /End conversation/i });
    fireEvent.click(endBtn);
    await waitFor(() => expect(sessions[0].stop).toHaveBeenCalledTimes(1));

    // Stale utterance resolves while idle, then parent clears all facts before next Start.
    await act(async () => {
      resolveUtterance(
        new Response(
          JSON.stringify({
            status: "deleted",
            deletedIds: ["f-1"],
            addedFacts: [],
            ambiguousCandidates: [],
            facts: [initialFacts[1]],
          }),
          { status: 200 },
        ),
      );
    });
    serverFacts = [];

    const startAgain = await screen.findByRole("button", { name: /Start conversation/i });
    fireEvent.click(startAgain);
    await waitFor(() => expect(sessions).toHaveLength(2));
    expect(sessions[1].deps.systemPrompt).not.toContain("Max");
    expect(sessions[1].deps.systemPrompt).not.toContain("Leo");
  });

  test("reconnects active VoiceSession when ?parent deletes a fact in another tab (visibilitychange)", async () => {
    const initialFacts = [
      { id: "f-1", text: "Name is Leo", createdAt: "2026-12-10T10:00:00Z" },
      { id: "f-2", text: "Has a dog named Max", createdAt: "2026-12-10T10:01:00Z" },
    ];
    let serverFacts = [...initialFacts];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/engine")) {
        return new Response(JSON.stringify({ engine: "elevenlabs" }), { status: 200 });
      }
      if (url.endsWith("/api/facts")) {
        return new Response(JSON.stringify({ facts: serverFacts }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });

    render(<App />);
    const btn = await screen.findByRole("button", { name: /Start conversation/i });
    await waitFor(() => expect(btn.hasAttribute("disabled")).toBe(false));
    fireEvent.click(btn);
    await waitFor(() => expect(sessions).toHaveLength(1));
    expect(sessions[0].deps.systemPrompt).toContain("Max");

    // Simulate parent erasing f-2 in another tab and switching back to the child tab.
    serverFacts = [initialFacts[0]];
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });

    await waitFor(() => expect(sessions).toHaveLength(2));
    expect(sessions[1].deps.systemPrompt).toContain("Name is Leo");
    expect(sessions[1].deps.systemPrompt).not.toContain("Max");
  });
});
