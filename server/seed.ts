import type { IdGen, Kid, Parent } from "./contract.ts";
import type { Store } from "./store.ts";
import { hashPassword } from "./identity.ts";

/** Local testing only: a parent "test"/"test" and a kid with link token "test" and password "test". Idempotent. */
export function seedTestAccounts(store: Store, now: number, ids: IdGen): void {
  const data = store.read();
  let changed = false;
  let parent = data.parents.find((p) => p.email === "test");
  if (!parent) {
    const created: Parent = { id: ids(), email: "test", passwordHash: hashPassword("test"), createdAt: now };
    data.parents.push(created);
    parent = created;
    changed = true;
  }
  const seeded = data.kids.find((k) => k.parentId === parent.id && k.linkToken === "test");
  // The operator tests in Russian; a kid seeded before languages existed gets it too, once.
  if (seeded && seeded.profile.language === undefined) {
    seeded.profile.language = "ru";
    changed = true;
  }
  if (!seeded) {
    const kid: Kid = {
      id: ids(),
      parentId: parent.id,
      profile: {
        name: "Test Kid",
        age: 8,
        language: "ru",
        notes: "Seeded for quick testing",
        sentiment: { likes: ["dinosaurs", "drawing"], dislikes: [], sensitiveTopics: ["storms"] },
      },
      linkToken: "test",
      linkPasswordHash: hashPassword("test"),
      subInstructions: [],
      createdAt: now,
    };
    data.kids.push(kid);
    changed = true;
  }
  if (changed) store.write(data);
}
