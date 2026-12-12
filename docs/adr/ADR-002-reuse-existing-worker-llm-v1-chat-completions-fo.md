# ADR-002: Reuse Existing Worker /llm/v1/chat/completions for Fact Extraction & Delete Matching

- **Status:** `Accepted`
- **Date:** `2026-12-10`
- **Deciders:** Stakeholders & Maintainers

## 1. Context & Repo Grounding
voice-lab pairs a React 19 SPA with an untouched Cloudflare Worker (/llm/v1/chat/completions proxy). Reusing the existing Worker LLM route keeps `worker/` untouched and avoids extra cloud accounts.

## 2. Options Considered
- **Option A (Chosen):** Reuse existing Worker `/llm/v1/chat/completions` with caller `x-vibe-token` (`openai/gpt-4o-mini`, `LlmBudget` DO).
- **Option B:** Direct OpenRouter/OpenAI key in `server/` (rejected — violates no-extra-cloud-account constraint).

## 3. Decision & Rationale
- **Chosen Option:** Reuse existing Worker `/llm/v1/chat/completions`
- **Why:** Avoids adding any new cloud accounts or modifying worker/: server/ forwards the session vibeToken (or VIBE_TOKEN env) to Worker's existing OpenRouter proxy with LlmBudget protection.

## 4. Consequences, SPOFs & Reversibility
- **Consequences:** Documented in docs/ARCHITECTURE.md
- **Reversibility & Scale-Up Seam:** Replace server/llm.mjs LlmClient implementation to call any direct LLM endpoint via env config without touching memoryService.mjs.
