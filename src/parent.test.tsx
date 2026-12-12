import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { createMemoryClient, MemoryClientError, type MemoryClient } from "./lib/memoryClient";
import type { ChildFact, FactCategory } from "./lib/types";
import { Parent } from "./Parent";

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

function makeClient(
  initial: ChildFact[],
  opts: { omitCheckHealth?: boolean } = {},
): { client: MemoryClient; store: ChildFact[] } {
  const store = [...initial];
  const client: MemoryClient = {
    ...(opts.omitCheckHealth ? {} : { checkHealth: vi.fn(async () => ({ ok: true, storage: "sqlite" })) }),
    listFacts: vi.fn(async () => [...store]),
    deleteFact: vi.fn(async (id: string) => {
      const idx = store.findIndex((f) => f.id === id);
      const deletedIds = idx >= 0 ? [store.splice(idx, 1)[0].id] : [];
      return { deletedIds, facts: [...store] };
    }),
    deleteBatch: vi.fn(async (ids: string[]) => {
      const set = new Set(ids);
      const deletedIds = store.filter((f) => set.has(f.id)).map((f) => f.id);
      for (let i = store.length - 1; i >= 0; i -= 1) {
        if (set.has(store[i].id)) store.splice(i, 1);
      }
      return { deletedIds, facts: [...store] };
    }),
    clearFacts: vi.fn(async () => {
      const deletedIds = store.map((f) => f.id);
      store.length = 0;
      return { deletedIds, facts: [] };
    }),
    submitUtterance: vi.fn(async () => ({
      status: "noop" as const,
      facts: [...store],
      addedFacts: [],
      deletedIds: [],
      ambiguousCandidates: [],
    })),
  };
  return { client, store };
}

const SAMPLE_FACTS: ChildFact[] = [
  { id: "f-1", text: "Name is Leo", category: "general", createdAt: "2026-12-10T10:00:00Z" },
  { id: "f-2", text: "Has a dog named Max", category: "pets", createdAt: "2026-12-10T10:01:00Z" },
  { id: "f-3", text: "Likes drawing dinosaurs", category: "hobbies", createdAt: "2026-12-10T10:02:00Z" },
];

const FIVE_CATEGORY_FACTS: ChildFact[] = [
  { id: "c-1", text: "Has a bunny named Pip", category: "pets", createdAt: "2026-12-10T09:00:00Z" },
  { id: "c-2", text: "Plays chess", category: "hobbies", createdAt: "2026-12-10T09:05:00Z" },
  { id: "c-3", text: "Has an older sister Maya", category: "family", createdAt: "2026-12-10T09:10:00Z" },
  { id: "c-4", text: "Favorite flavor is mango", category: "favorites", createdAt: "2026-12-10T09:15:00Z" },
  { id: "c-5", text: "Wears blue sneakers", category: "unknown" as unknown as FactCategory, createdAt: "not-a-date" },
];

