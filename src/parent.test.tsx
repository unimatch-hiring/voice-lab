import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { MemoryClient } from "./lib/memoryClient";
import { MemoryClientError } from "./lib/memoryClient";
import type { ChildFact } from "./lib/types";
import { Parent } from "./Parent";

afterEach(() => {
  cleanup();
});

function makeClient(initial: ChildFact[]): { client: MemoryClient; store: ChildFact[] } {
  const store = [...initial];
  const client: MemoryClient = {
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
  { id: "f-1", text: "Name is Leo", createdAt: "2026-12-10T10:00:00Z" },
  { id: "f-2", text: "Has a dog named Max", createdAt: "2026-12-10T10:01:00Z" },
  { id: "f-3", text: "Likes drawing dinosaurs", createdAt: "2026-12-10T10:02:00Z" },
];

describe("Parent (?parent) memory control", () => {
  test("UC-2 deletes a single fact, selected facts, and all facts with confirmation", async () => {
    const { client } = makeClient(SAMPLE_FACTS);
    render(<Parent client={client} />);

    expect(await screen.findByText("Name is Leo")).toBeTruthy();

    // Single delete
    const deleteButtons = screen.getAllByRole("button", { name: /^Delete$/ });
    fireEvent.click(deleteButtons[0]);
    await waitFor(() => expect(screen.queryByText("Name is Leo")).toBeNull());

    // Multi-select delete
    fireEvent.click(screen.getByLabelText("Select Has a dog named Max"));
    fireEvent.click(screen.getByRole("button", { name: /Delete selected \(1\)/i }));
    await waitFor(() => expect(screen.queryByText("Has a dog named Max")).toBeNull());
    expect(screen.getByText("Likes drawing dinosaurs")).toBeTruthy();

    // Delete all requires explicit confirmation
    fireEvent.click(screen.getByRole("button", { name: /Delete all/i }));
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Yes, erase all/i }));

    await waitFor(() => expect(screen.getByText(/No stored facts about the child/i)).toBeTruthy());
  });

  test("UC-5 shows offline banner and retry when memory server is unreachable", async () => {
    const { client } = makeClient([]);
    (client.listFacts as ReturnType<typeof vi.fn>)
      .mockRejectedValueOnce(new Error("ECONNREFUSED"))
      .mockResolvedValueOnce(SAMPLE_FACTS.slice(0, 1));

    render(<Parent client={client} />);
    expect(await screen.findByText(/Memory server \(server\/\) is offline/i)).toBeTruthy();
    expect(screen.queryByText(/No stored facts about the child/i)).toBeNull();
    expect(screen.getByText(/could not be loaded while the memory server is offline/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Retry/i }));
    expect(await screen.findByText("Name is Leo")).toBeTruthy();
  });

  test("Select all toggles batch delete and 404 delete race refreshes list cleanly", async () => {
    const { client, store } = makeClient(SAMPLE_FACTS);
    render(<Parent client={client} />);
    expect(await screen.findByText("Name is Leo")).toBeTruthy();

    // Simulate f-1 already removed via voice, causing 404 on stale row delete.
    store.splice(0, 1);
    (client.deleteFact as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new MemoryClientError("/api/facts/f-1", 404),
    );
    fireEvent.click(screen.getAllByRole("button", { name: /^Delete$/ })[0]);
    await waitFor(() => expect(screen.queryByText("Name is Leo")).toBeNull());
    expect(screen.queryByText(/Delete request failed/i)).toBeNull();

    // Select all remaining rows and batch delete.
    fireEvent.click(screen.getByRole("checkbox", { name: /Select all/i }));
    fireEvent.click(screen.getByRole("button", { name: /Delete selected \(2\)/i }));
    await waitFor(() => expect(screen.getByText(/No stored facts about the child/i)).toBeTruthy());
  });
});
