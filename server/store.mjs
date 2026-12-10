import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

const DEFAULT_MAX_FACTS = 50;

function normalizeText(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ");
}

/**
 * @typedef {Object} FactStore
 * @property {() => Promise<Array<{id: string, text: string, createdAt: string}>>} list
 * @property {(texts: string[]) => Promise<{addedFacts: Array<object>, facts: Array<object>}>} addMany
 * @property {(ids: string[]) => Promise<{deletedIds: string[], facts: Array<object>}>} deleteIds
 * @property {() => Promise<{deletedIds: string[], facts: Array<object>}>} clear
 *
 * Atomic JSON file store behind a serialized write queue.
 * Deletions rewrite the file with temp-write + rename so erased facts leave zero tombstones.
 */
export function createFileFactStore(filePath, { maxFacts = DEFAULT_MAX_FACTS } = {}) {
  let queue = Promise.resolve();

  const readAll = () => {
    if (!existsSync(filePath)) return [];
    const raw = readFileSync(filePath, "utf8");
    if (!raw.trim()) return [];
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed?.facts) ? parsed.facts : [];
    return list
      .filter((f) => f && typeof f.id === "string" && typeof f.text === "string" && typeof f.createdAt === "string")
      .map((f) => ({ id: f.id, text: f.text, createdAt: f.createdAt }));
  };

  const writeAll = (facts) => {
    mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
    const tmp = `${filePath}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
    writeFileSync(tmp, JSON.stringify({ facts }, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
    try {
      renameSync(tmp, filePath);
    } catch (err) {
      try {
        unlinkSync(tmp);
      } catch {
        // Best-effort cleanup of temp file if atomic rename failed.
      }
      throw err;
    }
  };

  const enqueue = (task) => {
    const next = queue.then(task, task);
    queue = next.catch(() => undefined);
    return next;
  };

  return {
    list() {
      return enqueue(() => readAll());
    },

    addMany(texts) {
      return enqueue(() => {
        const current = readAll();
        const seen = new Set(current.map((f) => f.text.toLowerCase()));
        const addedFacts = [];
        for (const raw of Array.isArray(texts) ? texts : []) {
          const text = normalizeText(raw);
          if (!text || current.length + addedFacts.length >= maxFacts) continue;
          const key = text.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          addedFacts.push({
            id: `fact_${randomUUID().slice(0, 12)}`,
            text,
            createdAt: new Date().toISOString(),
          });
        }
        if (addedFacts.length === 0) return { addedFacts: [], facts: current };
        const facts = [...current, ...addedFacts];
        writeAll(facts);
        return { addedFacts, facts };
      });
    },

    deleteIds(ids) {
      return enqueue(() => {
        const target = new Set((Array.isArray(ids) ? ids : []).filter((id) => typeof id === "string" && id));
        const current = readAll();
        if (target.size === 0) return { deletedIds: [], facts: current };
        const deletedIds = [];
        const remaining = [];
        for (const fact of current) {
          if (target.has(fact.id)) deletedIds.push(fact.id);
          else remaining.push(fact);
        }
        if (deletedIds.length > 0) writeAll(remaining);
        return { deletedIds, facts: remaining };
      });
    },

    clear() {
      return enqueue(() => {
        let deletedIds = [];
        try {
          deletedIds = readAll().map((f) => f.id);
        } catch {
          // Legal hard-delete must still wipe disk storage even if facts.json was corrupted.
          deletedIds = [];
        }
        if (deletedIds.length > 0 || existsSync(filePath)) writeAll([]);
        return { deletedIds, facts: [] };
      });
    },
  };
}
