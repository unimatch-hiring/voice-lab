import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { createMemoryServer } from "./index.mjs";
import { createFileFactStore } from "./store.mjs";

const tempDirs = [];

function makeStore() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "voice-lab-tg1-"));
  tempDirs.push(dir);
  const file = path.join(dir, "facts.json");
  return { file, store: createFileFactStore(file) };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe("TG-1 persistence queue, concurrency, and zero plaintext logging", () => {
  test("serializes concurrent adds and deletes without losing updates or corrupting JSON", async () => {
    const { file, store } = makeStore();
    const adds = Array.from({ length: 12 }, (_, i) => store.addMany([`Fact number ${i + 1}`]));
    await Promise.all(adds);

    const all = await store.list();
    expect(all).toHaveLength(12);

    const toDelete = all.slice(0, 6).map((f) => f.id);
    await Promise.all([
      store.deleteIds(toDelete.slice(0, 3)),
      store.deleteIds(toDelete.slice(3, 6)),
      store.addMany(["Fact number 13"]),
    ]);

    const reloaded = createFileFactStore(file);
    const remaining = await reloaded.list();
    expect(remaining).toHaveLength(7);
    const raw = readFileSync(file, "utf8");
    for (const id of toDelete) expect(raw).not.toContain(id);
  });

  test("server error logs never emit plaintext fact text or tokens", async () => {
    const { store } = makeStore();
    const secretUtterance = "SecretChildName_Zelda99";
    const secretToken = "vibe_super_secret_token_999";
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const server = createMemoryServer({
        store,
        llm: {
          async analyzeUtterance() {
            throw new Error(`boom ${secretUtterance}`);
          },
        },
      });
      await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
      const { port } = server.address();

      const res = await fetch(`http://127.0.0.1:${port}/api/memory/utterance`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-vibe-token": secretToken },
        body: JSON.stringify({ text: secretUtterance }),
      });
      expect(res.status).toBe(500);

      await new Promise((resolve) => server.close(resolve));
      const allLogs = [...logSpy.mock.calls, ...errSpy.mock.calls].flat().join("\n");
      expect(allLogs).not.toContain(secretUtterance);
      expect(allLogs).not.toContain(secretToken);
    } finally {
      logSpy.mockRestore();
      errSpy.mockRestore();
    }
  });
});
