# Product & Technical Specification — Child Memory & Parent Control

## 1. Goal & Context
- **Problem:** Children talk with the voice assistant (`voice-lab`), sharing personal facts (hobbies, pets, preferences, age, nickname). Currently, nothing persists across page reloads or server restarts, and neither the child (via voice) nor the parent (via management page) can inspect or legally erase remembered facts.
- **Primary Users:** Child (main voice screen `?` / default route, voice-only interaction) and Parent (separate unauthenticated management screen `?parent`).
- **Timebox / Mode:** `60-90 min` Sprint MVP (`Track B`, `strict` HITL, `chat` signoff, `preferredLocale: ru`).

## 2. Feature Decomposition
| Feature ID | Name | Surface (`backend/infra` \| `user-facing UI`) | Scope (`Now` \| `Next`) |
|---|---|---|---|
| **F-1** | Separate `server/` Persistent Child Memory Store & LLM Fact/Delete-Intent Engine | `backend/infra` | `Now` |
| **F-2** | Parent Memory Management Page (`?parent` — view, single/multi/all hard-delete) | `user-facing UI` | `Now` |
| **F-3** | Child Voice-Command Deletion, Live Toast (`P1`) & Live Session Memory Sync | `both` | `Now` |
| **F-4** | Fact category badges & timestamps on `?parent` (`B-010`) and Multi-child profiles + PIN (`B-008`) | `both` | `Next` |

## 3. Functional Requirements
- **FR-1 (`F-1` · Persistent Server Store):** The standalone backend in `server/` stores extracted child facts (`id`, `text`, `createdAt`) persistently on disk under `server/data/` so facts survive `server/` restarts, browser reloads, and session disconnects.
- **FR-2 (`F-1` · LLM Fact Extraction & PII Filtering):** After each child utterance, `server/` processes the utterance through an LLM node (via existing Worker `/llm/v1/chat/completions`, with zero modifications to `worker/` and zero new cloud accounts) to systematize discrete bullet facts about the child (nickname/first name, age, hobbies, pets, preferences), deduplicating against existing facts and filtering out sensitive PII (home address, phone number, school name, full surname).
- **FR-3 (`F-1`, `F-3` · Voice-Command Delete-Intent Analysis & Matching):** When a child speaks, `server/` analyzes whether the utterance expresses an intent to delete/forget one or more facts. If an exact/high-confidence single fact matches an existing stored bullet ID, `server/` physically deletes it immediately; if multiple facts match or the intent is ambiguous/bulk, `server/` returns the candidate bullets (`status: "ambiguous"`) so the assistant asks brief voice confirmation before deleting.
- **FR-4 (`F-2` · Parent Page `?parent` Hard-Delete):** Navigating to `?parent` renders a dedicated, unauthenticated Parent management page listing all persisted child facts with controls to delete a single fact, delete selected multiple facts (checkboxes), or delete all facts (with confirmation).
- **FR-5 (`F-3` · Child Screen Integration & Live Toast):** The child voice screen (`src/App.tsx`) keeps its existing voice instrument layout without any child-side fact-list/delete panel (child deletion is voice-only), adding only a subtle `"Parent"` link navigating to `?parent`, a non-blocking offline banner when `server/` is unreachable, and a subtle live toast (`P1`) when a fact is remembered or forgotten by voice.
- **FR-6 (`F-1`, `F-2`, `F-3` · Legal Hard-Delete & Active Session Sync):** Deletion (whether from `?parent` or confirmed child voice command) physically removes the fact(s) from disk with zero soft-delete tombstones and zero plaintext fact logging. If a voice session is active when a fact is deleted by voice, the client automatically reconnects the active `VoiceSession` with the updated facts prompt so the live model immediately stops recalling deleted facts.
- **FR-7 (`F-1`, `F-3` · Fail-Open Resilience & Separate Startup):** If `server/` or the Worker LLM proxy is unreachable, the voice assistant continues operating normally (fail-open) while displaying a non-blocking `"Memory server offline"` banner. `server/` runs as a separate Node process (`npm run server`) documented in `README.md`.

