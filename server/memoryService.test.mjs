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
              "Name is Leo Petrov",
              "Живет на улица Ленина, дом 5, кв. 12",
              "Живет на улице Ленина, дом 5",
              "Ходит в школа № 15",
              "Ходит в школу № 15",
              "Учится в школе 15",
              "Фамилия Петров",
              "Зовут Лео Петров",
              "Name is Лев Петров",
              "Lives at 123 North Maple Street",
              "Lives at 42 Oak Way",
              "Phone number +1 555-123-4567",
              "Goes to Oakwood School",
              "Attends St. Mary's Academy",
              "Likes school",
              "Любит рисовать динозавров",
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
    expect(res.addedFacts.map((f) => f.text)).toEqual([
      "Name is Leo",
      "Likes school",
      "Любит рисовать динозавров",
      "Loves drawing dinosaurs",
    ]);
    const onDisk = JSON.parse(readFileSync(file, "utf8"));
    expect(onDisk.facts).toHaveLength(4);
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

  test("positive yes confirms ambiguous delete while casual okay/partial negation avoids bulk wipe", async () => {
    const file = makeTempFile();
    const store = createFileFactStore(file);
    const { addedFacts } = await store.addMany(["Likes drawing robots", "Likes drawing dinosaurs"]);
    const [robots, dinos] = addedFacts;

    const llmCalls = [];
    const service = createMemoryService({
      store,
      llm: {
        async analyzeUtterance(input) {
          llmCalls.push(input);
          if (/robots/i.test(input.text) && /dinosaurs/i.test(input.text) && /not\s+the\s+robots/i.test(input.text)) {
            return { ok: true, add: [], deleteIds: [dinos.id], deleteAmbiguous: [] };
          }
          return { ok: true, add: [], deleteIds: [], deleteAmbiguous: [] };
        },
      },
    });

    // Casual sentences or bare fillers ("ok", "okay", "sure", "Okay, tell me...") must not wipe ambiguous candidates.
    for (const phrase of ["ok", "okay", "sure", "Okay, tell me a story about space"]) {
      const casual = await service.processUtterance({
        text: phrase,
        pendingDeleteIds: [robots.id, dinos.id],
      });
      expect(casual.status).toBe("noop");
      expect(await store.list()).toHaveLength(2);
    }

    // Russian negations must cancel pending deletion without calling LLM.
    for (const cancelPhrase of ["нет", "не удаляй"]) {
      const cancelled = await service.processUtterance({
        text: cancelPhrase,
        pendingDeleteIds: [robots.id, dinos.id],
      });
      expect(cancelled.status).toBe("noop");
      expect(await store.list()).toHaveLength(2);
    }
    expect(llmCalls).toHaveLength(2);

    // Partial disambiguation "Delete the dinosaurs one, not the robots one" forwards pendingDeleteIds to LLM.
    const partial = await service.processUtterance({
      text: "Delete the dinosaurs one, not the robots one",
      pendingDeleteIds: [robots.id, dinos.id],
    });
    expect(llmCalls[2].pendingDeleteIds).toEqual([robots.id, dinos.id]);
    expect(partial.status).toBe("deleted");
    expect(partial.deletedIds).toEqual([dinos.id]);
    expect((await store.list()).map((f) => f.id)).toEqual([robots.id]);

    // Explicit affirmative "yes" deletes remaining pending candidate(s).
    const confirmed = await service.processUtterance({
      text: "yes",
      pendingDeleteIds: [robots.id],
    });
    expect(confirmed.status).toBe("deleted");
    expect(confirmed.deletedIds).toEqual([robots.id]);
    expect(await store.list()).toEqual([]);
  });

  test("never resurrects a fact deleted via ?parent while LLM extraction is in flight", async () => {
    const file = makeTempFile();
    const store = createFileFactStore(file);
    const { addedFacts } = await store.addMany(["Name is Leo"]);
    const [leo] = addedFacts;

    const service = createMemoryService({
      store,
      llm: {
        async analyzeUtterance() {
          // Simulate concurrent parent deletion during in-flight LLM call.
          await store.deleteIds([leo.id]);
          return { ok: true, add: [], deleteIds: [], deleteAmbiguous: [] };
        },
      },
    });

    const res = await service.processUtterance({ text: "Today was fun" });
    expect(res.status).toBe("noop");
    expect(res.facts).toEqual([]);
    expect(await store.list()).toEqual([]);
  });
});
