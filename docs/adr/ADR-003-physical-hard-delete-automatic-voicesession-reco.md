# ADR-003: Physical Hard-Delete + Automatic VoiceSession Reconnect on Mid-Call Erasure

- **Status:** `Accepted`
- **Date:** `2026-12-10`
- **Deciders:** Human CTO + Systems Architect
- **Approval Reference:** `HITL-G-2-TECH-DESIGN-3042` (chat-mediated)

## 1. Context & Repo Grounding
ElevenLabs and Deepgram sessions apply their system prompt at session handshake (`src/lib/persona.ts`). Removing deleted facts from both disk storage and the active conversation requires physical disk erasure plus automatic session reconnect with refreshed facts.

## 2. Options Considered
- **OPT-A (Chosen):** Physical hard-delete in `store.mjs` (`0o600` temp-write + rename, zero tombstones) plus automatic `VoiceSession` reconnect on active-call voice deletion and contextual clarification prompt on ambiguous deletes.
- **OPT-B:** Wait until next session start (rejected — violates immediate live-session forgetting after deletion).

## 3. Decision & Rationale
- **Chosen Option:** OPT-A
- **Why:** Legal compliance for children's data requires complete removal from disk, logs, and active LLM context; because VoiceSession injects SYSTEM_PROMPT only at start, reconnecting immediately drops deleted facts from the live conversation.

## 4. Consequences, SPOFs & Reversibility
- **Consequences:** Documented in docs/ARCHITECTURE.md
- **Reversibility & Scale-Up Seam:** Controlled by a single reconnect-on-delete handler in App.tsx if future VoiceSession providers support dynamic context updates.
