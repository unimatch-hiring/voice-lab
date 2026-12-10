import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const DEFAULT_MAX_FACTS = 50;
const VALID_CATEGORIES = new Set(["pets", "hobbies", "family", "favorites", "general"]);
const DELETE_CHUNK_SIZE = 400;
export const INSPECT_PRAGMAS = Symbol.for("voiceLab.factStore.pragmas");

function normalizeText(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ");
}

function normalizeCategory(value) {
  if (typeof value !== "string") return "general";
  const clean = value.trim().toLowerCase();
  return VALID_CATEGORIES.has(clean) ? clean : "general";
}

function resolveLegacyPath(filePath, legacyJsonPath) {
  if (filePath === ":memory:") {
    return typeof legacyJsonPath === "string" && legacyJsonPath.trim() ? legacyJsonPath : null;
  }
  const candidate =
    legacyJsonPath === undefined
      ? path.join(path.dirname(filePath), "facts.json")
      : typeof legacyJsonPath === "string" && legacyJsonPath.trim()
        ? legacyJsonPath
        : null;
  if (!candidate) return null;
  // Never treat the SQLite DB file itself as a legacy JSON source to rename.
  return path.resolve(candidate) === path.resolve(filePath) ? null : candidate;
}

function restrictPermissions(filePath) {
  if (filePath === ":memory:") return;
  for (const target of [filePath, `${filePath}-wal`, `${filePath}-shm`]) {
    try {
      if (existsSync(target)) chmodSync(target, 0o600);
    } catch {
      // Best-effort permission hardening on filesystems that support POSIX modes.
    }
  }
}

function checkpointTruncate(db, isMemory) {
  if (isMemory) return;
  try {
    db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
  } catch {
    // Ignore transient checkpoint errors when no WAL pages are pending.
  }
}

function runInTransaction(db, fn) {
  db.exec("BEGIN IMMEDIATE;");
  try {
    const result = fn();
    db.exec("COMMIT;");
    return result;
  } catch (err) {
    try {
      db.exec("ROLLBACK;");
    } catch {
      // Ignore rollback errors if SQLite already aborted the transaction.
    }
    throw err;
  }
}

function migrateLegacyJson(db, legacyPath, maxFacts) {
  if (!legacyPath || !existsSync(legacyPath) || existsSync(`${legacyPath}.migrated`)) return;
  const existing = db.prepare("SELECT COUNT(*) AS count FROM facts").get();
  if (Number(existing?.count ?? 0) > 0) return;

  let parsed = null;
  try {
    const raw = readFileSync(legacyPath, "utf8");
    if (!raw.trim()) return;
    parsed = JSON.parse(raw);
  } catch {
    // Ignore corrupt legacy JSON rather than blocking startup.
    return;
  }

  const entries = Array.isArray(parsed?.facts) ? parsed.facts : [];
  const insertStmt = db.prepare(
    "INSERT OR IGNORE INTO facts (id, text, category, created_at) VALUES (?, ?, ?, ?)",
  );

  runInTransaction(db, () => {
    const row = db.prepare("SELECT COUNT(*) AS count FROM facts").get();
    if (Number(row?.count ?? 0) > 0) return;

    let imported = 0;
    for (const entry of entries) {
      if (imported >= maxFacts) break;
      if (!entry || typeof entry !== "object") continue;
      if (typeof entry.id !== "string" || typeof entry.text !== "string" || typeof entry.createdAt !== "string") {
        continue;
      }
      const id = entry.id.trim();
      const text = normalizeText(entry.text);
      const createdAt = entry.createdAt.trim();
      if (!id || !text || !createdAt) continue;

      const info = insertStmt.run(id, text, normalizeCategory(entry.category), createdAt);
      if (Number(info.changes) === 1) imported += 1;
    }

    renameSync(legacyPath, `${legacyPath}.migrated`);
  });
}

function mapRow(row) {
  return {
    id: row.id,
    text: row.text,
    category: normalizeCategory(row.category),
    createdAt: row.created_at,
  };
}

/**
 * @typedef {Object} FactStore
 * @property {() => Promise<Array<{id: string, text: string, category: string, createdAt: string}>>} list
 * @property {(items: Array<string | {text: string, category?: string}>) => Promise<{addedFacts: Array<object>, facts: Array<object>}>} addMany
 * @property {(ids: string[]) => Promise<{deletedIds: string[], facts: Array<object>}>} deleteIds
 * @property {() => Promise<{deletedIds: string[], facts: Array<object>}>} clear
 * @property {() => Promise<number>} erasureEpoch
 * @property {() => boolean} ping
 * @property {() => void} close
 *
 * SQLite-backed FactStore using built-in node:sqlite (WAL + PRAGMA secure_delete = ON).
 * Deletions execute physical DELETE inside ACID transactions and truncate the WAL so
 * zero plaintext bytes or tombstones remain on disk.
 */
