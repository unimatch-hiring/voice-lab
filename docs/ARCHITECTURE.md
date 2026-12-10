# Architecture — Child Memory & Parent Control

## 1. Context & Current-State Integration
- **Repository Stack & Runtime:** React 19 + TypeScript 5.7 + Vite 6 SPA (`src/`) paired with an untouched Cloudflare Worker (`worker/`), plus a standalone zero-dependency Node.js ESM backend in `server/` (`:8788`).
- **Reuse First:**
  - `worker/llm.js` (`/llm/v1/chat/completions` + `LlmBudget` DO) for LLM fact extraction and delete-intent matching (zero `worker/` edits, zero new cloud accounts).
  - `src/lib/tokenStore.ts` (`loadToken`) to forward the active `vibeToken` to `server/` via `x-vibe-token`.
  - `src/lib/route.ts` (`pickRoute`) extended with `?parent`.
  - `src/scene/tokens.css` variables and theme tokens reused in `src/Parent.tsx` (`?parent`) and child memory UI cues via `src/memory.css` (zero static inline `style={{...}}`).

## 2. Module Boundaries & Ports
```
src/App.tsx (Child voice screen) ─▶ src/lib/useMemorySync.ts ─┐
src/Parent.tsx (?parent management UI)                       ─┴─▶ src/lib/memoryClient.ts (HTTP Port)
                                                                           │
                                                                           ▼
server/index.mjs (:8788 HTTP + /api/health) ──▶ server/telemetry.mjs (TelemetrySink / ErrorReporter)
        │
        ▼
server/memoryService.mjs (Domain orchestration: erasureEpoch + FactStore/LlmClient/TextPolicy DI)
        ├─▶ server/textPolicy.mjs (TextPolicy port -> server/locales/{en,ru}.mjs + universal PII)
        ├─▶ server/store.mjs      (FactStore port -> node:sqlite WAL + secure_delete + 1-time facts.json import)
        └─▶ server/llm.mjs        (LlmClient port -> Worker /llm/v1/chat/completions)
                └─▶ server/promptBuilder.mjs (PromptBuilder: memory-extract-v2, json_schema, <untrusted_input>)
```
- **Scene Isolation (`src/scene/*`):** Existing `src/scene/*` visual instrument modules stay untouched and never import `src/lib/pipeline/*` or `server/*`, keeping zero React renders per `requestAnimationFrame`.
- **SQLite Encapsulation (`FactStore` Port in `server/store.mjs`):**
  - `server/memoryService.mjs` depends only on `FactStore` (`list`, `addMany`, `deleteIds`, `clear`, `erasureEpoch`, `ping`) and `LlmClient` (`analyzeUtterance`).
  - `server/store.mjs` wraps Node's built-in `node:sqlite` (`DatabaseSync`) storing data under `server/data/` (`server/data/` and `*.db*` sidecars `-wal`/`-shm` excluded via `.gitignore`).
  - Configures `PRAGMA journal_mode = WAL`, `PRAGMA secure_delete = ON` (overwriting freed SQLite pages on erasure), `UNIQUE` constraint on normalized fact text with `COLLATE NOCASE`, `50`-fact cap, and oldest-first read ordering (`created_at ASC, rowid ASC`).
  - On startup, if the SQLite `facts` table is empty and a legacy `facts.json` file exists, `FactStore` runs a one-time idempotent ACID import (defaulting legacy entries without a category to `"general"`) and atomically renames `facts.json` to `facts.json.migrated` so physically erased facts never resurrect across restarts.
  - Zero `node:sqlite` imports, SQL queries, or `PRAGMA` statements leak into `server/memoryService.mjs` or `src/`.
- **Observability Port (`server/telemetry.mjs`):** `TelemetrySink` (`recordRequest`) and `ErrorReporter` (`reportError`) emit structured PII-free JSON telemetry to `stdout`/`stderr` behind a vendor-free interface, instrumented across every `/api/*` route in `server/index.mjs`.

