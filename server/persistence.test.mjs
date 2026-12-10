// @vitest-environment node
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createFileFactStore, createSqliteFactStore, INSPECT_PRAGMAS } from "./store.mjs";

const { afterEach, describe, test } = process.env.VITEST
  ? await import("vitest")
  : await import("node:test");

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const tempDirs = [];
const openStores = [];

function makeDbPath(name = "facts.db") {
  const dir = mkdtempSync(path.join(os.tmpdir(), "voice-lab-h1-"));
  tempDirs.push(dir);
  return { dir, dbPath: path.join(dir, name) };
}

function trackStore(store) {
  openStores.push(store);
  return store;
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

describe("H1 SQLite FactStore persistence, security, and migration", () => {
  test("configures WAL mode, PRAGMA secure_delete = ON, and restricted permissions", () => {
    assert.equal(createFileFactStore, createSqliteFactStore);
    const { dbPath } = makeDbPath();
    const store = trackStore(createSqliteFactStore(dbPath));

    const pragmas = store[INSPECT_PRAGMAS]();
    assert.equal(pragmas.journalMode, "wal");
    assert.equal(pragmas.secureDelete, 1);

    const reader = new DatabaseSync(dbPath);
    try {
      const diskMode = reader.prepare("PRAGMA journal_mode").get();
      assert.equal(diskMode.journal_mode, "wal");
    } finally {
      reader.close();
    }

    if (process.platform !== "win32") {
      const mode = statSync(dbPath).mode & 0o777;
      assert.equal(mode, 0o600);
    }

    const memStore = trackStore(createSqliteFactStore(":memory:"));
    assert.equal(memStore.ping(), true);
    assert.equal(memStore[INSPECT_PRAGMAS]().secureDelete, 1);
  });

  test("enforces UNIQUE COLLATE NOCASE, preserves oldest-first order, normalizes categories, and caps maxFacts", async () => {
    const { dbPath } = makeDbPath();
    const store = trackStore(createSqliteFactStore(dbPath, { maxFacts: 3 }));

    const first = await store.addMany([
      { text: "  Has   a   dog named Max ", category: "pets" },
      { text: "HAS A DOG NAMED MAX", category: "hobbies" },
      { text: "Plays chess", category: "Hobbies" },
      { text: "Mysterious preference", category: "unknown_cat" },
      "Plain string fact",
    ]);

    assert.equal(first.addedFacts.length, 3);
    assert.deepEqual(
      first.facts.map((f) => ({ text: f.text, category: f.category })),
      [
        { text: "Has a dog named Max", category: "pets" },
        { text: "Plays chess", category: "hobbies" },
        { text: "Mysterious preference", category: "general" },
      ],
    );

    const dupOnly = await store.addMany(["has a dog named max", "   "]);
    assert.deepEqual(dupOnly.addedFacts, []);
    assert.equal(dupOnly.facts.length, 3);

    const unbounded = trackStore(createSqliteFactStore(makeDbPath().dbPath));
    const mixed = await unbounded.addMany([
      "Plain string fact",
      { text: "Loves strawberries", category: "favorites" },
      { text: "Has a sister", category: "family" },
    ]);
    assert.deepEqual(
      mixed.facts.map((f) => f.category),
      ["general", "favorites", "family"],
    );
  });

  test("serializes concurrent operations, zeroes deleted secret bytes in .db/.wal, and persists across reopen", async () => {
    const { dbPath } = makeDbPath();
    const store = trackStore(createSqliteFactStore(dbPath));

    await Promise.all(
      Array.from({ length: 12 }, (_, i) => store.addMany([{ text: `Fact number ${i + 1}`, category: "hobbies" }])),
    );
    const all = await store.list();
    assert.equal(all.length, 12);

    const toDelete = all.slice(0, 6).map((f) => f.id);
    await Promise.all([
      store.deleteIds(toDelete.slice(0, 3)),
      store.deleteIds(toDelete.slice(3, 6)),
      store.addMany(["Fact number 13"]),
    ]);
    store.close();

    const reopened = trackStore(createSqliteFactStore(dbPath));
    const remaining = await reopened.list();
    assert.equal(remaining.length, 7);
    assert.deepEqual(
      remaining.map((f) => f.text),
      [
        "Fact number 7",
        "Fact number 8",
        "Fact number 9",
        "Fact number 10",
        "Fact number 11",
        "Fact number 12",
        "Fact number 13",
      ],
    );

    const secretText = "SecretDogName_Buster99";
    const keepText = "KeepFact_Astronaut42";
    const { addedFacts } = await reopened.addMany([
      { text: secretText, category: "pets" },
      { text: keepText, category: "hobbies" },
    ]);
    const secretFact = addedFacts.find((f) => f.text === secretText);
    assert.ok(secretFact);

    // Reopening checkpoints the WAL into the main .db file so we prove secure_delete zeroes .db pages too.
    reopened.close();
    assert.equal(readFileSync(dbPath).includes(secretText), true);

    const eraser = trackStore(createSqliteFactStore(dbPath));
    const delRes = await eraser.deleteIds([secretFact.id]);
    assert.deepEqual(delRes.deletedIds, [secretFact.id]);
    assert.equal(readFileSync(dbPath).includes(secretText), false);
    if (existsSync(`${dbPath}-wal`)) {
      assert.equal(readFileSync(`${dbPath}-wal`).includes(secretText), false);
    }

    eraser.close();
    assert.equal(readFileSync(dbPath).includes(secretText), false);
    assert.equal(readFileSync(dbPath).includes(keepText), true);

    const clearer = trackStore(createSqliteFactStore(dbPath));
    await clearer.clear();
    assert.equal(readFileSync(dbPath).includes(keepText), false);
    clearer.close();
    assert.equal(readFileSync(dbPath).includes(keepText), false);
  });

  test("imports legacy facts.json once, renames to facts.json.migrated, ignores corrupt JSON, and never resurrects deleted facts", async () => {
    const { dir, dbPath } = makeDbPath();
    const legacyPath = path.join(dir, "facts.json");
    writeFileSync(
      legacyPath,
      JSON.stringify({
        facts: [
          { id: "leg-1", text: "  Likes   painting ", createdAt: "2026-10-01T10:00:00Z" },
          { id: "leg-2", text: "likes painting", createdAt: "2026-10-01T10:01:00Z" },
          { id: "leg-3", text: "Favorite color is teal", category: "favorites", createdAt: "2026-10-01T10:02:00Z" },
          { id: "leg-4", text: "Broken category row", category: "nonsense", createdAt: "2026-10-01T10:03:00Z" },
          { id: "", text: "Invalid empty id", createdAt: "2026-10-01T10:04:00Z" },
        ],
      }),
      "utf8",
    );

    const store1 = trackStore(createSqliteFactStore(dbPath, { maxFacts: 2 }));
    const imported = await store1.list();
    assert.deepEqual(imported, [
      { id: "leg-1", text: "Likes painting", category: "general", createdAt: "2026-10-01T10:00:00Z" },
      { id: "leg-3", text: "Favorite color is teal", category: "favorites", createdAt: "2026-10-01T10:02:00Z" },
    ]);
    assert.equal(existsSync(legacyPath), false);
    assert.equal(existsSync(`${legacyPath}.migrated`), true);

    await store1.clear();
    store1.close();

    const store2 = trackStore(createSqliteFactStore(dbPath));
    assert.deepEqual(await store2.list(), []);
    store2.close();

    // Non-empty DB never imports a newly placed facts.json.
    const { dir: dirNonEmpty, dbPath: dbNonEmpty } = makeDbPath();
    const nonEmptyStore = trackStore(createSqliteFactStore(dbNonEmpty));
    await nonEmptyStore.addMany(["Already stored"]);
    nonEmptyStore.close();

    const lateLegacy = path.join(dirNonEmpty, "facts.json");
    writeFileSync(
      lateLegacy,
      JSON.stringify({ facts: [{ id: "late-1", text: "Should not import", createdAt: "2026-10-01T10:00:00Z" }] }),
      "utf8",
    );
    const nonEmptyReopened = trackStore(createSqliteFactStore(dbNonEmpty));
    assert.deepEqual(
      (await nonEmptyReopened.list()).map((f) => f.text),
      ["Already stored"],
    );

    // Corrupt legacy JSON is ignored without crashing startup.
    const { dir: dirCorrupt, dbPath: dbCorrupt } = makeDbPath();
    writeFileSync(path.join(dirCorrupt, "facts.json"), "{corrupt-json", "utf8");
    const corruptStore = trackStore(createSqliteFactStore(dbCorrupt));
    assert.deepEqual(await corruptStore.list(), []);
  });

  test("increments erasureEpoch only on clear() and non-empty deleteIds(), and persists across restarts", async () => {
    const { dbPath } = makeDbPath();
    const store = trackStore(createSqliteFactStore(dbPath));

    assert.equal(await store.erasureEpoch(), 0);
    const { addedFacts } = await store.addMany(["Alpha", "Beta"]);
    assert.equal(await store.erasureEpoch(), 0);

    await store.deleteIds([]);
    await store.deleteIds(["nonexistent"]);
    assert.equal(await store.erasureEpoch(), 0);

    await store.deleteIds([addedFacts[0].id]);
    assert.equal(await store.erasureEpoch(), 1);

    await store.deleteIds([addedFacts[0].id]);
    assert.equal(await store.erasureEpoch(), 1);

    await store.clear();
    assert.equal(await store.erasureEpoch(), 2);

    await store.clear();
    assert.equal(await store.erasureEpoch(), 3);
    store.close();

    const reopened = trackStore(createSqliteFactStore(dbPath));
    assert.equal(await reopened.erasureEpoch(), 3);
  });

  test("ping() succeeds while open, throws after close(), and store never logs plaintext secrets", async () => {
    const { dbPath } = makeDbPath();
    const store = trackStore(createSqliteFactStore(dbPath));
    const secret = "SecretChildFact_Zelda99";

    const origLog = console.log;
    const origWarn = console.warn;
    const origError = console.error;
    const logged = [];
    console.log = (...args) => logged.push(args.join(" "));
    console.warn = (...args) => logged.push(args.join(" "));
    console.error = (...args) => logged.push(args.join(" "));

    try {
      assert.equal(store.ping(), true);
      const { addedFacts } = await store.addMany([{ text: secret, category: "general" }]);
      await store.deleteIds([addedFacts[0].id]);
      await store.clear();
      store.close();
      store.close();

      assert.throws(() => store.ping(), /closed/i);
      await assert.rejects(() => store.list(), /closed/i);
      assert.equal(logged.join("\n").includes(secret), false);
    } finally {
      console.log = origLog;
      console.warn = origWarn;
      console.error = origError;
    }
  });

  test(".gitignore ignores server/data/*.db* and SQLite sidecar files", () => {
    const gitignore = readFileSync(path.join(REPO_ROOT, ".gitignore"), "utf8");
    const lines = gitignore.split(/\r?\n/).map((line) => line.trim());
    assert.equal(lines.includes("server/data/*.db*"), true);

    if (existsSync(path.join(REPO_ROOT, ".git"))) {
      for (const sample of ["server/data/facts.db", "server/data/facts.db-wal", "server/data/facts.db-shm"]) {
        execFileSync("git", ["check-ignore", "-q", sample], { cwd: REPO_ROOT });
      }
    }
  });
});
