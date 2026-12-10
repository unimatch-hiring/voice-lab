# ADR-001: Standalone Zero-Dependency Node ESM Memory Server in server/

- **Status:** `Accepted`
- **Date:** `2026-12-10`
- **Deciders:** Stakeholders & Maintainers

## 1. Context & Repo Grounding
voice-lab pairs a React 19 SPA with an untouched Cloudflare Worker (/llm/v1/chat/completions proxy). Adding server/ persistent child-fact memory, ?parent hard-delete, and child voice-only deletion via a zero-dep Node server (:8788) with atomic disk storage and FactStore/LLM ports avoids new cloud accounts or frontend deps.

## 2. Options Considered
- **Option A (Chosen):** Standalone Node ESM backend in `server/` (`:8788`) with atomic JSON file storage behind the `FactStore` port.
- **Option B:** Defer separate backend / browser-only storage (rejected — violates persistent cross-reload server requirement).

## 3. Decision & Rationale
- **Chosen Option:** Standalone Node ESM backend in `server/`
- **Why:** Running server/ on :8788 with Node built-ins (http, fs, crypto) satisfies separate-process startup, zero new npm dependencies, and atomic disk persistence while preserving the FactStore port for future database backends.

## 4. Consequences, SPOFs & Reversibility
- **Consequences:** Documented in docs/ARCHITECTURE.md
- **Reversibility & Scale-Up Seam:** Swap server/store.mjs behind the FactStore interface or deploy server/ as a container/BFF without changing frontend memoryClient.ts.
