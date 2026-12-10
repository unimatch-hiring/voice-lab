import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { createMemoryService } from "./memoryService.mjs";
import { createFileFactStore } from "./store.mjs";

const tempDirs = [];

function makeTempFile() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "voice-lab-mem-"));
  tempDirs.push(dir);
  return path.join(dir, "facts.json");
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe("memoryService domain rules", () => {
  test("skips short/filler utterances without invoking LLM", async () => {
    const store = createFileFactStore(makeTempFile());
    const analyzeUtterance = vi.fn();
    const service = createMemoryService({ store, llm: { analyzeUtterance } });

    const r1 = await service.processUtterance({ text: "ok" });
    const r2 = await service.processUtterance({ text: "привет!" });
    expect(r1.status).toBe("noop");
    expect(r2.status).toBe("noop");
    expect(analyzeUtterance).not.toHaveBeenCalled();
  });

  test("filters sensitive PII (address, phone, email, school) while keeping safe child facts", async () => {
    const file = makeTempFile();
    const store = createFileFactStore(file);
    const service = createMemoryService({
      store,
      llm: {
        async analyzeUtterance() {
          return {
            ok: true,
            add: [
              "Name is Leo",
              "Lives at 123 Maple Street",
              "Phone number 555-123-4567",
              "Goes to Lincoln Elementary School",
              "Loves drawing dinosaurs",
            ],
            deleteIds: [],
            deleteAmbiguous: [],
          };
        },
      },
    });

    const res = await service.processUtterance({ text: "My name is Leo and I love drawing dinosaurs" });
    expect(res.status).toBe("updated");
    expect(res.addedFacts.map((f) => f.text)).toEqual(["Name is Leo", "Loves drawing dinosaurs"]);
    const onDisk = JSON.parse(readFileSync(file, "utf8"));
    expect(onDisk.facts).toHaveLength(2);
  });

  test("exact single voice delete erases physically; ambiguous multi-match waits for confirmation", async () => {
    const file = makeTempFile();
    const store = createFileFactStore(file);
    const { addedFacts } = await store.addMany(["Likes drawing robots", "Likes drawing dinosaurs", "Has a dog named Max"]);
    const [robots, dinos, dog] = addedFacts;

    let nextResult = {
      ok: true,
      add: [],
      deleteIds: [],
      deleteAmbiguous: [robots.id, dinos.id],
    };
    const service = createMemoryService({
      store,
      llm: {
        async analyzeUtterance() {
          return nextResult;
        },
      },
    });

    const amb = await service.processUtterance({ text: "Forget what I like drawing" });
    expect(amb.status).toBe("ambiguous");
    expect(amb.ambiguousCandidates.map((f) => f.id)).toEqual([robots.id, dinos.id]);
    expect(await store.list()).toHaveLength(3);

    const cancelled = await service.processUtterance({
      text: "No, keep them",
      pendingDeleteIds: [robots.id, dinos.id],
    });
    expect(cancelled.status).toBe("noop");
    expect(await store.list()).toHaveLength(3);

    nextResult = { ok: true, add: [], deleteIds: [dog.id], deleteAmbiguous: [] };
    const exact = await service.processUtterance({ text: "Forget that I have a dog named Max" });
    expect(exact.status).toBe("deleted");
    expect(exact.deletedIds).toEqual([dog.id]);

    const rawDisk = readFileSync(file, "utf8");
    expect(rawDisk).not.toContain("Max");
    expect(rawDisk).not.toContain(dog.id);
  });

  test("fails open with llm_unavailable when Worker LLM returns error", async () => {
    const store = createFileFactStore(makeTempFile());
    await store.addMany(["Name is Leo"]);
    const service = createMemoryService({
      store,
      llm: { async analyzeUtterance() { return { ok: false, reason: "upstream_429", add: [], deleteIds: [], deleteAmbiguous: [] }; } },
    });

    const res = await service.processUtterance({ text: "I also like space rockets" });
    expect(res.status).toBe("llm_unavailable");
    expect(res.facts).toHaveLength(1);
  });
});