## 3. Data Flow, Failure Modes & Resilience
| Step / Dependency | Timeout / Serialization | Failure Mode (Fail-Closed vs. Fail-Open) | Idempotency / Consistency |
|---|---|---|---|
| `src/lib/memoryClient.ts -> server/` | `12s` `AbortController` timeout | **Fail-open** for child voice chat: displays non-blocking `"Memory server offline"` banner while conversation continues; `?parent` shows offline/degraded recovery state | `DELETE` & `delete-batch` are idempotent over fact IDs |
| `GET /api/health -> FactStore.ping()` | Synchronous `SELECT 1` probe | Returns `200 { ok: true, storage: "sqlite" }` when healthy or `503 { ok: false, storage: "sqlite" }` on storage error; `/api/facts*` and `/api/memory/utterance` fail closed (`503`) on DB outage while child voice UI stays fail-open | Live DB readiness probe (never static `200`) |
| `server/llm.mjs -> Worker /llm/v1/chat/completions` | `10s` `AbortController` timeout | **Fail-open**: returns `{ ok: false, reason, add: [], deleteIds: [], deleteAmbiguous: [] }` and `memoryService` returns `status: "llm_unavailable"` without breaking voice chat | Strict `response_format` `json_schema` (`child_memory_extraction`) + parser; ignores `429`, `500`, and malformed payloads |
| `server/store.mjs -> node:sqlite` (`DatabaseSync`) | SQLite `WAL` + ACID transactions | Prevents partial writes/corruption on crash and physically zeroes freed disk pages (`PRAGMA secure_delete = ON`) | `UNIQUE COLLATE NOCASE`, oldest-first ordering, one-time `facts.json` -> `facts.json.migrated` import |

- **Concurrency & `erasureEpoch` Race Protection (`server/memoryService.mjs`):**
  - `FactStore` maintains a monotonic `erasureEpoch` counter incremented on every `clear()` and every `deleteIds()` call that removes `>= 1` row.
  - `processUtterance()` snapshots `store.erasureEpoch()` before `await llm.analyzeUtterance(...)`.
  - If `erasureEpoch` advances while the async LLM extraction call is in flight (due to concurrent parent erasure or another delete), stale post-LLM `add` results are discarded (`status: "noop"`) so erased facts are never resurrected, and stale `deleteIds` referencing already-erased rows are skipped (`status: "noop"` if no valid IDs remain).
- **Order-of-Arrival & Live Context Sync:** ElevenLabs and Deepgram apply `SYSTEM_PROMPT` once at session start (`src/lib/persona.ts`, `voice-persona-v2`). `buildSystemPrompt()` sanitizes up to `50` facts via `normalizeUntrustedText` (`NFKC`, zero-width & `<>` stripping, control-char normalization) and wraps bullets inside `<child_memory_facts>...</child_memory_facts>` as untrusted data. When a voice deletion removes facts during an active `VoiceSession`, `App.tsx` stops the active session and reconnects with the updated `systemPrompt` (`generationRef` + `startingRef` guards), and `?` / `/` refreshes on `pageshow` / `visibilitychange`.
- **Multilingual Hybrid Classification & Pluggable `TextPolicy` (`server/promptBuilder.mjs`, `server/textPolicy.mjs`, `server/locales/`):**
  - `server/promptBuilder.mjs` (`PromptBuilder`, `memory-extract-v2`) builds `<untrusted_input>`-delimited extraction messages with `normalizeUntrustedText`, enforces same-language extraction (never translating into English) and cross-language deduplication, and pairs with `EXTRACTION_RESPONSE_FORMAT` (`response_format` `json_schema`, `strict: true`) deriving its `category` enum (`"pets"`, `"hobbies"`, `"family"`, `"favorites"`, `"general"`) directly from `FACT_CATEGORIES`. `server/llm.mjs` passes `response_format` to the Worker while remaining backward-compatible with plain string responses.
  - `server/memoryService.mjs` contains zero hardcoded natural-language dictionaries or regexes; all locale-specific fillers, confirm/cancel phrases, PII patterns, and category fallbacks live in declarative packs under `server/locales/` (`en.mjs`, `ru.mjs`) assembled by `createTextPolicy({ locales })` (`TextPolicy` port) and injected into `createMemoryService`.
- **Parent Control UX (`?parent` in `src/Parent.tsx`):**
  - Styled purely in `src/memory.css` via `src/scene/tokens.css` variables, providing:
    - **Live Storage Health Pill:** Polls/reads `GET /api/health` in the header to display live SQLite readiness (`online` / `degraded (503)` / `offline`).
    - **Category Filter Chips:** Filter chips (`All`, `Pets`, `Hobbies`, `Family`, `Favorites`, `General`) narrow the oldest-first fact list by category while keeping selection controls consistent.
    - **Category Badges & Localized Timestamps:** Every row shows its category pill badge and a localized short date/time inside `<time dateTime={fact.createdAt} title={fact.createdAt}>` (full ISO-8601 timestamp on hover).
    - **30-Second Client-Side Deferred-Commit Undo:** Single-row `Delete` and multi-select `Delete selected` stage pending IDs in browser memory for a 30-second grace window instead of writing soft-delete tombstones to SQLite. The UI hides pending rows optimistically and shows an Undo banner with `"Undo"` (cancels the 30s timer and restores rows locally with zero backend call) and `"Erase now"` (immediately commits physical deletion). Timer expiration or `"Erase now"` issues `DELETE /api/facts/:id` or `POST /api/facts/delete-batch` (zeroing disk pages via `PRAGMA secure_delete = ON`); if the commit fails (offline or `503`), staged facts are restored to the UI with an error/offline banner. `Delete all` uses inline confirmation and immediately executes `DELETE /api/facts` (canceling any pending Undo timer).

