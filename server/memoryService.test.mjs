// @vitest-environment node
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { classifyFactCategory, createMemoryService, FACT_CATEGORIES } from "./memoryService.mjs";
import { createFileFactStore, createSqliteFactStore } from "./store.mjs";
import { createTextPolicy } from "./textPolicy.mjs";

const { afterEach, describe, test } = process.env.VITEST
  ? await import("vitest")
  : await import("node:test");

const tempDirs = [];
const openStores = [];

function makeTempDb(name = "facts.db") {
  const dir = mkdtempSync(path.join(os.tmpdir(), "voice-lab-mem-"));
  tempDirs.push(dir);
  return path.join(dir, name);
}

function trackStore(store) {
  openStores.push(store);
  return store;
}

function diskContains(dbPath, needle) {
  return [dbPath, `${dbPath}-wal`]
    .filter(existsSync)
    .some((file) => readFileSync(file).includes(needle));
}

afterEach(() => {
  while (openStores.length > 0) {
    try {
      openStores.pop().close();
    } catch {
      // Ignore already-closed test handles during cleanup.
    }
  }
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe("memoryService domain rules", () => {
  test("skips short (<4 non-whitespace) and RU/EN filler utterances without invoking LLM", async () => {
    const store = trackStore(createSqliteFactStore(makeTempDb()));
    let llmCallCount = 0;
    const service = createMemoryService({
      store,
      llm: {
        async analyzeUtterance() {
          llmCallCount += 1;
          return { ok: true, add: ["Should not run"], deleteIds: [], deleteAmbiguous: [] };
        },
      },
    });

    for (const skip of ["", "   ", "a b", "123", "ok", "okay", "привет!", "ладно", "спасибо", "thanks!"]) {
      const res = await service.processUtterance({ text: skip });
      assert.equal(res.status, "noop");
    }
    assert.equal(llmCallCount, 0);
  });

  test("filters RU/EN boundary PII while keeping safe child facts and persisting via SQLite", async () => {
    const dbPath = makeTempDb();
    const store = trackStore(createFileFactStore(dbPath));
    const service = createMemoryService({
      store,
      llm: {
        async analyzeUtterance() {
          return {
            ok: true,
            add: [
              "ab",
              "x".repeat(161),
              "Name is Leo",
              "Name is Leo Petrov",
              "Name is Лев Петров",
              "Email is kid@example.com",
              "Phone +7 999 123-45-67",
              "Phone number +1 555-123-4567",
              "Lives at 123 North Maple Street",
              "Lives at 42 Oak Way",
              "Lives in Apt 4",
              "Живет на улица Ленина, дом 5, кв. 12",
              "Живет на улице Ленина",
              "Живет на проспекте Мира дом 5",
              "Живет в квартире 12",
              "Ходит в школа № 15",
              "Ходит в школу № 15",
              "Учится в школе 15",
              "Учится в гимназии № 3",
              "Фамилия Петров",
              "Зовут Лео Петров",
              "Goes to Oakwood School",
              "Attends St. Mary's Academy",
              "Likes school",
              "Likes Sesame Street",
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
    assert.equal(res.status, "updated");
    assert.deepEqual(
      res.addedFacts.map((f) => f.text),
      [
        "Name is Leo",
        "Likes school",
        "Likes Sesame Street",
        "Любит рисовать динозавров",
        "Loves drawing dinosaurs",
      ],
    );
    assert.equal((await store.list()).length, 5);
    for (const pii of ["kid@example.com", "123-45-67", "Maple Street", "Oak Way", "Ленина", "Петров", "Oakwood"]) {
      assert.equal(diskContains(dbPath, pii), false);
    }
  });

  test("classifies facts deterministically into all 5 categories without extra LLM calls", async () => {
    assert.deepEqual([...FACT_CATEGORIES], ["pets", "hobbies", "family", "favorites", "general"]);
    assert.equal(classifyFactCategory("Has a dog named Max"), "pets");
    assert.equal(classifyFactCategory("Есть кот Барсик"), "pets");
    assert.equal(classifyFactCategory("Loves drawing dinosaurs"), "hobbies");
    assert.equal(classifyFactCategory("Играет на скрипке"), "hobbies");
    assert.equal(classifyFactCategory("Has a younger sister"), "family");
    assert.equal(classifyFactCategory("Есть старший брат"), "family");
    assert.equal(classifyFactCategory("Favorite color is teal"), "favorites");
    assert.equal(classifyFactCategory("Любимая еда пицца"), "favorites");
    assert.equal(classifyFactCategory("Name is Leo"), "general");
    assert.equal(classifyFactCategory("Likes Sesame Street"), "general");
    assert.equal(classifyFactCategory(""), "general");

    const store = trackStore(createSqliteFactStore(makeTempDb()));
    const service = createMemoryService({
      store,
      llm: {
        async analyzeUtterance() {
          return {
            ok: true,
            add: [
              "Has a dog named Max",
              "Любит рисовать динозавров",
              "Есть старший брат",
              "Loves strawberries",
              "Name is Leo",
            ],
            deleteIds: [],
            deleteAmbiguous: [],
          };
        },
      },
    });

    const res = await service.processUtterance({ text: "Tell you all about me and Max" });
    assert.equal(res.status, "updated");
    assert.deepEqual(
      res.addedFacts.map((f) => [f.text, f.category]),
      [
        ["Has a dog named Max", "pets"],
        ["Любит рисовать динозавров", "hobbies"],
        ["Есть старший брат", "family"],
        ["Loves strawberries", "favorites"],
        ["Name is Leo", "general"],
      ],
    );
  });

  test("exact single voice delete erases physically on disk; ambiguous waits for confirmation", async () => {
    const dbPath = makeTempDb();
    const store = trackStore(createSqliteFactStore(dbPath));
    const { addedFacts } = await store.addMany([
      "Likes drawing robots",
      "Likes drawing dinosaurs",
      "Has a dog named SecretBusterMax",
    ]);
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
    assert.equal(amb.status, "ambiguous");
    assert.deepEqual(
      amb.ambiguousCandidates.map((f) => f.id),
      [robots.id, dinos.id],
    );
    assert.equal((await store.list()).length, 3);

    const cancelled = await service.processUtterance({
      text: "No, keep them",
      pendingDeleteIds: [robots.id, dinos.id],
    });
    assert.equal(cancelled.status, "noop");
    assert.equal((await store.list()).length, 3);

    nextResult = { ok: true, add: [], deleteIds: [dog.id], deleteAmbiguous: [] };
    const exact = await service.processUtterance({ text: "Forget that I have a dog named SecretBusterMax" });
    assert.equal(exact.status, "deleted");
    assert.deepEqual(exact.deletedIds, [dog.id]);

    assert.equal(diskContains(dbPath, "SecretBusterMax"), false);
    assert.equal(diskContains(dbPath, dog.id), false);
  });

  test("handles inflected RU/EN ambiguous confirm, cancel, mixed negation conflict, fillers, and partial clarification", async () => {
    const store = trackStore(createSqliteFactStore(makeTempDb()));
    const { addedFacts } = await store.addMany([
      "Любит рисовать роботов",
      "Любит рисовать динозавров",
      "Играет в шахматы",
    ]);
    const [robots, dinos, chess] = addedFacts;

    const llmCalls = [];
    const service = createMemoryService({
      store,
      llm: {
        async analyzeUtterance(input) {
          llmCalls.push(input);
          if (/забудь/iu.test(input.text)) {
            return { ok: true, add: [], deleteIds: [], deleteAmbiguous: [robots.id, dinos.id] };
          }
          if (/dinosaurs/i.test(input.text) && /not\s+the\s+robots/i.test(input.text)) {
            return { ok: true, add: [], deleteIds: [dinos.id], deleteAmbiguous: [] };
          }
          // Hostile fallback if a mixed negation ("да, не удаляй") ever leaked to LLM.
          if (/не\s+удаляй|do\s+not\s+delete/iu.test(input.text)) {
            return { ok: true, add: [], deleteIds: [robots.id], deleteAmbiguous: [] };
          }
          return { ok: true, add: [], deleteIds: [], deleteAmbiguous: [] };
        },
      },
    });

    // Russian ambiguous prompt stores zero deletions until confirmed.
    const ruAmb = await service.processUtterance({ text: "Забудь про мои рисунки" });
    assert.equal(ruAmb.status, "ambiguous");
    assert.deepEqual(
      ruAmb.ambiguousCandidates.map((f) => f.id),
      [robots.id, dinos.id],
    );
    assert.equal((await store.list()).length, 3);

    // Casual sentences or bare fillers must not wipe ambiguous candidates.
    for (const phrase of ["ok", "okay", "sure", "ладно", "Okay, tell me a story about space", "Ладно, расскажи сказку"]) {
      const casual = await service.processUtterance({
        text: phrase,
        pendingDeleteIds: [robots.id, dinos.id],
      });
      assert.equal(casual.status, "noop");
      assert.equal((await store.list()).length, 3);
    }

    // Negations and mixed-negation conflicts must cancel without invoking LLM or deleting.
    const callsBeforeCancel = llmCalls.length;
    for (const cancelPhrase of ["нет", "нет, не надо", "не удаляй", "да, не удаляй", "yes, do not delete"]) {
      const cancelled = await service.processUtterance({
        text: cancelPhrase,
        pendingDeleteIds: [robots.id, dinos.id],
      });
      assert.equal(cancelled.status, "noop");
      assert.equal((await store.list()).length, 3);
    }
    assert.equal(llmCalls.length, callsBeforeCancel);

    // Partial disambiguation forwards pendingDeleteIds to LLM.
    const partial = await service.processUtterance({
      text: "Delete the dinosaurs one, not the robots one",
      pendingDeleteIds: [robots.id, dinos.id],
    });
    assert.deepEqual(llmCalls.at(-1).pendingDeleteIds, [robots.id, dinos.id]);
    assert.equal(partial.status, "deleted");
    assert.deepEqual(partial.deletedIds, [dinos.id]);
    assert.deepEqual(
      (await store.list()).map((f) => f.id),
      [robots.id, chess.id],
    );

    // Inflected RU affirmative ("да, удали оба") confirms pending without LLM.
    const callsBeforeConfirm = llmCalls.length;
    const ruConfirmed = await service.processUtterance({
      text: "да, удали оба",
      pendingDeleteIds: [robots.id],
    });
    assert.equal(llmCalls.length, callsBeforeConfirm);
    assert.equal(ruConfirmed.status, "deleted");
    assert.deepEqual(ruConfirmed.deletedIds, [robots.id]);

    // Explicit EN "yes" deletes remaining candidate.
    const enConfirmed = await service.processUtterance({
      text: "yes",
      pendingDeleteIds: [chess.id],
    });
    assert.equal(enConfirmed.status, "deleted");
    assert.deepEqual(enConfirmed.deletedIds, [chess.id]);
    assert.deepEqual(await store.list(), []);
  });

  test("fails open with llm_unavailable on 429, 500, malformed JSON, and timeout", async () => {
    const store = trackStore(createSqliteFactStore(makeTempDb()));
    await store.addMany(["Name is Leo"]);

    let currentReason = "upstream_429";
    const service = createMemoryService({
      store,
      llm: {
        async analyzeUtterance() {
          return { ok: false, reason: currentReason, add: [], deleteIds: [], deleteAmbiguous: [] };
        },
      },
    });

    for (const reason of ["upstream_429", "upstream_500", "invalid_json", "timeout"]) {
      currentReason = reason;
      const res = await service.processUtterance({ text: "I also like space rockets" });
      assert.equal(res.status, "llm_unavailable");
      assert.deepEqual(res.deletedIds, []);
      assert.deepEqual(res.addedFacts, []);
      assert.deepEqual(
        res.facts.map((f) => f.text),
        ["Name is Leo"],
      );
    }
  });

  test("erasureEpoch race guard discards stale post-LLM add/delete after clear() or non-empty deleteIds()", async () => {
    // 1. Concurrent clear() during in-flight LLM call must discard stale add facts & stale deleteIds.
    const storeClear = trackStore(createSqliteFactStore(makeTempDb()));
    const { addedFacts: seededClear } = await storeClear.addMany(["Name is Leo"]);
    const svcClear = createMemoryService({
      store: storeClear,
      llm: {
        async analyzeUtterance() {
          await storeClear.clear();
          return {
            ok: true,
            add: ["Has a cat named Mochi"],
            deleteIds: [seededClear[0].id],
            deleteAmbiguous: [],
          };
        },
      },
    });
    const clearRace = await svcClear.processUtterance({ text: "I have a cat named Mochi" });
    assert.equal(clearRace.status, "noop");
    assert.deepEqual(clearRace.addedFacts, []);
    assert.deepEqual(clearRace.deletedIds, []);
    assert.deepEqual(clearRace.facts, []);
    assert.deepEqual(await storeClear.list(), []);

    // 2. Concurrent non-empty deleteIds([id]) during LLM call increments epoch -> stale add rejected.
    const storeDel = trackStore(createSqliteFactStore(makeTempDb()));
    const { addedFacts: seededDel } = await storeDel.addMany(["Name is Leo", "Plays violin"]);
    const [leo, violin] = seededDel;
    const svcDel = createMemoryService({
      store: storeDel,
      llm: {
        async analyzeUtterance() {
          await storeDel.deleteIds([leo.id]);
          return {
            ok: true,
            add: ["Has a cat named Mochi"],
            deleteIds: [leo.id],
            deleteAmbiguous: [],
          };
        },
      },
    });
    const delRace = await svcDel.processUtterance({ text: "I have a cat named Mochi" });
    assert.equal(delRace.status, "noop");
    assert.deepEqual(delRace.addedFacts, []);
    assert.deepEqual(
      (await storeDel.list()).map((f) => f.id),
      [violin.id],
    );

    // 3. Concurrent deleteIds(["missing"]) does NOT increment erasureEpoch -> valid add still succeeds.
    const epochBefore = await storeDel.erasureEpoch();
    const svcMissing = createMemoryService({
      store: storeDel,
      llm: {
        async analyzeUtterance() {
          await storeDel.deleteIds(["missing-id"]);
          return { ok: true, add: ["Has a cat named Mochi"], deleteIds: [], deleteAmbiguous: [] };
        },
      },
    });
    const missingRace = await svcMissing.processUtterance({ text: "I have a cat named Mochi" });
    assert.equal(await storeDel.erasureEpoch(), epochBefore);
    assert.equal(missingRace.status, "updated");
    assert.equal(missingRace.addedFacts[0].text, "Has a cat named Mochi");
    assert.equal(missingRace.addedFacts[0].category, "pets");
  });

  test("checkHealth() delegates to store.ping() and rejects when SQLite store is closed", async () => {
    const store = trackStore(createSqliteFactStore(makeTempDb()));
    const service = createMemoryService({
      store,
      llm: { async analyzeUtterance() { return { ok: true, add: [], deleteIds: [], deleteAmbiguous: [] }; } },
    });

    assert.equal(await service.checkHealth(), true);
    store.close();
    await assert.rejects(() => service.checkHealth(), /closed/i);
  });

  test("handles confirmPending overrides, stale pendingDeleteIds, and stores without erasureEpoch/ping", async () => {
    const rows = [];
    const minimalStore = {
      async list() { return [...rows]; },
      async addMany(items) {
        const added = items.map((item, i) => ({
          id: `m-${rows.length + i + 1}`,
          text: typeof item === "string" ? item : item.text,
          category: typeof item === "string" ? "general" : item.category,
          createdAt: "2026-12-10T10:00:00Z",
        }));
        rows.push(...added);
        return { addedFacts: added, facts: [...rows] };
      },
      async deleteIds(ids) {
        const set = new Set(ids);
        const deletedIds = rows.filter((r) => set.has(r.id)).map((r) => r.id);
        for (let i = rows.length - 1; i >= 0; i -= 1) {
          if (set.has(rows[i].id)) rows.splice(i, 1);
        }
        return { deletedIds, facts: [...rows] };
      },
      async clear() {
        const deletedIds = rows.map((r) => r.id);
        rows.length = 0;
        return { deletedIds, facts: [] };
      },
    };

    let llmCalls = 0;
    const service = createMemoryService({
      store: minimalStore,
      llm: {
        async analyzeUtterance() {
          llmCalls += 1;
          return { ok: true, add: ["Has a dog named Max"], deleteIds: [], deleteAmbiguous: [] };
        },
      },
    });

    assert.equal(await service.checkHealth(), true);
    const added = await service.processUtterance({ text: "I have a dog named Max" });
    assert.equal(added.status, "updated");
    assert.equal(added.addedFacts[0].category, "pets");
    const factId = added.addedFacts[0].id;

    // confirmPending: false cancels without calling LLM.
    const cancelOverride = await service.processUtterance({
      text: "anything",
      pendingDeleteIds: [factId],
      confirmPending: false,
    });
    assert.equal(cancelOverride.status, "noop");
    assert.equal(rows.length, 1);
    assert.equal(llmCalls, 1);

    // confirmPending: true confirms deletion without calling LLM.
    const confirmOverride = await service.processUtterance({
      text: "anything",
      pendingDeleteIds: [factId],
      confirmPending: true,
    });
    assert.equal(confirmOverride.status, "deleted");
    assert.deepEqual(confirmOverride.deletedIds, [factId]);
    assert.equal(rows.length, 0);

    // Already-deleted pendingDeleteIds + filler "yes" returns noop cleanly without calling LLM.
    const staleConfirm = await service.processUtterance({
      text: "yes",
      pendingDeleteIds: [factId],
    });
    assert.equal(staleConfirm.status, "noop");
    assert.equal(llmCalls, 1);
  });

  test("supports pluggable custom locale packs, multilingual LLM categories, and RU instrumental PII via TextPolicy", async () => {
    const store = trackStore(createSqliteFactStore(makeTempDb()));

    // 1. Custom German locale pack injected into createTextPolicy without touching memoryService.mjs.
    const deLocale = {
      code: "de",
      fillerPatterns: [/^(?:hallo|ok)[.!?]*$/iu],
      affirmativePatterns: [/^(?:ja|genau)[.!?]*$/iu],
      negativePatterns: [/(?<![\p{L}\p{N}_])(?:nein|nicht)(?![\p{L}\p{N}_])/iu],
      exactNegativePatterns: [/^(?:nein|nicht\s+löschen)[.!?]*$/iu],
      categoryPatterns: [
        ["pets", /(?<![\p{L}\p{N}_])hund(?![\p{L}\p{N}_])/iu],
      ],
      piiPatterns: [/(?<![\p{L}\p{N}_])\S*straße\b/iu],
    };

    const dePolicy = createTextPolicy({ locales: [deLocale] });
    const deService = createMemoryService({
      store,
      textPolicy: dePolicy,
      llm: {
        async analyzeUtterance({ text }) {
          if (text.includes("Straße")) {
            return { ok: true, add: [{ text: "Wohnt in der Hauptstraße 12", category: "general" }], deleteIds: [], deleteAmbiguous: [] };
          }
          return {
            ok: true,
            add: [
              "Hat einen Hund namens Bello",
              { text: "Tiene un gato llamado Toby", category: "pets" },
              { text: "Goes swimming", category: "not_a_real_cat" },
            ],
            deleteIds: [],
            deleteAmbiguous: [],
          };
        },
      },
    });

    const fillerRes = await deService.processUtterance({ text: "Hallo!" });
    assert.equal(fillerRes.status, "noop");

    const blockedPii = await deService.processUtterance({ text: "Ich wohne Haupt Straße 12" });
    assert.equal(blockedPii.status, "noop");

    const added = await deService.processUtterance({ text: "Ich habe einen Hund namens Bello" });
    assert.equal(added.status, "updated");
    assert.equal(added.addedFacts[0].category, "pets");
    assert.equal(added.addedFacts[1].category, "pets");
    assert.equal(added.addedFacts[2].category, "general");

    // 2. Pluggable German affirmative/negative rules resolve pendingDeleteIds with zero LLM calls.
    const dogId = added.addedFacts[0].id;
    const cancelDe = await deService.processUtterance({ text: "nein", pendingDeleteIds: [dogId] });
    assert.equal(cancelDe.status, "noop");
    assert.equal((await store.list()).length, 3);

    const confirmDe = await deService.processUtterance({ text: "ja", pendingDeleteIds: [dogId] });
    assert.equal(confirmDe.status, "deleted");
    assert.deepEqual(confirmDe.deletedIds, [dogId]);

    // 3. Default RU/EN policy rejects 2-char instrumental PII suffixes ("улицей", "проспектом").
    const defaultPolicy = createTextPolicy();
    assert.equal(defaultPolicy.isSafeFact("Живет рядом с улицей Мира"), false);
    assert.equal(defaultPolicy.isSafeFact("Гуляет рядом с проспектом Ленина"), false);
    assert.equal(defaultPolicy.isSafeFact("Мама работает рядом с переулком Тихим"), false);
  });
});