export function createSqliteFactStore(filePath, { maxFacts = DEFAULT_MAX_FACTS, legacyJsonPath } = {}) {
  const isMemory = filePath === ":memory:";
  const limit = Number.isInteger(maxFacts) && maxFacts >= 0 ? maxFacts : DEFAULT_MAX_FACTS;
  const legacyPath = resolveLegacyPath(filePath, legacyJsonPath);

  if (!isMemory) {
    mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  }

  const db = new DatabaseSync(filePath);
  db.exec(
    "PRAGMA journal_mode = WAL; PRAGMA secure_delete = ON; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;",
  );
  db.exec(`
    CREATE TABLE IF NOT EXISTS facts (
      id TEXT PRIMARY KEY,
      text TEXT NOT NULL UNIQUE COLLATE NOCASE,
      category TEXT NOT NULL DEFAULT 'general',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value INTEGER NOT NULL
    );
    INSERT OR IGNORE INTO meta (key, value) VALUES ('erasure_epoch', 0);
  `);

  migrateLegacyJson(db, legacyPath, limit);
  restrictPermissions(filePath);

  const listFactsStmt = db.prepare("SELECT id, text, category, created_at FROM facts ORDER BY rowid ASC");
  const countFactsStmt = db.prepare("SELECT COUNT(*) AS count FROM facts");
  const insertFactStmt = db.prepare(
    "INSERT OR IGNORE INTO facts (id, text, category, created_at) VALUES (?, ?, ?, ?)",
  );
  const listIdsStmt = db.prepare("SELECT id FROM facts ORDER BY rowid ASC");
  const getEpochStmt = db.prepare("SELECT value FROM meta WHERE key = 'erasure_epoch'");
  const bumpEpochStmt = db.prepare(
    "INSERT INTO meta (key, value) VALUES ('erasure_epoch', 1) ON CONFLICT(key) DO UPDATE SET value = value + 1",
  );
  const pingStmt = db.prepare("SELECT 1 AS ok");

  let open = true;
  let queue = Promise.resolve();

  const ensureOpen = () => {
    if (!open) throw new Error("FactStore is closed");
  };

  const selectAll = () => listFactsStmt.all().map(mapRow);

  const enqueue = (task) => {
    const next = queue.then(task, task);
    queue = next.catch(() => undefined);
    return next;
  };

  const store = {
    list() {
      return enqueue(() => {
        ensureOpen();
        return selectAll();
      });
    },

    addMany(items) {
      return enqueue(() => {
        ensureOpen();
        const entries = Array.isArray(items) ? items : [];
        if (entries.length === 0) return { addedFacts: [], facts: selectAll() };

        return runInTransaction(db, () => {
          let count = Number(countFactsStmt.get()?.count ?? 0);
          const addedFacts = [];

          for (const item of entries) {
            if (count >= limit) break;
            const isObj = Boolean(item && typeof item === "object");
            const rawText = typeof item === "string" ? item : isObj ? item.text : null;
            if (typeof rawText !== "string") continue;
            const text = normalizeText(rawText);
            if (!text) continue;

            const category = isObj ? normalizeCategory(item.category) : "general";
            const id = `fact_${randomUUID().slice(0, 12)}`;
            const createdAt = new Date().toISOString();
            const info = insertFactStmt.run(id, text, category, createdAt);
            if (Number(info.changes) === 1) {
              count += 1;
              addedFacts.push({ id, text, category, createdAt });
            }
          }

          return { addedFacts, facts: selectAll() };
        });
      });
    },

    deleteIds(ids) {
      return enqueue(() => {
        ensureOpen();
        const targetIds = [...new Set((Array.isArray(ids) ? ids : []).filter((id) => typeof id === "string" && id))];
        if (targetIds.length === 0) return { deletedIds: [], facts: selectAll() };

        const result = runInTransaction(db, () => {
          const deletedIds = [];
          for (let i = 0; i < targetIds.length; i += DELETE_CHUNK_SIZE) {
            const chunk = targetIds.slice(i, i + DELETE_CHUNK_SIZE);
            const placeholders = chunk.map(() => "?").join(", ");
            const rows = db
              .prepare(`SELECT id FROM facts WHERE id IN (${placeholders}) ORDER BY rowid ASC`)
              .all(...chunk);
            for (const row of rows) deletedIds.push(row.id);
          }

          if (deletedIds.length === 0) {
            return { deletedIds: [], facts: selectAll() };
          }

          for (let i = 0; i < deletedIds.length; i += DELETE_CHUNK_SIZE) {
            const chunk = deletedIds.slice(i, i + DELETE_CHUNK_SIZE);
            const placeholders = chunk.map(() => "?").join(", ");
            db.prepare(`DELETE FROM facts WHERE id IN (${placeholders})`).run(...chunk);
          }
          bumpEpochStmt.run();
          return { deletedIds, facts: selectAll() };
        });

        if (result.deletedIds.length > 0) {
          // Truncate WAL immediately after commit so erased text bytes do not linger in -wal.
          checkpointTruncate(db, isMemory);
          restrictPermissions(filePath);
        }
        return result;
      });
    },

    clear() {
      return enqueue(() => {
        ensureOpen();
        const deletedIds = runInTransaction(db, () => {
          const ids = listIdsStmt.all().map((row) => row.id);
          db.exec("DELETE FROM facts;");
          bumpEpochStmt.run();
          return ids;
        });
        checkpointTruncate(db, isMemory);
        restrictPermissions(filePath);
        return { deletedIds, facts: [] };
      });
    },

    erasureEpoch() {
      return enqueue(() => {
        ensureOpen();
        const row = getEpochStmt.get();
        return Number(row?.value ?? 0);
      });
    },

    ping() {
      ensureOpen();
      const row = pingStmt.get();
      if (!row || Number(row.ok) !== 1) throw new Error("sqlite ping failed");
      return true;
    },

    close() {
      if (!open) return;
      open = false;
      checkpointTruncate(db, isMemory);
      db.close();
    },
  };

  Object.defineProperty(store, INSPECT_PRAGMAS, {
    enumerable: false,
    value() {
      ensureOpen();
      return {
        journalMode: String(db.prepare("PRAGMA journal_mode").get()?.journal_mode ?? ""),
        secureDelete: Number(db.prepare("PRAGMA secure_delete").get()?.secure_delete ?? 0),
      };
    },
  });

  return store;
}

export const createFileFactStore = createSqliteFactStore;