## 4. Security, Privacy & Observability
- **Auth & Access Control:** `?parent` and `server/` routes are unauthenticated in v1; CORS on `server/` restricts browser origins to `localhost`/`127.0.0.1` and configured frontend origins.
- **PII & Legal Hard-Delete:** `server/promptBuilder.mjs` excludes sensitive PII (home/street address, phone number, email, school name, full surname) in extraction rules and `TextPolicy` (`server/textPolicy.mjs` + `server/locales/{en,ru}.mjs`, injected into `server/memoryService.mjs`) applies deterministic universal and locale-specific boundary PII regex filters before persistence. Deletions physically remove rows from SQLite (`PRAGMA secure_delete = ON`) with zero soft-delete tombstones on disk, zero legacy JSON resurrection, and `erasureEpoch` protection against stale in-flight LLM writes.
- **Prompt-Injection Boundary & Sanitization (`server/promptBuilder.mjs`, `src/lib/persona.ts`):** Untrusted child utterances and stored fact strings are normalized with `normalizeUntrustedText` (`NFKC` before `<>` removal, zero-width `[\u200B-\u200D\uFEFF]` stripping without token splitting, ASCII control replacement, length capping) and wrapped in explicit `<untrusted_input>` / `<child_memory_facts>` XML delimiters paired with strict untrusted-data instructions.
- **PII-Free Structured Telemetry (`server/telemetry.mjs`):**
  - `TelemetrySink.recordRequest({ requestId, op, status, latencyMs, addedCount, deletedCount })` logs structured JSON metadata for every `/api/*` HTTP request.
  - `ErrorReporter.reportError({ requestId, op, status, code })` logs scrubbed error codes without raw SQL/stack leaks.
  - Child utterances, stored fact strings, emails, and `x-vibe-token` credentials are strictly forbidden in telemetry and logs.
- **AI Tokenomics:** Deterministic pre-filter skips utterances `< 4` non-whitespace chars and short RU/EN conversational fillers; `server/llm.mjs` caps context at `<= 50` active facts, enforces `max_tokens: 300` and `temperature: 0` on `openai/gpt-4o-mini` metered by Worker's `LlmBudget` DO, and assigns categories deterministically with zero extra LLM token spend.

## 5. Entry Points, Trust Boundaries & Weak Spots
| Entry Point | Protocol / Surface | Trust Boundary | Concrete Weak Spot | Mitigation (Now) |
|---|---|---|---|---|
| `server/index.mjs` (`GET /api/health`, `/api/facts*`, `/api/memory/utterance`) | HTTP JSON `:8788` | Browser SPA -> Local Node `server/` | Unauthenticated v1 routes, untrusted user transcripts, SQLite outage | Origin allowlist, 32 KB body cap, strict ID & schema validation, live `SELECT 1` readiness (`200`/`503`), metadata-only `TelemetrySink` |
| `server/llm.mjs` + `server/promptBuilder.mjs` + `server/memoryService.mjs` | HTTPS JSON -> Worker `/llm/v1/chat/completions` | Local `server/` -> Worker LLM Proxy & `FactStore` | Mid-utterance erasure race, prompt injection in utterances/facts, upstream `429`/`500`/timeout | `erasureEpoch` snapshot discard (`noop`), `normalizeUntrustedText` + `<untrusted_input>` + strict `json_schema`, `10s` abort timeout + fail-open, `TextPolicy` PII regex & `<4`-char filter |
| `server/store.mjs` (`node:sqlite` + legacy `facts.json`) | Local SQLite WAL file | Domain Service -> Local Disk Storage | Unwiped freed pages, case-variant duplicates, resurrected legacy JSON rows | `PRAGMA journal_mode = WAL`, `PRAGMA secure_delete = ON`, `UNIQUE COLLATE NOCASE`, one-time ACID import -> `facts.json.migrated`, `*.db*` gitignored |
| `src/Parent.tsx` & `src/App.tsx` | React UI | UI -> `server/` & `VoiceSession` | Accidental row click, inline style policy drift, blocking voice chat on `503` | 30s client-side deferred-commit Undo (`Undo` / `Erase now`), CSS-only `tokens.css` + `memory.css`, fail-open voice UI + `generationRef` reconnect |

