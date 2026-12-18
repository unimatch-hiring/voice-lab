import { afterEach, describe, expect, test, vi } from "vitest";

/**
 * jsdom has no IndexedDB. The double only records that the database was asked for and then
 * refuses to open, which is all these tests need: whether the key went to disk at all.
 */
function stubIndexedDb() {
  const open = vi.fn(() => {
    const request = { error: new Error("no IndexedDB here") } as unknown as IDBOpenDBRequest;
    queueMicrotask(() => request.onerror?.(new Event("error")));
    return request;
  });
  vi.stubGlobal("indexedDB", { open });
  return open;
}

/** An IndexedDB that opens and records what is done to its one store, as "op id". */
function recordingIndexedDb() {
  const ops: string[] = [];
  const done = (result?: unknown) => {
    const request = { result } as { result: unknown; onsuccess?: () => void };
    queueMicrotask(() => request.onsuccess?.());
    return request;
  };
  const store = {
    get: (id: string) => (ops.push(`get ${id}`), done(undefined)),
    put: (_value: unknown, id: string) => (ops.push(`put ${id}`), done()),
    delete: (id: string) => (ops.push(`delete ${id}`), done()),
  };
  const db = {
    objectStoreNames: { contains: () => true },
    transaction: () => ({ objectStore: () => store }),
    close: () => {},
  };
  vi.stubGlobal("indexedDB", { open: () => done(db) });
  return ops;
}

async function freshStore() {
  vi.resetModules();
  return import("./tokenStore");
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  sessionStorage.clear();
  localStorage.clear();
});

describe("the admin session", () => {
  test("is kept for this tab only, never in IndexedDB or localStorage that other Pages sites share", async () => {
    vi.stubEnv("VITE_PREVIEW", "");
    const ops = recordingIndexedDb();
    const { saveAdminToken } = await freshStore();

    await saveAdminToken("sess-1");

    expect(ops.filter((op) => op.startsWith("put"))).toEqual([]);
    expect(JSON.stringify({ ...localStorage })).not.toContain("sess-1");
    const { loadAdminToken } = await freshStore();
    expect(await loadAdminToken(), "a reload of the tab keeps it").toBe("sess-1");
  });

  test("erases the copy older builds left in IndexedDB", async () => {
    vi.stubEnv("VITE_PREVIEW", "");
    const ops = recordingIndexedDb();
    const { loadAdminToken } = await freshStore();

    await loadAdminToken();

    expect(ops).toContain("delete admin-blob");
  });

  test("is gone once cleared", async () => {
    vi.stubEnv("VITE_PREVIEW", "");
    recordingIndexedDb();
    const { saveAdminToken, clearAdminToken, loadAdminToken } = await freshStore();

    await saveAdminToken("sess-1");
    await clearAdminToken();

    expect(await loadAdminToken()).toBe("");
    expect(sessionStorage.length).toBe(0);
  });
});

describe("the admin device token", () => {
  test("is remembered per address, whatever its case", async () => {
    vi.stubEnv("VITE_PREVIEW", "");
    const { saveAdminDevice, loadAdminDevice } = await freshStore();

    await saveAdminDevice("Admin@Example.test", "dev-1");

    expect(await loadAdminDevice("admin@example.test")).toBe("dev-1");
    expect(await loadAdminDevice("other@example.test")).toBe("");
  });

  test("names the address only by a hash, since every Pages site on the origin reads localStorage", async () => {
    vi.stubEnv("VITE_PREVIEW", "");
    const { saveAdminDevice } = await freshStore();

    await saveAdminDevice("admin@example.test", "dev-1");

    const stored = Object.keys(localStorage).map((k) => `${k}=${localStorage.getItem(k)}`).join("\n");
    expect(stored).toContain("dev-1");
    expect(stored).not.toMatch(/@|example/);
  });

  test("drops entries an earlier build stored under the plain address", async () => {
    vi.stubEnv("VITE_PREVIEW", "");
    localStorage.setItem("voice-lab.admin-device", JSON.stringify({ "old@example.test": "dev-0" }));
    const { saveAdminDevice } = await freshStore();

    await saveAdminDevice("admin@example.test", "dev-1");

    const saved = JSON.parse(localStorage.getItem("voice-lab.admin-device") ?? "{}");
    expect(Object.keys(saved)).toHaveLength(1);
    expect(Object.keys(saved)[0]).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("a preview build", () => {
  test("keeps the interview key for the page without writing it to the shared origin", async () => {
    vi.stubEnv("VITE_PREVIEW", "1");
    const open = stubIndexedDb();
    const { saveToken, loadToken } = await freshStore();

    await saveToken("vibe_preview");

    expect(await loadToken()).toBe("vibe_preview");
    expect(open).not.toHaveBeenCalled();
  });

  test("never reads a key another page left in the shared database", async () => {
    vi.stubEnv("VITE_PREVIEW", "1");
    const open = stubIndexedDb();
    const { loadToken } = await freshStore();

    expect(await loadToken()).toBe("");
    expect(open).not.toHaveBeenCalled();
  });

  test("forgets the key once it is cleared", async () => {
    vi.stubEnv("VITE_PREVIEW", "1");
    stubIndexedDb();
    const { saveToken, loadToken, clearToken } = await freshStore();

    await saveToken("vibe_preview");
    await clearToken();

    expect(await loadToken()).toBe("");
  });
});

describe("the published build", () => {
  test("keeps the key in IndexedDB, so it survives a reload", async () => {
    vi.stubEnv("VITE_PREVIEW", "");
    const open = stubIndexedDb();
    const { loadToken } = await freshStore();

    await loadToken();

    expect(open).toHaveBeenCalled();
  });
});
