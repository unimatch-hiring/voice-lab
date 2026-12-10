# Architecture — Child Memory & Parent Control

## 1. Context & Current-State Integration
- **Repository Stack & Runtime:** React 19 + TypeScript 5.7 + Vite 6 SPA (`src/`) paired with an untouched Cloudflare Worker (`worker/`), plus a standalone zero-dependency Node.js ESM backend in `server/` (`:8788`).
- **Mode:** Scoped Sprint MVP (`60-90 min` timebox, `OPT-A` approved under `HITL-G-2-TECH-DESIGN-3042`, Target Scale-Up `T-MOD` anchored in `B-009`).
- **Reuse First:**
  - `worker/llm.js` (`/llm/v1/chat/completions` + `LlmBudget` DO) for LLM fact extraction and delete-intent matching (zero `worker/` edits, zero new cloud accounts).
  - `src/lib/tokenStore.ts` (`loadToken`) to forward the active `vibeToken` to `server/` via `x-vibe-token`.
  - `src/lib/route.ts` (`pickRoute`) extended with `?parent`.
  - `src/scene/tokens.css` variables & `.admin-shell` patterns reused in `src/Parent.tsx` (`?parent`) via `src/memory.css`.

## 2. Module Boundaries & Ports
```
src/App.tsx (Child voice screen: Parent link, offline banner, live toast, voice-delete reconnect) ─┐
src/Parent.tsx (?parent management page: single, multi-select, delete-all hard-delete)            ─┴─▶ src/lib/memoryClient.ts (HTTP Port)
                                                                                                             │
                                                                                                             ▼
server/index.mjs (:8788 HTTP) ─▶ server/memoryService.mjs (Domain) ─┬─▶ server/store.mjs (FactStore port -> data/facts.json)
                                                                    └─▶ server/llm.mjs (LlmClient port -> Worker /llm/v1/*)
```
- **Scene Isolation (`src/scene/*`):** Existing `src/scene/*` visual instrument modules stay untouched and never import `src/lib/pipeline/*` or `server/*`.
- **Backend Ports (`server/`):** `memoryService.mjs` depends only on `FactStore` (`list`, `addMany`, `deleteIds`, `clear`) and `LlmClient` (`analyzeUtterance`), allowing `store.mjs` (atomic JSON file) to swap cleanly to Postgres/D1 in `B-009`.

## 3. Data Flow, Failure Modes & Resilience
| Step / Dependency | Timeout / Retry | Failure Mode (Fail-Closed vs. Fallback) | Idempotency / Consistency |
|---|---|---|---|
| `src/lib/memoryClient.ts -> server/` | `12s` `AbortController` timeout | **Fail-open** for voice chat: renders non-blocking `"Memory server offline"` banner while voice conversation continues | `DELETE` & `delete-batch` are idempotent over fact IDs |
| `server/llm.mjs -> Worker /llm/v1/chat/completions` | `10s` `AbortController` timeout | **Fail-open**: returns `{ ok: false, reason, add: [], deleteIds: [], deleteAmbiguous: [] }` and `memoryService` returns `status: "llm_unavailable"` without failing voice call | Strict JSON schema parser; ignores invalid LLM payloads |
| `server/store.mjs -> server/data/facts.json` | Sequential in-process write queue | Atomic temp-file + `renameSync` prevents partial/corrupt JSON on restart | Deduplicates normalized facts (`text.toLowerCase()`); physical hard-delete |

- **Order-of-Arrival & Live Context Sync:** ElevenLabs and Deepgram apply `SYSTEM_PROMPT` once at session start (`src/lib/persona.ts`). When a fact is deleted by child voice command during an active `VoiceSession`, `App.tsx` stops the active session and automatically reconnects with the refreshed `systemPrompt` (guarded by `generationRef`), immediately removing deleted facts from the live conversation context.

## 4. Security, Privacy & Observability
- **Auth & Access Control:** `?parent` and `server/` routes are unauthenticated in v1 by explicit stakeholder decision (`HITL-G-2-INTAKE-668F`); CORS on `server/` restricts browser origins to `localhost`/`127.0.0.1` and configured frontend origins.
- **PII & Legal Hard-Delete:** `server/llm.mjs` instructs the model to skip sensitive PII (home address, phone number, school name, full surname) and extract only safe child facts. Deletion physically removes entries from `server/data/facts.json` with zero soft-delete tombstones, zero plaintext fact logging, and zero token logging.
- **AI Tokenomics:** Deterministic pre-filter skips utterances `< 4` non-whitespace chars; `server/llm.mjs` passes at most `50` current facts, uses `openai/gpt-4o-mini` with `max_tokens: 300`, and relies on Worker's `LlmBudget` DO.

