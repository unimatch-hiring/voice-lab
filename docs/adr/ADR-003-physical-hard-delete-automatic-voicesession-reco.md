# ADR-003: Physical Hard-Delete + Automatic VoiceSession Reconnect on Mid-Call Erasure

- **Status:** `Accepted`
- **Date:** `2026-12-10`
- **Deciders:** Human CTO + Systems Architect
- **Approval Reference:** `HITL-G-2-TECH-DESIGN-3042` (chat-mediated)
- **Human CTO Response:** "Есть дополнительные комментарии по мокапам. Нам нужно интегрировать функциональность в существующий шаблон child screen. Нам просто нужно дополнительно добавить side panel, где у нас будут эти вещи. Здесь просто присутствуют кнопки start talking, и оно нам не нужно. Если это просто мокап сайд-панели, то о'кей, но запиши, что у нас это не отдельная страница, а часть детской страницы. По parent memory control у нас различаются use cases. В детском у нас нет массового выделения, можно только по одному удалять, а во взрослом у нас есть. Давай переиспользуем компонент, чтобы у нас всё было как-то персистентно. Потом вот этот план недоступен .cto-memory/reports/verification-plan.json Остальные ответы [HITL-G-2-TECH-DESIGN-3042 · APPROVED]; D1=OPT-A; D2=A; D3=B; D4=A; D5=T-MOD; D6=A; Assumptions: all 3 confirmed Пока не запускай. Исправь вот эту ссылку на verification plan и дай мне, пожалуйста, этот план верификации."

## 1. Context & Repo Grounding
voice-lab pairs a React 19 SPA with an untouched Cloudflare Worker (/llm/v1/chat/completions proxy). Adding server/ persistent child-fact memory, ?parent hard-delete, and child voice/UI deletion via a zero-dep Node server (:8788) with atomic disk storage and FactStore/LLM ports fits the 60-90 min budget without new cloud accounts or frontend deps.

## 2. Options Considered
- Evaluated in `.cto-memory/reports/tech-decision-brief.json`

## 3. Decision & Rationale
- **Chosen Option:** OPT-A
- **Why:** Legal compliance for children's data requires complete removal from disk, logs, and active LLM context; because VoiceSession injects SYSTEM_PROMPT only at start, reconnecting immediately drops deleted facts from the live conversation.

## 4. Consequences, SPOFs & Reversibility
- **Consequences:** Documented in docs/ARCHITECTURE.md
- **Reversibility & Scale-Up Seam:** Controlled by a single reconnect-on-delete handler in App.tsx if future VoiceSession providers support dynamic context updates.
