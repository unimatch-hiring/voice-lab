# ADR-001: Standalone Zero-Dependency Node ESM Memory Server in server/

- **Status:** `Accepted`
- **Date:** `2026-12-10`
- **Deciders:** Stakeholders & Maintainers

## 1. Context & Repo Grounding
voice-lab pairs a React 19 SPA with an untouched Cloudflare Worker (`/llm/v1/chat/completions` proxy). The standalone Node ESM memory server in `server/` (`:8788`) initially persisted facts via atomic `facts.json` rewrites. Hardening local memory requires ACID transactions, physical page zeroing on deletion (`PRAGMA secure_delete = ON`), database-level case-insensitive deduplication (`UNIQUE COLLATE NOCASE`), live database readiness checks (`SELECT 1`), structured PII-free telemetry, and safe accidental-click recovery in `?parent` — all without modifying `worker/` or adding any npm runtime dependencies (`package.json` runtime dependencies stay strictly `@elevenlabs/client`, `react`, `react-dom`).

## 2. Options Considered
- **Option A (Chosen):** Migrate `server/store.mjs` from atomic `facts.json` rewrites to Node's built-in `node:sqlite` (`DatabaseSync` with `PRAGMA journal_mode = WAL`, `PRAGMA secure_delete = ON`, `UNIQUE COLLATE NOCASE`, oldest-first read ordering, and one-time ACID import of legacy `facts.json` -> `facts.json.migrated`) encapsulated behind the `FactStore` port (`list`, `addMany`, `deleteIds`, `clear`, `erasureEpoch`, `ping`), paired with a vendor-free PII-free `TelemetrySink`/`ErrorReporter` port in `server/telemetry.mjs`, live `SELECT 1` probing on `GET /api/health`, and a 30-second client-side deferred-commit Undo grace window (`"Undo"` / `"Erase now"`) on `?parent` before dispatching `DELETE /api/facts/:id` or `POST /api/facts/delete-batch`.
- **Option B:** Retain atomic `facts.json` rewrites and/or store soft-delete tombstone flags on disk for 30s Undo (rejected — lacks SQLite `PRAGMA secure_delete = ON` physical page zeroing, lacks real `SELECT 1` readiness probing, and violates zero-tombstone legal hard-delete semantics on disk).
- **Option C:** Adopt external SQLite/ORM packages (`better-sqlite3`, Drizzle) or external logging SDKs (rejected — violates the zero-new-runtime-dependency invariant and adds native build tooling).

## 3. Decision & Rationale
- **Chosen Option:** Built-in `node:sqlite` (`DatabaseSync`) behind `FactStore` + thin `TelemetrySink`/`ErrorReporter` + 30-second client-side deferred-commit Undo.
- **Why:**
  1. Using Node's built-in `node:sqlite` (`DatabaseSync`) alongside `node:http`, `node:fs`, `node:path`, and `node:crypto` achieves ACID durability, `WAL` concurrency safety, `UNIQUE COLLATE NOCASE` deduplication, and `PRAGMA secure_delete = ON` physical page overwriting with zero new npm runtime dependencies and zero SQL/PRAGMA leakage outside `server/store.mjs`.
  2. Performing a one-time idempotent import of legacy `facts.json` only when the SQLite `facts` table is empty (and renaming it to `facts.json.migrated`) prevents previously erased facts from resurrecting on restart.
  3. Keeping the 30-second Undo buffer purely on the client (`src/Parent.tsx`) before issuing `DELETE /api/facts/:id` or `POST /api/facts/delete-batch` (while `Delete all` executes `DELETE /api/facts` immediately after inline confirmation) gives parents an accidental-click safety net (`"Undo"` or `"Erase now"`) while keeping SQLite disk storage 100% free of soft-delete tombstones.
  4. Exposing `FactStore.ping()` (`SELECT 1`) on `GET /api/health` (`200`/`503` `{ ok, storage: "sqlite" }`) and `TelemetrySink`/`ErrorReporter` in `server/telemetry.mjs` delivers live readiness visibility and PII-free observability without modifying `worker/`.

## 4. Consequences, SPOFs & Reversibility
- **Consequences:** Requires Node.js with built-in `node:sqlite` (Node 24 in CI, Node 26 locally). Local disk SQLite (`server/data/*.db*`, excluded via `.gitignore`) remains single-host storage. Single/batch deletions inside the 30-second client Undo window are not physically erased on disk until `"Erase now"` is clicked or the 30-second timer completes, and cancel cleanly with zero server writes if `"Undo"` is clicked.
- **Reversibility & Scale-Up Seam:** Swap `server/store.mjs` behind the `FactStore` port to managed Postgres or Cloudflare D1, and swap `server/telemetry.mjs` behind `TelemetrySink`/`ErrorReporter` to OpenTelemetry, without changing `server/memoryService.mjs` or frontend `src/lib/memoryClient.ts`.
