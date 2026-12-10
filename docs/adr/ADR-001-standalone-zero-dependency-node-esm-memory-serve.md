# ADR-001: Standalone Zero-Dependency Node ESM Memory Server in server/

- **Status:** `Accepted`
- **Date:** `2026-12-10`
- **Deciders:** Human CTO + Systems Architect
- **Approval Reference:** `HITL-G-2-TECH-DESIGN-3042` (chat-mediated; voice-only child deletion reaffirmed by stakeholder)

## 1. Context & Repo Grounding
voice-lab pairs a React 19 SPA with an untouched Cloudflare Worker (/llm/v1/chat/completions proxy). Adding server/ persistent child-fact memory, ?parent hard-delete, and child voice-only deletion via a zero-dep Node server (:8788) with atomic disk storage and FactStore/LLM ports fits the 60-90 min budget without new cloud accounts or frontend deps.

## 2. Options Considered
- **OPT-A (Chosen):** Standalone Node ESM backend in `server/` (`:8788`) with atomic JSON file storage behind the `FactStore` port.
- **OPT-B:** Defer separate backend / browser-only storage (rejected — violates persistent cross-reload server requirement).

## 3. Decision & Rationale
- **Chosen Option:** OPT-A
- **Why:** Running server/ on :8788 with Node built-ins (http, fs, crypto) satisfies separate-process startup, zero new npm dependencies, and atomic disk persistence within 60-90 min while preserving FactStore seam for B-009.

## 4. Consequences, SPOFs & Reversibility
- **Consequences:** Documented in docs/ARCHITECTURE.md
- **Reversibility & Scale-Up Seam:** Swap server/store.mjs behind the FactStore interface or deploy server/ as a container/BFF without changing frontend memoryClient.ts.
