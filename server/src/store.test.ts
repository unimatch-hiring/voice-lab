import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openStore } from "./store.ts";

const texts = (facts: { text: string }[]) => facts.map((f) => f.text);

test("new facts start at priority 1, not core, and the newest comes first", () => {
  const store = openStore(":memory:");
  store.addFacts("mia", ["Likes dinosaurs", "Has a cat named Biscuit"]);
  store.addFacts("mia", ["Is seven years old"]);

  const facts = store.listFacts("mia");
  assert.deepEqual(texts(facts), ["Is seven years old", "Has a cat named Biscuit", "Likes dinosaurs"]);
  assert.ok(facts.every((f) => f.priority === 1 && f.core === false));
  assert.ok(facts.every((f) => typeof f.id === "number" && !Number.isNaN(Date.parse(f.createdAt))));
});

test("a fact can be saved as core", () => {
  const store = openStore(":memory:");
  const added = store.addFacts("mia", [{ text: "Is called Mia", core: true }, { text: "Likes owls" }]);
  assert.deepEqual(added.map((f) => [f.text, f.core]), [["Is called Mia", true], ["Likes owls", false]]);
});

test("priority goes up and down by any amount, and the list follows it", () => {
  const store = openStore(":memory:");
  const [owls, sea] = store.addFacts("mia", ["Likes owls", "Likes the sea"]);

  assert.equal(store.changePriority("mia", owls.id, 2)?.priority, 3);
  assert.deepEqual(texts(store.listFacts("mia")), ["Likes owls", "Likes the sea"]);
  assert.equal(store.changePriority("mia", owls.id, -5)?.priority, -2, "below zero is allowed");
  assert.deepEqual(texts(store.listFacts("mia")), ["Likes the sea", "Likes owls"]);
  assert.equal(store.changePriority("leo", sea.id, 1), null, "only for the child it belongs to");
  assert.equal(store.listFacts("mia")[0].priority, 1);
});

test("a database from before priorities gets them, at 1 and not core", () => {
  const path = join(mkdtempSync(join(tmpdir(), "memory-")), "old.db");
  const old = new DatabaseSync(path);
  old.exec(`CREATE TABLE facts (id INTEGER PRIMARY KEY, child_id TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL);
    INSERT INTO facts (child_id, text, created_at) VALUES ('mia', 'Likes owls', '2026-01-01T00:00:00.000Z');`);
  old.close();

  const store = openStore(path);
  assert.deepEqual(
    store.listFacts("mia").map(({ text, priority, core }) => ({ text, priority, core })),
    [{ text: "Likes owls", priority: 1, core: false }],
  );
  store.close();
  openStore(path).close();
});

test("a fact already known, in any case or spacing, is not saved again", () => {
  const store = openStore(":memory:");
  store.addFacts("mia", ["Likes dinosaurs"]);

  const added = store.addFacts("mia", ["  likes   DINOSAURS ", "Likes pizza", "likes pizza", "", "   "]);

  assert.deepEqual(texts(added), ["Likes pizza"], "only what was new is reported");
  assert.deepEqual(texts(store.listFacts("mia")), ["Likes pizza", "Likes dinosaurs"]);
});

test("saved text is trimmed", () => {
  const store = openStore(":memory:");
  store.addFacts("mia", ["  Likes   the   sea  "]);
  assert.deepEqual(texts(store.listFacts("mia")), ["Likes the sea"]);
});

test("one child's facts are not another's", () => {
  const store = openStore(":memory:");
  store.addFacts("mia", ["Likes dinosaurs"]);

  assert.deepEqual(store.listFacts("leo"), []);
  assert.deepEqual(texts(store.addFacts("leo", ["Likes dinosaurs"])), ["Likes dinosaurs"], "dedupe is per child");
});

test("a fact is removed only for the child it belongs to", () => {
  const store = openStore(":memory:");
  const [fact] = store.addFacts("mia", ["Likes dinosaurs"]);

  assert.equal(store.removeFact("leo", fact.id), false);
  assert.deepEqual(texts(store.listFacts("mia")), ["Likes dinosaurs"]);
  assert.equal(store.removeFact("mia", fact.id), true);
  assert.deepEqual(store.listFacts("mia"), []);
  assert.equal(store.removeFact("mia", fact.id), false);
});