describe("Parent (?parent) memory control", () => {
  test("B-010 renders 5 category badges with general fallback, <time dateTime title>, and zero inline styles", async () => {
    const { client } = makeClient(FIVE_CATEGORY_FACTS);
    const { container } = render(<Parent client={client} />);
    expect(await screen.findByText("Has a bunny named Pip")).toBeTruthy();

    const badges = [...container.querySelectorAll<HTMLElement>(".parent-badge")];
    expect(badges.map((el) => [el.dataset.category, el.textContent])).toEqual([
      ["pets", "Pets"],
      ["hobbies", "Hobbies"],
      ["family", "Family"],
      ["favorites", "Favorites"],
      ["general", "General"],
    ]);

    const times = [...container.querySelectorAll<HTMLTimeElement>("time.parent-time")];
    expect(times).toHaveLength(5);
    expect(times[0].getAttribute("datetime")).toBe("2026-12-10T09:00:00Z");
    expect(times[0].getAttribute("title")).toBe("2026-12-10T09:00:00Z");
    expect(times[0].textContent?.trim().length).toBeGreaterThan(0);
    expect(times[4].textContent).toBe("not-a-date");

    // Zero static or ad-hoc inline style attributes anywhere in DOM.
    expect(container.querySelectorAll("[style]")).toHaveLength(0);
  });

  test("P1 category filter chips narrow rows, scope Select all, and provide empty-filter reset", async () => {
    const { client } = makeClient(FIVE_CATEGORY_FACTS);
    const { container } = render(<Parent client={client} />);
    expect(await screen.findByText("Has a bunny named Pip")).toBeTruthy();

    const allChip = screen.getByRole("button", { name: /^All \(5\)$/i });
    expect(allChip.getAttribute("aria-pressed")).toBe("true");

    // Pre-select a Family fact while viewing All, then filter to Pets.
    fireEvent.click(screen.getByLabelText("Select Has an older sister Maya"));
    const petsChip = screen.getByRole("button", { name: /^Pets \(1\)$/i });
    fireEvent.click(petsChip);

    expect(petsChip.getAttribute("aria-pressed")).toBe("true");
    expect(allChip.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByText("Has a bunny named Pip")).toBeTruthy();
    expect(screen.queryByText("Has an older sister Maya")).toBeNull();
    expect(screen.getByText("Select all (0/1)")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Delete selected \(0\)/i })).toHaveProperty("disabled", true);

    // Select all inside Pets only toggles visible Pets rows and deletes only Pets.
    fireEvent.click(screen.getByRole("checkbox", { name: /Select all/i }));
    expect(screen.getByText("Select all (1/1)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Delete selected \(1\)/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Erase now$/i }));

    await waitFor(() => expect(client.deleteFact).toHaveBeenCalledWith("c-1"));
    expect(screen.getByText("No facts in this category.")).toBeTruthy();
    expect(screen.queryByText(/No stored facts about the child/i)).toBeNull();

    // Show all returns to full list with Family fact still intact and still selected.
    fireEvent.click(screen.getByRole("button", { name: /^Show all$/i }));
    expect(screen.getByText("Has an older sister Maya")).toBeTruthy();
    expect(container.querySelectorAll(".parent-row")).toHaveLength(4);
    expect(screen.getByText("Select all (1/4)")).toBeTruthy();

    // Unchecking Select all inside Hobbies only affects Hobbies.
    fireEvent.click(screen.getByRole("button", { name: /^Hobbies \(1\)$/i }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Select all/i }));
    expect(screen.getByText("Select all (1/1)")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: /Select all/i }));
    expect(screen.getByText("Select all (0/1)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^All \(4\)$/i }));
    expect(screen.getByText("Select all (1/4)")).toBeTruthy();
  });

  test("P2 health pill reflects 200 ok, 503 degraded, network offline, Retry recovery, and legacy mocks", async () => {
    // Direct MemoryClient.checkHealth contract test (200 / 503 / 500 / network error).
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, storage: "sqlite" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, storage: "sqlite" }), { status: 503 }))
      .mockResolvedValueOnce(new Response("{}", { status: 500 }))
      .mockRejectedValueOnce(new Error("ECONNREFUSED"));
    const httpClient = createMemoryClient({ memoryUrl: "http://127.0.0.1:8788" }, fetchMock);

    await expect(httpClient.checkHealth()).resolves.toEqual({ ok: true, storage: "sqlite" });
    await expect(httpClient.checkHealth()).resolves.toEqual({ ok: false, storage: "sqlite" });
    await expect(httpClient.checkHealth()).rejects.toBeInstanceOf(MemoryClientError);
    await expect(httpClient.checkHealth()).rejects.toThrow("ECONNREFUSED");

    // Component health pill transitions across 200 -> 503 -> offline -> Retry recovery.
    const { client } = makeClient(SAMPLE_FACTS);
    (client.checkHealth as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ ok: true, storage: "sqlite" })
      .mockResolvedValueOnce({ ok: false, storage: "sqlite" })
      .mockRejectedValueOnce(new Error("ECONNREFUSED"))
      .mockResolvedValueOnce({ ok: true, storage: "sqlite" });
    (client.listFacts as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(SAMPLE_FACTS)
      .mockRejectedValueOnce(new MemoryClientError("/api/facts", 503))
      .mockRejectedValueOnce(new Error("ECONNREFUSED"))
      .mockResolvedValueOnce(SAMPLE_FACTS);
    (client.deleteFact as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new MemoryClientError("/api/facts/f-1", 503),
    );

    const { container } = render(<Parent client={client} />);
    const pill = () => container.querySelector<HTMLElement>(".parent-health-pill")!;

    await waitFor(() => expect(pill().dataset.health).toBe("ok"));
    expect(pill().textContent).toBe("SQLite: ready");

    // Failed delete with 503 enters degraded state with Retry button.
    fireEvent.click(screen.getAllByRole("button", { name: /^Delete$/ })[0]);
    fireEvent.click(screen.getByRole("button", { name: /^Erase now$/i }));
    await waitFor(() => expect(pill().dataset.health).toBe("degraded"));
    expect(pill().textContent).toBe("SQLite: unavailable");

    // Retry while SQLite still returns 503 keeps degraded pill.
    fireEvent.click(screen.getByRole("button", { name: /Retry/i }));
    await waitFor(() => expect(screen.getByText(/HTTP 503/i)).toBeTruthy());
    expect(pill().dataset.health).toBe("degraded");
    expect(pill().textContent).toBe("SQLite: unavailable");

    // Retry hits offline network error.
    fireEvent.click(screen.getByRole("button", { name: /Retry/i }));
    await waitFor(() => expect(pill().dataset.health).toBe("offline"));
    expect(pill().textContent).toBe("Memory server: offline");

    // Retry recovers to SQLite: ready.
    fireEvent.click(screen.getByRole("button", { name: /Retry/i }));
    await waitFor(() => expect(pill().dataset.health).toBe("ok"));
    expect(pill().textContent).toBe("SQLite: ready");
  });

  test("UC-5 shows offline banner and retry cleanly even when legacy mock omits checkHealth", async () => {
    const { client } = makeClient([], { omitCheckHealth: true });
    (client.listFacts as ReturnType<typeof vi.fn>)
      .mockRejectedValueOnce(new Error("ECONNREFUSED"))
      .mockResolvedValueOnce(SAMPLE_FACTS.slice(0, 1));

    const { container } = render(<Parent client={client} />);
    expect(await screen.findByText(/Memory server \(server\/\) is offline/i)).toBeTruthy();
    expect(screen.queryByText(/No stored facts about the child/i)).toBeNull();
    expect(screen.getByText(/could not be loaded while the memory server is offline/i)).toBeTruthy();
    expect(container.querySelector(".parent-health-pill")?.getAttribute("data-health")).toBe("offline");

    fireEvent.click(screen.getByRole("button", { name: /Retry/i }));
    expect(await screen.findByText("Name is Leo")).toBeTruthy();
    expect(container.querySelector(".parent-health-pill")?.getAttribute("data-health")).toBe("ok");
  });

  test("P3 Undo cancels pending single & batch deletes with zero DELETE requests", async () => {
    vi.useFakeTimers();
    const { client } = makeClient(SAMPLE_FACTS);
    render(<Parent client={client} />);

    await act(async () => { await Promise.resolve(); });
    expect(screen.getByText("Name is Leo")).toBeTruthy();

    // Single delete stages 30s Undo without calling deleteFact.
    fireEvent.click(screen.getAllByRole("button", { name: /^Delete$/ })[0]);
    expect(screen.queryByText("Name is Leo")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Erasing 1 fact permanently in 30s.");
    expect(client.deleteFact).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /^Undo$/i }));
    expect(screen.getByText("Name is Leo")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();

    // Batch delete stages 2 facts and Undo cancels it cleanly too.
    fireEvent.click(screen.getByLabelText("Select Name is Leo"));
    fireEvent.click(screen.getByLabelText("Select Has a dog named Max"));
    fireEvent.click(screen.getByRole("button", { name: /Delete selected \(2\)/i }));
    expect(screen.getByRole("status").textContent).toContain("Erasing 2 facts permanently in 30s.");
    expect(client.deleteBatch).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /^Undo$/i }));
    expect(screen.getByText("Name is Leo")).toBeTruthy();
    expect(screen.getByText("Has a dog named Max")).toBeTruthy();

    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(client.deleteFact).not.toHaveBeenCalled();
    expect(client.deleteBatch).not.toHaveBeenCalled();
  });

  test("P3 Erase now commits immediately, 30s timer commits once, and second delete flushes prior", async () => {
    vi.useFakeTimers();
    const { client } = makeClient(SAMPLE_FACTS);
    render(<Parent client={client} />);
    await act(async () => { await Promise.resolve(); });

    // Staging f-1, then staging f-2 immediately flushes f-1.
    fireEvent.click(screen.getAllByRole("button", { name: /^Delete$/ })[0]);
    expect(client.deleteFact).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole("button", { name: /^Delete$/ })[0]);
    expect(client.deleteFact).toHaveBeenCalledTimes(1);
    expect(client.deleteFact).toHaveBeenCalledWith("f-1");

    // Erase now commits f-2 immediately without waiting 30s, and advancing 30s does not double-commit.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Erase now$/i }));
      await Promise.resolve();
    });
    expect(client.deleteFact).toHaveBeenCalledTimes(2);
    expect(client.deleteFact).toHaveBeenNthCalledWith(2, "f-2");
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(client.deleteFact).toHaveBeenCalledTimes(2);

    // Timer expiry at 30_000 ms commits remaining fact f-3 once.
    fireEvent.click(screen.getAllByRole("button", { name: /^Delete$/ })[0]);
    expect(client.deleteFact).toHaveBeenCalledTimes(2);
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(client.deleteFact).toHaveBeenCalledTimes(3);
    expect(client.deleteFact).toHaveBeenNthCalledWith(3, "f-3");
    expect(screen.getByText(/No stored facts about the child/i)).toBeTruthy();
  });

  test("P3 batch delete (>1 IDs) commits via deleteBatch on Erase now and 30_000 ms timer expiry", async () => {
    vi.useFakeTimers();
    const { client } = makeClient(FIVE_CATEGORY_FACTS);
    render(<Parent client={client} />);
    await act(async () => { await Promise.resolve(); });

    // Batch 1 (2 IDs) committed via Erase now.
    fireEvent.click(screen.getByLabelText("Select Has a bunny named Pip"));
    fireEvent.click(screen.getByLabelText("Select Plays chess"));
    fireEvent.click(screen.getByRole("button", { name: /Delete selected \(2\)/i }));
    expect(client.deleteBatch).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Erase now$/i }));
      await Promise.resolve();
    });
    expect(client.deleteBatch).toHaveBeenCalledTimes(1);
    expect(client.deleteBatch).toHaveBeenNthCalledWith(1, ["c-1", "c-2"]);

    // Batch 2 (2 IDs) committed via 30_000 ms timer expiry.
    fireEvent.click(screen.getByLabelText("Select Has an older sister Maya"));
    fireEvent.click(screen.getByLabelText("Select Favorite flavor is mango"));
    fireEvent.click(screen.getByRole("button", { name: /Delete selected \(2\)/i }));
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(client.deleteBatch).toHaveBeenCalledTimes(2);
    expect(client.deleteBatch).toHaveBeenNthCalledWith(2, ["c-3", "c-4"]);
    expect(screen.getByText("Wears blue sneakers")).toBeTruthy();
  });

  test("P3 commit failure restores rows and shows error; 404 reconciles cleanly; Delete all bypasses 30s", async () => {
    vi.useFakeTimers();
    const { client, store } = makeClient(SAMPLE_FACTS);
    render(<Parent client={client} />);
    await act(async () => { await Promise.resolve(); });

    // Commit failure restores staged fact and surfaces error alert.
    (client.deleteFact as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new MemoryClientError("/api/facts/f-1", 503),
    );
    fireEvent.click(screen.getAllByRole("button", { name: /^Delete$/ })[0]);
    expect(screen.queryByText("Name is Leo")).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(screen.getByText("Name is Leo")).toBeTruthy();
    expect(screen.getByText(/Delete request failed/i)).toBeTruthy();

    // 404 race during deferred commit reconciles cleanly via listFacts().
    store.splice(0, 1);
    (client.deleteFact as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new MemoryClientError("/api/facts/f-1", 404),
    );
    fireEvent.click(screen.getAllByRole("button", { name: /^Delete$/ })[0]);
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(screen.queryByText("Name is Leo")).toBeNull();
    expect(screen.queryByText(/Delete request failed/i)).toBeNull();

    // Stage f-2, then confirm Delete all -> cancels pending timer & executes clearFacts() immediately.
    fireEvent.click(screen.getAllByRole("button", { name: /^Delete$/ })[0]);
    expect(screen.getByRole("status")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Delete all/i }));
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Yes, erase all/i }));
      await Promise.resolve();
    });
    expect(client.clearFacts).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByText(/No stored facts about the child/i)).toBeTruthy();

    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(client.deleteFact).toHaveBeenCalledTimes(2);
  });

  test("P3 unmount clears pending timer cleanly without firing delete after unmount", async () => {
    vi.useFakeTimers();
    const { client } = makeClient(SAMPLE_FACTS);
    const { unmount } = render(<Parent client={client} />);
    await act(async () => { await Promise.resolve(); });

    fireEvent.click(screen.getAllByRole("button", { name: /^Delete$/ })[0]);
    expect(client.deleteFact).not.toHaveBeenCalled();
    unmount();

    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(client.deleteFact).not.toHaveBeenCalled();
  });
});