## 5. Entry Points, Trust Boundaries & Weak Spots
| Entry Point | Protocol / Surface | Trust Boundary | Concrete Weak Spot | Mitigation (Now) |
|---|---|---|---|---|
| `server/index.mjs` (`/api/facts*`, `/api/memory/utterance`) | HTTP JSON `:8788` | Browser SPA -> Local Node `server/` | Unauthenticated v1 API + untrusted user transcripts | Origin allowlist, 32 KB body cap, strict ID & schema validation |
| `server/llm.mjs` (`/llm/v1/chat/completions`) | HTTPS JSON | Local `server/` -> Worker LLM Proxy | Upstream timeout / 429 / malformed LLM JSON | `10s` abort timeout, strict JSON parser, fail-open fallback, no token logs |
| `src/Parent.tsx` & `src/App.tsx` | React UI | UI -> `server/` & `VoiceSession` | Concurrent delete vs reconnect race | Sequential `generationRef` guard + voice confirmation on ambiguous delete |

## 6. SPOFs, Bottlenecks & Scale-Up Seams
| Component (Now) | Known SPOF / Bottleneck | Blast Radius | Port / Seam | Target Scale-Up (`B-009`) | Migration Trigger |
|---|---|---|---|---|---|
| `server/store.mjs` (`facts.json`) | Single-process write queue & local disk | Single local machine | `FactStore` port | Postgres / Cloudflare D1 | Multi-device parent access or >50 writes/s |
| Reconnect-on-delete in `App.tsx` | 1–2s reconnect pause during active call | Active voice call only | `useMemorySync` handler (`onFactsDeleted` / `onAmbiguousDelete`) | Provider context eviction API | Provider supports mid-session prompt mutation |

## 7. Architecture Evolution Diagrams

### As-Is
```mermaid
flowchart LR
  Child["Child Browser (src/App.tsx)"] --> Pipe["VoiceSession (ElevenLabs / Deepgram)"]
  Pipe --> Worker["worker/index.js (Token + /llm/v1/*)"]
  Child --> Scene["src/scene/* (rAF, refs only)"]
```

### Proposed Sprint (`Now`)
```mermaid
flowchart LR
  Child["Child Screen (src/App.tsx: Voice + Toast + Parent Link)"] -->|Utterance REST :8788| Server["server/index.mjs (:8788)"]
  Parent["Parent Page (?parent, src/Parent.tsx)"] -->|Hard-Delete REST| Server
  Server --> Store["server/store.mjs (FactStore -> data/facts.json)"]
  Server -->|x-vibe-token| WorkerLlm["worker/llm.js (/llm/v1/chat/completions)"]
  Child -->|Reconnect w/ updated prompt| Pipe["VoiceSession (src/lib/pipeline/*)"]
```

### Target Scale-Up (`T-MOD` · `B-009`)
```mermaid
flowchart LR
  Web["Frontend SPA + Parent Auth"] --> Edge["Cloudflare Worker / BFF"]
  Edge --> Db["Managed Postgres / D1 (FactStore)"]
  Edge --> Queue["Async Fact Extractor Queue"]
  Queue --> Llm["OpenRouter / Gateway + Telemetry"]
```

## 8. Architecture Decision Records (ADR Index)
| ADR | Title | Status | Approval Ref | File |
|---|---|---|---|---|
| `ADR-001` | Standalone Zero-Dependency Node ESM Memory Server in `server/` | `Accepted` | `HITL-G-2-TECH-DESIGN-3042` | [ADR-001](adr/ADR-001-standalone-zero-dependency-node-esm-memory-serve.md) |
| `ADR-002` | Reuse Existing Worker `/llm/v1/chat/completions` for Fact Extraction & Delete Matching | `Accepted` | `HITL-G-2-TECH-DESIGN-3042` | [ADR-002](adr/ADR-002-reuse-existing-worker-llm-v1-chat-completions-fo.md) |
| `ADR-003` | Physical Hard-Delete + Automatic `VoiceSession` Reconnect on Mid-Call Erasure | `Accepted` | `HITL-G-2-TECH-DESIGN-3042` | [ADR-003](adr/ADR-003-physical-hard-delete-automatic-voicesession-reco.md) |