## 4. Non-Functional Requirements (NFR)
- **Architecture & Deps:** `worker/` MUST NOT be modified. Zero new cloud accounts. Zero new frontend runtime dependencies (`package.json` `dependencies` stays `["@elevenlabs/client", "react", "react-dom"]`). `src/scene/*` MUST NEVER import `src/lib/pipeline/*`. All new production modules stay `<= 350 LOC`.
- **Performance / Latency:** High-frequency audio/rAF rendering in `src/scene/*` MUST keep zero React renders per `requestAnimationFrame` (`render-count.test.tsx`). Fact extraction runs asynchronously per user transcript turn without blocking audio playback.
- **Security & Privacy (PII):** Legal hard-delete (GDPR-K / COPPA spirit): deleted facts leave zero records on disk, zero tombstones, zero plaintext fact text in logs, and zero inclusion in subsequent LLM prompts. Sensitive PII (address, phone, school, surname) is excluded by extraction policy.
- **Reliability & Fail-Mode:** Atomic file writes (write temp + rename behind sequential write queue) prevent JSON corruption on server crash/restart. Client memory API calls use bounded timeouts (`12s`) and fail-open on network errors.
- **Accessibility & Themes *(Web UI)*:** All new UI (`?parent` and Child offline banner/toast) reuses `src/scene/tokens.css` variables, supports light/dark `prefers-color-scheme` + `data-theme`, and preserves `:focus-visible` keyboard navigation and `aria-label` controls.
- **Observability:** `server/` emits structured JSON error/status events without plaintext child fact content or tokens (`token` / `x-vibe-token` never logged).

## 5. User Journeys & Use Cases
- **UC-1 (`F-1`, `F-3` · Remember Spoken Fact):**
  - **Actor:** Child
  - **Preconditions:** `server/` is running; child speaks during a voice session.
  - **Flow:** Child says "My name is Leo and I have a golden retriever named Max" -> `App.tsx` forwards user transcript to `POST /api/memory/utterance` -> `server/` calls LLM extractor -> persists discrete bullets (`"Name is Leo"`, `"Has a golden retriever named Max"`) -> UI shows `"Remembered: ..."` toast (`P1`).
  - **Expected Outcome:** Facts persist in `server/data/facts.json` across `server/` restart and browser reload, appear on `?parent`, and are injected into future `VoiceSession` system prompts.
- **UC-2 (`F-2` · Parent Single, Multi-Select & Delete-All Hard-Delete):**
  - **Actor:** Parent
  - **Preconditions:** Facts exist on `server/`.
  - **Flow:** Parent clicks `"Parent"` link -> `?parent` loads persisted facts -> Parent deletes one fact via row button, selects multiple facts via checkboxes and clicks `"Delete selected"`, or clicks `"Delete all"` and confirms.
  - **Expected Outcome:** `DELETE /api/facts/:id` / `POST /api/facts/delete-batch` / `DELETE /api/facts` physically removes rows from `server/data/facts.json`; reloaded `?parent` shows them gone; future sessions never receive them.
- **UC-3 (`F-3` · Exact Child Voice Delete Command & Mid-Session Reconnect):**
  - **Actor:** Child
  - **Preconditions:** Active voice session running and fact `"Has a golden retriever named Max"` exists in store.
  - **Flow:** Child says "Forget that I have a dog named Max" -> `server/` analyzes delete intent against current bullets -> returns single high-confidence match ID -> deletes bullet physically -> client shows forgotten toast and auto-reconnects `VoiceSession` with updated system prompt.
  - **Expected Outcome:** Specific bullet removed completely from DB and active session context; live assistant no longer recalls deleted fact.
- **UC-4 (`F-3` · Ambiguous / Multi-Match Child Voice Delete Command):**
  - **Actor:** Child
  - **Preconditions:** Two facts exist: `"Likes drawing robots"` and `"Likes drawing dinosaurs"`.
  - **Flow:** Child says "Forget what I like drawing" -> `server/` detects `status: "ambiguous"` with both candidate IDs -> facts remain untouched -> assistant verbally asks the child to confirm which/both facts to delete -> child replies "Yes, delete both" -> `server/` executes confirmed deletion and reconnects session.
  - **Expected Outcome:** No silent unintended bulk wipe; only confirmed facts are erased.
- **UC-5 (`F-1`, `F-3` · Fail-Open When `server/` Is Offline):**
  - **Actor:** Child / Parent
  - **Preconditions:** `server/` is stopped.
  - **Flow:** Child opens main page or runs a voice session, or Parent opens `?parent`.
  - **Expected Outcome:** Main page shows non-blocking `"Memory server offline"` banner while voice conversation continues working normally; `?parent` shows clear offline/retry state.