## 6. SPOFs, Bottlenecks & Scale-Up Seams
| Component (Now) | Known SPOF / Bottleneck | Blast Radius | Port / Seam | Target Scale-Up | Migration Trigger |
|---|---|---|---|---|---|
| `server/store.mjs` (`node:sqlite` WAL) | Single-machine local SQLite file | Single local host | `FactStore` port (`list`, `addMany`, `deleteIds`, `clear`, `erasureEpoch`, `ping`) | Managed Postgres / Cloudflare D1 | Multi-device parent access, >100 families, or >50 writes/s |
| `server/telemetry.mjs` (`stdout`/`stderr` JSON) | Local process stdout/stderr only | Local server instance | `TelemetrySink` & `ErrorReporter` ports | OpenTelemetry / centralized cloud telemetry sink | Hosted BFF deployment or production SLA alerting |
| `server/memoryService.mjs` (`erasureEpoch` + rules) | Single-process epoch counter & keyword category rules | Local server instance | `FactStore.erasureEpoch()` + category classifier | DB optimistic version token + optional semantic category extraction | Multi-writer distributed DB or custom categories |
| Reconnect-on-delete in `src/App.tsx` | 1–2s reconnect pause during active call | Active voice call only | `useMemorySync` (`onFactsDeleted` / `onAmbiguousDelete`) | Provider context eviction API | Provider supports mid-session prompt mutation |

## 7. Architecture Diagrams

### Baseline
```mermaid
flowchart LR
  Child["Child Browser (src/App.tsx)"] --> Pipe["VoiceSession (ElevenLabs / Deepgram)"]
  Pipe --> Worker["worker/index.js (Token + /llm/v1/*)"]
  Child --> Scene["src/scene/* (rAF, refs only)"]
```

### Current Design
```mermaid
flowchart LR
  Child["Child Screen (src/App.tsx)"] --> Sync["useMemorySync.ts"]
  Sync --> Client["src/lib/memoryClient.ts"]
  Parent["Parent Page (?parent, Filter Chips, Health Pill, 30s Undo)"] --> Client
  Client -->|"REST :8788 (Health + Facts + Utterance)"| Server["server/index.mjs (:8788)"]
  Server --> Telemetry["server/telemetry.mjs (TelemetrySink / ErrorReporter)"]
  Server --> Service["server/memoryService.mjs (erasureEpoch + Classifier + PII)"]
  Service -->|"FactStore port"| Store["server/store.mjs (node:sqlite WAL + secure_delete)"]
  Store -.->|"One-time empty-DB import"| Legacy["facts.json.migrated"]
  Service -->|"LlmClient port"| Llm["server/llm.mjs"]
  Llm -->|"PromptBuilder + json_schema"| Prompt["server/promptBuilder.mjs"]
  Llm -->|"x-vibe-token, <= 50 facts"| WorkerLlm["worker/llm.js (/llm/v1/chat/completions)"]
  Child -->|"Reconnect w/ sanitized <child_memory_facts>"| Pipe["VoiceSession (src/lib/pipeline/*)"]
```

### Concurrent Erasure (`erasureEpoch`) & Deferred-Commit Undo
```mermaid
sequenceDiagram
  participant Child as Child Voice Turn
  participant Parent as Parent UI (?parent)
  participant Service as server/memoryService.mjs
  participant LLM as worker/llm.js
  participant Store as SQLite FactStore

  Child->>Service: POST /api/memory/utterance
  Service->>Store: Snapshot erasureEpoch N
  Service->>LLM: analyzeUtterance with active facts
  Parent->>Parent: Row Delete starts 30s client Undo timer (zero DB tombstones)
  alt Parent clicks Undo within 30s
    Parent-->>Parent: Restore row locally without HTTP DELETE
  else Erase now, 30s timeout, or Delete all confirm
    Parent->>Service: Dispatch physical DELETE request
    Service->>Store: Physical DELETE (PRAGMA secure_delete = ON, epoch N+1)
  end
  LLM-->>Service: Returns extracted additions
  Service->>Store: Check erasureEpoch
  alt epoch changed during LLM call
    Service-->>Child: Discard stale adds as status "noop"
  else epoch unchanged
    Service->>Store: ACID addMany (UNIQUE COLLATE NOCASE, categorized)
  end
```

## 8. Architecture Decision Records (ADR Index)
| ADR | Title | Status | File |
|---|---|---|---|
| `ADR-001` | Standalone Zero-Dependency Node ESM Memory Server in `server/` | `Accepted` | [ADR-001](adr/ADR-001-standalone-zero-dependency-node-esm-memory-serve.md) |
| `ADR-002` | Reuse Existing Worker `/llm/v1/chat/completions` for Fact Extraction & Delete Matching | `Accepted` | [ADR-002](adr/ADR-002-reuse-existing-worker-llm-v1-chat-completions-fo.md) |
| `ADR-003` | Physical Hard-Delete + Automatic `VoiceSession` Reconnect on Mid-Call Erasure | `Accepted` | [ADR-003](adr/ADR-003-physical-hard-delete-automatic-voicesession-reco.md) |
