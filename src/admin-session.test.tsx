import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Admin } from "./Admin";

// jsdom has no IndexedDB, so the store is faked; a saved session puts the page straight in.
const cleared = vi.fn();
vi.mock("./lib/tokenStore", () => ({
  loadAdminToken: () => Promise.resolve("session-1"),
  saveAdminToken: () => Promise.resolve(),
  clearAdminToken: () => {
    cleared();
    return Promise.resolve();
  },
  loadAdminDevice: async () => "",
  saveAdminDevice: async () => {},
}));

const FULL_KEY = "vibe_0123456789abcdef0123456789abcdef0123456789abcdef";
const LISTED = {
  id: "a".repeat(64),
  hint: "vibe_0123…cdef",
  label: "Ivan Testov",
  engine: "elevenlabs",
  issuedAt: 1,
  expiresAt: Date.now() + 3600_000,
};

type Route = (url: string, init?: RequestInit) => Response | Promise<Response>;

function worker(route: Route = () => Response.json({ keys: [LISTED] })) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => route(String(url), init));
}

const calls = (spy: ReturnType<typeof worker>) =>
  spy.mock.calls.map(([url, init]) => `${init?.method ?? "GET"} ${new URL(String(url)).pathname}`);

beforeEach(() => cleared.mockClear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("signing out of the admin page", () => {
  it("ends the session on the Worker, not only in this browser", async () => {
    const spy = worker((url) =>
      url.endsWith("/admin/signout") ? Response.json({ ok: true }) : Response.json({ keys: [] }),
    );
    render(<Admin />);

    fireEvent.click(await screen.findByRole("button", { name: /sign out/i }));

    await waitFor(() => expect(calls(spy)).toContain("POST /admin/signout"));
  });

  it("still forgets the session here when the Worker cannot be reached", async () => {
    worker((url) => {
      if (url.endsWith("/admin/signout")) throw new TypeError("Failed to fetch");
      return Response.json({ keys: [] });
    });
    render(<Admin />);

    fireEvent.click(await screen.findByRole("button", { name: /sign out/i }));

    expect(await screen.findByLabelText(/work email/i)).toBeTruthy();
    expect(cleared).toHaveBeenCalled();
  });

  it("says the session is still alive on the server when the Worker could not end it", async () => {
    worker((url) => {
      if (url.endsWith("/admin/signout")) throw new TypeError("Failed to fetch");
      return Response.json({ keys: [] });
    });
    render(<Admin />);

    fireEvent.click(await screen.findByRole("button", { name: /sign out/i }));

    expect(await screen.findByText(/server could not be reached/i)).toBeTruthy();
  });

  it("shows no such warning when the Worker ended the session", async () => {
    worker((url) =>
      url.endsWith("/admin/signout") ? Response.json({ ok: true }) : Response.json({ keys: [] }),
    );
    render(<Admin />);

    fireEvent.click(await screen.findByRole("button", { name: /sign out/i }));

    expect(await screen.findByLabelText(/work email/i)).toBeTruthy();
    expect(screen.queryByText(/server could not be reached/i)).toBeNull();
  });
});

describe("the key list", () => {
  it("is a table with a header for every column", async () => {
    worker();
    render(<Admin />);
    await screen.findByText(LISTED.hint);

    expect(screen.getAllByRole("columnheader").map((th) => th.textContent)).toEqual([
      "Candidate", "Key", "Left", "Last activity", "LLM", "Voice time", "Deepgram", "ElevenLabs", "Engine", "Actions",
    ]);
  });

  it("keeps Revoke unpressable while an engine switch of the key is on its way", async () => {
    worker((url, init) =>
      init?.method === "PATCH" ? new Promise<Response>(() => {}) : Response.json({ keys: [LISTED] }),
    );
    render(<Admin />);
    await screen.findByText(LISTED.hint);

    fireEvent.click(screen.getByRole("button", { name: /switch to deepgram/i }));

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /revoke key/i }).hasAttribute("disabled")).toBe(true),
    );
  });

  it("names the admin who minted the key", async () => {
    worker(() => Response.json({ keys: [{ ...LISTED, issuedBy: "minter@example.test" }] }));
    render(<Admin />);

    expect(await screen.findByText(/by minter@example\.test/)).toBeTruthy();
  });

  it("does not call a key that has spent money unused when no activity is on record", async () => {
    worker(() => Response.json({
      keys: [{ ...LISTED, spentUsd: 2, budgetUsd: 5, lastActivityAt: null, lastActivityKind: null, conversationEngine: null }],
    }));
    render(<Admin />);

    expect(await screen.findByText("Used before activity tracking")).toBeTruthy();
    expect(screen.queryByText(/not used yet/i)).toBeNull();
  });

  it("is fetched again every minute, so a conversation that ended stops showing as running", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      let talking = true;
      worker(() => Response.json({
        keys: [talking
          ? { ...LISTED, lastActivityAt: Date.now(), lastActivityKind: "elevenlabs", conversationEngine: "elevenlabs" }
          : { ...LISTED, lastActivityAt: Date.now() - 150_000, lastActivityKind: "elevenlabs", conversationEngine: null }],
      }));
      render(<Admin />);
      expect(await screen.findByText("In conversation")).toBeTruthy();

      talking = false;
      vi.advanceTimersByTime(60_000);
      expect(await screen.findByText("2 min ago")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  describe("in a tab out of sight", () => {
    let visibility: DocumentVisibilityState = "visible";
    const setVisibility = (next: DocumentVisibilityState) => {
      visibility = next;
      document.dispatchEvent(new Event("visibilitychange"));
    };
    const listCalls = (spy: ReturnType<typeof worker>) => calls(spy).filter((c) => c === "GET /admin/keys");

    beforeEach(() => {
      visibility = "visible";
      vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    });
    afterEach(() => vi.useRealTimers());

    it("asks the Worker nothing while the tab is hidden", async () => {
      const spy = worker();
      render(<Admin />);
      await screen.findByText(LISTED.hint);

      setVisibility("hidden");
      const beforeHiding = listCalls(spy).length;
      vi.advanceTimersByTime(10 * 60_000);
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(listCalls(spy).length - beforeHiding).toBe(0);
    });

    it("asks once for five quick returns in a row, not once per return", async () => {
      const spy = worker();
      render(<Admin />);
      await screen.findByText(LISTED.hint);
      setVisibility("hidden");
      vi.advanceTimersByTime(5 * 60_000);
      const beforeReturns = listCalls(spy).length;

      for (let i = 0; i < 5; i++) {
        setVisibility("visible");
        // Lets each answer land, so an in-flight request is not what holds the next one back.
        await new Promise((resolve) => setTimeout(resolve, 20));
        vi.advanceTimersByTime(2_000);
        setVisibility("hidden");
        vi.advanceTimersByTime(3_000);
      }

      expect(listCalls(spy).length - beforeReturns).toBe(1);
    });

    it("does not ask on a return within 30 s of the last answer", async () => {
      const spy = worker();
      render(<Admin />);
      await screen.findByText(LISTED.hint);

      setVisibility("hidden");
      vi.advanceTimersByTime(20_000);
      setVisibility("visible");
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(listCalls(spy)).toHaveLength(1);
    });

    it("fetches the list at once when the tab comes back, without waiting for the minute", async () => {
      let label = LISTED.label;
      const spy = worker(() => Response.json({ keys: [{ ...LISTED, label }] }));
      render(<Admin />);
      await screen.findByText(LISTED.label);
      setVisibility("hidden");
      vi.advanceTimersByTime(5 * 60_000);

      label = "Petr Testov";
      setVisibility("visible");

      expect(await screen.findByText("Petr Testov")).toBeTruthy();
      expect(listCalls(spy)).toHaveLength(2);
    });

    it("goes back to a fetch a minute once visible again", async () => {
      const spy = worker();
      render(<Admin />);
      await screen.findByText(LISTED.hint);
      setVisibility("hidden");
      vi.advanceTimersByTime(5 * 60_000);
      setVisibility("visible");
      await waitFor(() => expect(listCalls(spy)).toHaveLength(2));

      vi.advanceTimersByTime(60_000);

      await waitFor(() => expect(listCalls(spy)).toHaveLength(3));
    });
  });

  describe("a background fetch that answers late", () => {
    const NEW = { ...LISTED, id: "b".repeat(64), hint: "vibe_newk…0001", label: "Second Testov" };

    /** The first list answers at once; every later GET waits until `answer` is called. */
    function slowWorker(onPost: () => Response = () => Response.json({ ok: true })) {
      const pending: ((keys: unknown[]) => void)[] = [];
      let first = true;
      const spy = worker((url, init) => {
        if ((init?.method ?? "GET") !== "GET") return onPost();
        if (!url.endsWith("/admin/keys")) return Response.json({ ok: true });
        if (first) {
          first = false;
          return Response.json({ keys: [LISTED] });
        }
        return new Promise((resolve) => pending.push((keys) => resolve(Response.json({ keys }))));
      });
      return { spy, pending };
    }

    beforeEach(() => vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] }));
    afterEach(() => vi.useRealTimers());

    it("brings nothing back after signing out", async () => {
      const { pending } = slowWorker();
      render(<Admin />);
      await screen.findByText(LISTED.hint);

      vi.advanceTimersByTime(60_000);
      await waitFor(() => expect(pending).toHaveLength(1));
      fireEvent.click(screen.getByRole("button", { name: /sign out/i }));
      expect(await screen.findByLabelText(/work email/i)).toBeTruthy();

      pending[0]([LISTED]);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(screen.queryByText(LISTED.hint)).toBeNull();
      expect(screen.getByLabelText(/work email/i)).toBeTruthy();
    });

    it("does not wipe a key issued while it was on its way", async () => {
      const { pending } = slowWorker(() => Response.json({ ...NEW, token: FULL_KEY }));
      render(<Admin />);
      await screen.findByText(LISTED.hint);

      vi.advanceTimersByTime(60_000);
      await waitFor(() => expect(pending).toHaveLength(1));
      fireEvent.click(screen.getByRole("button", { name: /issue key/i }));
      await waitFor(() => expect(pending).toHaveLength(2));
      pending[1]([LISTED, NEW]);
      expect(await screen.findByText(NEW.hint)).toBeTruthy();

      pending[0]([LISTED]);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(screen.getByText(NEW.hint), "the older answer does not replace the newer list").toBeTruthy();
    });

    it("asks once while an answer is still on its way, however many minutes pass", async () => {
      const { spy, pending } = slowWorker();
      render(<Admin />);
      await screen.findByText(LISTED.hint);

      vi.advanceTimersByTime(60_000);
      vi.advanceTimersByTime(60_000);
      await waitFor(() => expect(pending).toHaveLength(1));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(calls(spy).filter((c) => c === "GET /admin/keys")).toHaveLength(2);
    });
  });

  it("shows the masked key the Worker sends", async () => {
    worker();
    render(<Admin />);

    expect(await screen.findByText(LISTED.hint)).toBeTruthy();
  });

  it("revokes a listed key by its id", async () => {
    const spy = worker();
    render(<Admin />);

    fireEvent.click(await screen.findByRole("button", { name: /revoke/i }));

    await waitFor(() => expect(calls(spy)).toContain(`DELETE /admin/keys/${LISTED.id}`));
  });

  it("switches a listed key's engine by its id", async () => {
    const spy = worker();
    render(<Admin />);

    fireEvent.click(await screen.findByRole("button", { name: /switch to/i }));

    await waitFor(() => expect(calls(spy)).toContain(`PATCH /admin/keys/${LISTED.id}`));
  });

  describe("while the Worker's list lags behind its writes", () => {
    const NEW = { ...LISTED, id: "c".repeat(64), hint: "vibe_lagk…0002", label: "Third Testov", issuedAt: 2 };

    it("shows a key just issued even though the list does not have it yet", async () => {
      worker((_url, init) =>
        init?.method === "POST" ? Response.json({ ...NEW, token: FULL_KEY }) : Response.json({ keys: [LISTED] }),
      );
      render(<Admin />);

      fireEvent.click(await screen.findByRole("button", { name: /issue key/i }));

      expect(await screen.findByRole("button", { name: `Revoke key for ${NEW.label}` })).toBeTruthy();
      expect(screen.getByText(NEW.hint)).toBeTruthy();
      expect(screen.getAllByText("Not used yet")).toHaveLength(1);
    });

    it("switches the engine of a key the list does not have yet, and shows the new one", async () => {
      const spy = worker((_url, init) =>
        init?.method === "POST" ? Response.json({ ...NEW, token: FULL_KEY }) : Response.json({ keys: [LISTED] }),
      );
      render(<Admin />);
      fireEvent.click(await screen.findByRole("button", { name: /issue key/i }));
      const row = () => screen.getByRole("button", { name: `Revoke key for ${NEW.label}` }).closest("tr")!;
      await waitFor(() => expect(row()).toBeTruthy());

      fireEvent.click(within(row()).getByRole("button", { name: "Switch to Deepgram" }));
      await waitFor(() => expect(within(row()).getByRole("button", { name: "Switch to ElevenLabs" })).toBeTruthy());

      fireEvent.click(within(row()).getByRole("button", { name: "Switch to ElevenLabs" }));
      await waitFor(() => expect(spy.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(2));
      const engines = spy.mock.calls
        .filter(([, init]) => init?.method === "PATCH")
        .map(([, init]) => JSON.parse(String(init?.body)).engine);
      expect(engines).toEqual(["deepgram", "elevenlabs"]);
    });

    it("drops a revoked key even though the list still returns it", async () => {
      const spy = worker();
      render(<Admin />);

      fireEvent.click(await screen.findByRole("button", { name: `Revoke key for ${LISTED.label}` }));

      await waitFor(() => expect(calls(spy).filter((c) => c === "GET /admin/keys")).toHaveLength(2));
      await waitFor(() => expect(screen.queryByText(LISTED.hint)).toBeNull());
      expect(screen.getByText("No active keys")).toBeTruthy();
    });
  });

  it("still shows a freshly issued key in full, so it can be handed to the candidate", async () => {
    worker((_url, init) =>
      init?.method === "POST"
        ? Response.json({ ...LISTED, token: FULL_KEY })
        : Response.json({ keys: [LISTED] }),
    );
    render(<Admin />);

    fireEvent.click(await screen.findByRole("button", { name: /issue key/i }));

    expect(await screen.findByText(FULL_KEY)).toBeTruthy();
  });
});

describe("the talk time in the key list", () => {
  const cellOf = async () =>
    (await screen.findByText("Ivan Testov")).closest("tr")!.querySelector('td[data-l="Voice time"]')!.textContent;

  it("stands next to the voice dollars", async () => {
    worker(() => Response.json({ keys: [{ ...LISTED, voiceMinutes: 1.2, voiceUsd: 0.09, deepgramUsd: 0.09 }] }));
    render(<Admin />);

    expect(await cellOf()).toBe("1.2 min");
  });

  it("is not a zero when the meter could not be read", async () => {
    worker(() => Response.json({ keys: [{ ...LISTED, voiceUnavailable: true }] }));
    render(<Admin />);

    expect(await cellOf()).toContain("no counter");
  });
});
