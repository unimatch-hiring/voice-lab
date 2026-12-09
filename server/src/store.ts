import { DatabaseSync } from "node:sqlite";

export interface Fact {
  id: number;
  text: string;
  /** Higher goes into the agent's prompt first. Any integer; a new fact starts at 1. */
  priority: number;
  /** Name or age: always in the prompt, whatever the priority. */
  core: boolean;
  createdAt: string;
}

/** A plain string is a fact that is not core. */
export type NewFact = string | { text: string; core?: boolean };

export interface Store {
  /** Highest priority first; between equals, the newest first. */
  listFacts(childId: string): Fact[];
  /** Saves the facts that are new for this child and returns only those. */
  addFacts(childId: string, facts: NewFact[]): Fact[];
  /** False when this child has no fact with that id, including when another child does. */
  removeFact(childId: string, id: number): boolean;
  /** Adds `delta` to the priority; null when this child has no fact with that id. */
  changePriority(childId: string, id: number, delta: number): Fact | null;
  close(): void;
}

/** "Likes  Dinosaurs" and "likes dinosaurs" are the same fact said twice. */
const normalize = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();

const COLUMNS = "id, text, priority, core, created_at AS createdAt";

const toFact = (row: Record<string, unknown>): Fact => ({
  id: Number(row.id),
  text: String(row.text),
  priority: Number(row.priority),
  core: Number(row.core) === 1,
  createdAt: String(row.createdAt),
});

export function openStore(path: string): Store {
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS facts (
      id INTEGER PRIMARY KEY,
      child_id TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS facts_child ON facts (child_id, id);
  `);
  // Databases made before priorities existed get the columns; their facts start at 1, not core.
  const columns = new Set(db.prepare("PRAGMA table_info(facts)").all().map((c) => String(c.name)));
  if (!columns.has("priority")) db.exec("ALTER TABLE facts ADD COLUMN priority INTEGER NOT NULL DEFAULT 1");
  if (!columns.has("core")) db.exec("ALTER TABLE facts ADD COLUMN core INTEGER NOT NULL DEFAULT 0");

  const select = db.prepare(
    `SELECT ${COLUMNS} FROM facts WHERE child_id = ? ORDER BY priority DESC, id DESC`,
  );
  const insert = db.prepare(
    `INSERT INTO facts (child_id, text, core, created_at) VALUES (?, ?, ?, ?) RETURNING ${COLUMNS}`,
  );
  const remove = db.prepare("DELETE FROM facts WHERE child_id = ? AND id = ?");
  const bump = db.prepare(
    `UPDATE facts SET priority = priority + ? WHERE child_id = ? AND id = ? RETURNING ${COLUMNS}`,
  );

  const listFacts = (childId: string): Fact[] => select.all(childId).map(toFact);

  return {
    listFacts,

    addFacts(childId, facts) {
      const seen = new Set(listFacts(childId).map((f) => normalize(f.text)));
      const added: Fact[] = [];
      const createdAt = new Date().toISOString();

      db.exec("BEGIN");
      try {
        for (const fact of facts) {
          const { text: raw, core = false } = typeof fact === "string" ? { text: fact } : fact;
          const text = raw.trim().replace(/\s+/g, " ");
          const key = normalize(text);
          if (!key || seen.has(key)) continue;
          seen.add(key);
          added.push(toFact(insert.get(childId, text, core ? 1 : 0, createdAt)!));
        }
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
      return added;
    },

    removeFact: (childId, id) => Number(remove.run(childId, id).changes) > 0,

    changePriority(childId, id, delta) {
      const row = bump.get(delta, childId, id);
      return row ? toFact(row) : null;
    },

    close: () => db.close(),
  };
}