## 6. UI & Screen Specification
| Screen ID | Route / Entry | Interactive HTML Mockup (HITL Approved) | Key Controls & Layout Sections | Required UI States | Design-System Reuse Contract |
|---|---|---|---|---|---|
| **S-1** | `?parent` | `.cto-memory/reports/mockups/parent-facts.html` | Header with `"Back to voice"` link, selection toolbar (`Select all`, `Delete selected`, `Delete all`), persisted fact list with checkboxes and per-row `Delete` button, inline delete-all confirmation | `default`, `loading`, `empty`, `error`, `offline`, `confirm-delete` | Reuse `src/scene/tokens.css` & `.admin-shell` patterns in `src/memory.css`; zero static inline styles |
| **S-2** | Default (`?` / `/`, minimal additions to `src/App.tsx`) | N/A (existing instrument untouched; no child delete panel) | Subtle `"Parent"` link in existing header, non-blocking `"Memory server offline"` banner, subtle live toast (`P1`) when a fact is remembered/forgotten by voice | `default`, `offline`, `toast` | Reuse `src/scene/tokens.css` variables in `src/memory.css`; zero static inline styles |

## 7. Acceptance Criteria (Given / When / Then)
- [ ] **AC-1 (`FR-1`, `UC-1`):** **Given** `server/` is started cleanly, **When** a fact is extracted/saved and `server/` is restarted, **Then** `GET /api/facts` returns the exact persisted fact across restart → `server/server.test.mjs`
- [ ] **AC-2 (`FR-2`, `UC-1`):** **Given** a spoken child transcript with hobby + sensitive PII (e.g. address), **When** `POST /api/memory/utterance` runs against the LLM extractor, **Then** safe child facts are stored as discrete bullets and sensitive PII is excluded → `server/memoryService.test.mjs`
- [ ] **AC-3 (`FR-3`, `UC-3`, `UC-4`):** **Given** stored facts in DB, **When** a child utterance expresses a delete intent, **Then** an exact single match deletes immediately (`deletedIds`), while an ambiguous/multi-match returns `status: "ambiguous"` with candidate IDs and preserves facts until confirmed → `server/memoryService.test.mjs`
- [ ] **AC-4 (`FR-4`, `FR-6`, `UC-2`):** **Given** facts exist on `?parent`, **When** the parent deletes a single fact, deletes checked facts, or confirms Delete All, **Then** all deleted facts are physically absent from `server/data/facts.json` and `?parent` UI → `src/parent.test.tsx` + `server/server.test.mjs`
- [ ] **AC-5 (`FR-5`, `FR-6`, `UC-3`):** **Given** an active `VoiceSession`, **When** a voice delete command erases a fact, **Then** `VoiceSession` stops and restarts with the updated `systemPrompt` excluding the deleted fact and shows a forgotten toast → `src/memory-session.test.tsx`
- [ ] **AC-6 (`FR-7`, `UC-5`):** **Given** `server/` is unreachable, **When** the child opens `/` or starts talking, **Then** voice conversation still starts/runs and `"Memory server offline"` banner renders without throwing → `src/memory-session.test.tsx`
- [ ] **AC-7 (`NFR-1`, `NFR-2`):** **Given** all changes are implemented, **When** `npm test` and `npm run build` run, **Then** all ATL invariants (zero `worker/` edits, zero new frontend runtime deps, `src/scene/*` isolation, `render-count.test.tsx`) pass → `npm test && npm run build`

## 8. Edge Cases, Anti-Goals & Known Non-Guarantees (Limits)
- **Anti-Goals:** Never modify `worker/`; never add runtime dependencies to frontend `package.json`; never add React per-frame renders to `src/scene/*`; never log plaintext child facts or tokens; no child-side UI delete buttons/panel.
- **Edge Cases & Protocol/Streaming Realities:**
  - Rapid consecutive child turns or concurrent `?parent` + voice deletes: serialized via an in-process write queue in `server/store.mjs`.
  - Mid-session delete while ElevenLabs/Deepgram is speaking: `VoiceSession.stop()` completes before restarting with refreshed `systemPrompt` (`generationRef` guards stale async starts).
  - Unconfigured `vibeToken` or offline `server/`: voice chat stays usable (fail-open), memory extraction degrades gracefully with explicit offline banner.
- **Hard Guarantees vs. Best-Effort Non-Guarantees:**
  - *Hard Guarantee:* Physical erasure from `server/data/facts.json` and exclusion from every newly started/reconnected `VoiceSession` prompt.
  - *Best-Effort Non-Guarantee:* LLM semantic extraction & delete-intent classification depends on natural phrasing and upstream OpenRouter availability (guarded by `ambiguous` voice confirmation fallback and `?parent` manual erasure).

## 9. Out of Scope (Explicitly Deferred to Next / Later)
- `B-008`: Multi-child profiles & optional Parent PIN authentication.
- `B-010`: Fact category badges and formatted timestamps on `?parent` (`P2` deferred by stakeholder).
- `B-001`..`B-007`: Pre-existing G-1 technical debt items (`ws` advisory, baseline doc drift, vendor-free `ErrorReporter`, >350 LOC splits of legacy files, `checkJs`, `signin.js` log scrubbing, Vite chunk splitting).
