# Modules

Diátaxis form: reference. This page answers what each code module is for, what it exports, what it may and may not import, which entities it owns and which tests cover it. Ids and how they connect: [README](README.md).

Each section is a directory and opens with its role. Fields on every entry: Exports, Depends on, Must not import, Owns, Tests, Part of, Watch out. "—" means none. Ids of other dimensions link to their page: [ARC](architecture.md), [ENT](entities.md).

## src/

The browser entry and the two pages that are not the instrument: the live page, the admin page, and the entry that picks between them.

### MOD-1 `src/main.tsx`

The entry. It renders one page, chosen by `pickRoute` from the query string, because GitHub Pages has no rewrites ([route.ts](../../src/lib/route.ts)).

- **Exports:** — ([main.tsx](../../src/main.tsx)).
- **Depends on:** `App`, `Admin`, `LipSyncBench`, `pickRoute` (MOD-2, MOD-3, MOD-33, MOD-6). It reads `VITE_PREVIEW` to tell a preview build from the real one.
- **Must not import:** —
- **Owns:** —
- **Tests:** none for the entry itself; [route.test.ts](../../src/lib/route.test.ts) covers the choice it makes.
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** `VITE_PREVIEW` is a convenience only. A pull request can rewrite this file, so the real protection is that previews are served from another origin ([main.tsx](../../src/main.tsx), comment above `preview`).

### MOD-2 `src/App.tsx`

The live page: the token gate, the engine lookup, the session lifecycle, the wording of start errors, the `?record` control and the scene composition.

- **Exports:** `App`, `startFailureMessage` ([App.tsx](../../src/App.tsx)).
- **Depends on:** MOD-11, MOD-22, MOD-21 (types), MOD-13, MOD-9, MOD-7, MOD-12 (type), MOD-8, MOD-16, MOD-26, MOD-29, MOD-28, MOD-30, MOD-32.
- **Must not import:** MOD-10. The admin client is only ever imported by the admin route ([adminKeys.ts](../../src/lib/adminKeys.ts), header comment).
- **Owns:** —
- **Tests:** [token-gate.test.tsx](../../src/token-gate.test.tsx) and [start-conversation.test.tsx](../../src/start-conversation.test.tsx). Both mock `tokenStore` and `createSession`.
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** The `TokenGate` docstring mentions "two audio knobs" the component does not render, and a lone "Detection knobs" comment sits above nothing ([App.tsx](../../src/App.tsx)). `App` never passes `functions` or `audio` to a Deepgram session, and never calls `sendText` or `injectAgentMessage`.

### MOD-3 `src/Admin.tsx`

The `?admin` page: two-step sign-in by Slack code, session restore, issue, list, engine switch, revoke and sign-out.

- **Exports:** `Admin` ([Admin.tsx](../../src/Admin.tsx)).
- **Depends on:** MOD-10, MOD-7, MOD-13, MOD-21 (type `Engine`), MOD-8, MOD-32, MOD-4.
- **Must not import:** MOD-9. That client carries the candidate's key; this page carries the admin session ([adminKeys.ts](../../src/lib/adminKeys.ts), header comment).
- **Owns:** —
- **Tests:** [admin.test.tsx](../../src/admin.test.tsx) and [admin-session.test.tsx](../../src/admin-session.test.tsx).
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** `AdminUnauthorized` is caught for every 401, so an expired session while issuing or revoking also shows "That code did not work." The page offers 2, 4 or 8 hours and sends no budget; it has no allowlist UI ([Admin.tsx](../../src/Admin.tsx), [adminKeys.ts](../../src/lib/adminKeys.ts) `createAdminClient`).

### MOD-4 `src/admin.css`

Styles for the admin page only ([admin.css](../../src/admin.css)).

- **Exports:** —
- **Depends on:** —
- **Must not import:** —
- **Owns:** —
- **Tests:** —
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** —

### MOD-5 `src/vite-env.d.ts`

One line that pulls in Vite's client types ([vite-env.d.ts](../../src/vite-env.d.ts)).

- **Exports:** —
- **Depends on:** `vite/client` types.
- **Must not import:** —
- **Owns:** —
- **Tests:** —
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** The `VITE_*` variables are not declared with their own types, so `import.meta.env.VITE_WORKER_URL` is typed loosely.

## src/lib/

Logic shared by the pages, with no drawing. The Worker clients, the config, the browser storage, the event vocabulary and the mouth signal path live here. The pipeline sessions have their own directory below.

### MOD-6 `src/lib/route.ts`

Chooses the page from the query string: `?admin`, then `?bench`, else the live page. On a preview build `?admin` gives the "not available" route.

- **Exports:** `Route`, `pickRoute` ([route.ts](../../src/lib/route.ts)).
- **Depends on:** —
- **Must not import:** —
- **Owns:** [ENT-18](entities.md)
- **Tests:** [route.test.ts](../../src/lib/route.test.ts)
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** `?record` is not a route. `App` reads it ([App.tsx](../../src/App.tsx)).

### MOD-7 `src/lib/config.ts`

Reads `VITE_WORKER_URL` (else a default Worker address) and `VITE_VIBE_TOKEN` (else the stored token). The page is `offline` with no URL or no token.

- **Exports:** `AppConfig`, `loadConfig` ([config.ts](../../src/lib/config.ts)).
- **Depends on:** —
- **Must not import:** —
- **Owns:** [ENT-17](entities.md)
- **Tests:** none import it. It is exercised only through `App` in [token-gate.test.tsx](../../src/token-gate.test.tsx).
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** The URL falls back with `??`, so a variable set to an empty string overrides the default ([config.ts](../../src/lib/config.ts) `loadConfig`). Whether the deploy sets it that way is under Open questions.

### MOD-8 `src/lib/tokenStore.ts`

Keeps two secrets in IndexedDB, encrypted with one non-extractable AES-GCM key. The key makes a copied database useless elsewhere; it does not stop script running on the same origin ([tokenStore.ts](../../src/lib/tokenStore.ts), header comment).

- **Exports:** `saveToken`, `loadToken`, `clearToken`, `saveAdminToken`, `loadAdminToken`, `clearAdminToken` ([tokenStore.ts](../../src/lib/tokenStore.ts)).
- **Depends on:** the browser's IndexedDB and WebCrypto.
- **Must not import:** —
- **Owns:** [ENT-14](entities.md)
- **Tests:** none. jsdom has no IndexedDB, so every page test mocks this module.
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** The "admin token" names and the "admin password" comment hold the admin session, not a password.

### MOD-9 `src/lib/transport.ts`

The candidate-side Worker client. Every call is a `POST` that carries the interview key in `x-vibe-token`.

- **Exports:** `TransportConfig`, `LlmMessage`, `Transport`, `WorkerError`, `createTransport` ([transport.ts](../../src/lib/transport.ts)).
- **Depends on:** MOD-21 (type `Engine`).
- **Must not import:** —
- **Owns:** [ENT-19](entities.md)
- **Tests:** [transport.test.ts](../../src/lib/transport.test.ts)
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** `LlmMessage` is exported and used nowhere in `src/`. This client must not carry the admin session; that is MOD-10's job.

### MOD-10 `src/lib/adminKeys.ts`

The admin API client: request and verify a code, issue, list, revoke, switch engine and sign out, plus three display helpers.

- **Exports:** `InterviewKey`, `IssuedKey`, `AdminClient`, `AdminUnauthorized`, `requestCode`, `verifyCode`, `createAdminClient`, `formatRemaining`, `formatSpend`, `nearBudget` ([adminKeys.ts](../../src/lib/adminKeys.ts)).
- **Depends on:** MOD-21 (type `Engine`).
- **Must not import:** —
- **Owns:** [ENT-20](entities.md)
- **Tests:** [adminKeys.test.ts](../../src/lib/adminKeys.test.ts)
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** Only the admin route may import it, which is why MOD-2 must not. It has no allowlist (`/admin/people`) calls and does not send a budget.

### MOD-11 `src/lib/events.ts`

The `EventBus`. `on` returns an unsubscribe function; a listener that throws is logged and does not stop the others.

- **Exports:** `EventBus` ([events.ts](../../src/lib/events.ts)).
- **Depends on:** MOD-12 (type).
- **Must not import:** —
- **Owns:** [ENT-8](entities.md)
- **Tests:** [events.test.ts](../../src/lib/events.test.ts)
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** —

### MOD-12 `src/lib/types.ts`

The event vocabulary shared by the pipeline and the scene.

- **Exports:** `StageName`, `STAGE_ORDER`, `TurnMetrics`, `SttWord`, `SttResult`, `PipelineEvent` ([types.ts](../../src/lib/types.ts)).
- **Depends on:** —
- **Must not import:** —
- **Owns:** [ENT-1](entities.md), [ENT-2](entities.md), [ENT-3](entities.md), [ENT-4](entities.md)
- **Tests:** none of its own; every pipeline and scene test uses it.
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** The doc comment on `TurnMetrics` says "TTFB", but the values are stage durations. The `turn-end` member of `PipelineEvent` is declared; no session emits it.

### MOD-13 `src/lib/engine.ts`

The engine labels for the admin page and the notice shown when a key is on the backup engine.

- **Exports:** `ENGINE_LABEL`, `BACKUP_ENGINE_NOTICE` ([engine.ts](../../src/lib/engine.ts)).
- **Depends on:** MOD-21 (type `Engine`).
- **Must not import:** —
- **Owns:** —
- **Tests:** none of its own. The notice text is asserted in [token-gate.test.tsx](../../src/token-gate.test.tsx).
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** Like MOD-7, it is reached in tests only through a page.

### MOD-14 `src/lib/persona.ts`

`SYSTEM_PROMPT`, the agent's role. It is sent at session start because the prompt configured on the ElevenLabs agent is not reachable from this code ([persona.ts](../../src/lib/persona.ts), header comment).

- **Exports:** `SYSTEM_PROMPT` ([persona.ts](../../src/lib/persona.ts)).
- **Depends on:** —
- **Must not import:** —
- **Owns:** —
- **Tests:** none of its own; both session tests import it ([agentSession.test.ts](../../src/lib/pipeline/agentSession.test.ts), [deepgramSession.test.ts](../../src/lib/pipeline/deepgramSession.test.ts)).
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** The role applies once, at session start. The agent must allow the override, or the connection is refused. Read more: [pipeline.md](../pipeline.md), "Who decides the role".

### MOD-15 `src/lib/coverage.ts`

`coveredMs`: the length of the union of intervals. Stages overlap, so adding their durations would count the same time twice ([coverage.ts](../../src/lib/coverage.ts)).

- **Exports:** `coveredMs` ([coverage.ts](../../src/lib/coverage.ts)).
- **Depends on:** —
- **Must not import:** —
- **Owns:** —
- **Tests:** [coverage.test.ts](../../src/lib/coverage.test.ts)
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** —

### MOD-16 `src/lib/recorder.ts`

Records `stt-result` and `agent-reply` lines off the bus, and turns handed in by `addTurn`, so a conversation can be exported. It is for the maintainers, not the product ([recorder.ts](../../src/lib/recorder.ts), header comment).

- **Exports:** `RecordedLine`, `RecordedConversation`, `Recorder`, `toFixtureJson`, `fixtureFilename` ([recorder.ts](../../src/lib/recorder.ts)).
- **Depends on:** MOD-11 (type), MOD-12 (type).
- **Must not import:** — (it never touches the pipeline).
- **Owns:** [ENT-15](entities.md)
- **Tests:** [recorder.test.ts](../../src/lib/recorder.test.ts). The page-level `?record` control is untested.
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** The names say "fixture", but the output is a browser download and not a bench fixture (MOD-33).

### MOD-17 `src/lib/mouthFrames.ts`

Which sprites exist and in what order each shape opens (the ladder). Read more: [mouth.md](../mouth.md) for thresholds and invariants.

- **Exports:** `Shape`, `FrameKey`, `MOUTH_SPRITES`, `HALF_SPRITES`, `QUARTER_SPRITES`, `ALL_SPRITES`, `LADDER`, `FRAME_KEYS`, `spriteOf`, `rungsOf` ([mouthFrames.ts](../../src/lib/mouthFrames.ts)).
- **Depends on:** —
- **Must not import:** the pipeline.
- **Owns:** [ENT-21](entities.md) (shared with MOD-18 and MOD-30).
- **Tests:** [mouthFrames.test.ts](../../src/scene/mouthFrames.test.ts) and [sprites.test.ts](../../src/scene/sprites.test.ts), both in `src/scene/`.
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** The `E*`, `U*` and `WQ*` sprites are on disk and in `ALL_SPRITES`, but `LADDER` never selects them.

### MOD-18 `src/lib/mouthFrame.ts`

The state machine that picks the frame: the level moves the mouth along a ladder, with a minimum hold time per frame.

- **Exports:** `LEVEL_FULL`, `LEVEL_FLOOR`, `MIN_FRAME_MS`, `MouthState`, `INITIAL`, `step`, `frameOf` ([mouthFrame.ts](../../src/lib/mouthFrame.ts)).
- **Depends on:** MOD-17.
- **Must not import:** the pipeline.
- **Owns:** [ENT-21](entities.md) (shared with MOD-17 and MOD-30).
- **Tests:** [mouthFrame.test.ts](../../src/lib/mouthFrame.test.ts)
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** —

### MOD-19 `src/lib/mouthLevel.ts`

How open the mouth should be, 0 to 1, from the spectrum of the audio playing. The bench and the live sessions share it, so both read the same number from the same audio ([mouthLevel.ts](../../src/lib/mouthLevel.ts), header comment).

- **Exports:** `mouthLevel`, `Desmoother`, `resampleToSdkLayout` ([mouthLevel.ts](../../src/lib/mouthLevel.ts)).
- **Depends on:** —
- **Must not import:** the pipeline.
- **Owns:** —
- **Tests:** [mouthLevel.test.ts](../../src/lib/mouthLevel.test.ts)
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** The comment on `resampleToSdkLayout` says only the bench needs it. [deepgramAudio.ts](../../src/lib/pipeline/deepgramAudio.ts) (MOD-25) imports it too.

### MOD-20 `src/lib/mouthShape.ts`

Picks one of five shapes from a spectrum.

- **Exports:** `shapeOf` ([mouthShape.ts](../../src/lib/mouthShape.ts)).
- **Depends on:** MOD-17 (type `Shape`).
- **Must not import:** the pipeline.
- **Owns:** —
- **Tests:** [mouthShape.test.ts](../../src/lib/mouthShape.test.ts)
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** —

## src/lib/pipeline/

The engine sessions. Both engines implement one contract (`VoiceSession`), so the page does not know which one runs. Nothing here may import `src/scene/*`: the pipeline does not know it is being drawn ([conventions.md](../conventions.md), "Module boundaries"; see [ARC-20](architecture.md)).

### MOD-21 `src/lib/pipeline/session.ts`

The engine-neutral contract.

- **Exports:** `Engine`, `SessionDeps`, `VoiceSession` ([session.ts](../../src/lib/pipeline/session.ts)).
- **Depends on:** types only: MOD-11, MOD-9, MOD-12.
- **Must not import:** `src/scene/*`.
- **Owns:** [ENT-5](entities.md), [ENT-6](entities.md), [ENT-7](entities.md)
- **Tests:** none of its own; both session tests cover it.
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** —

### MOD-22 `src/lib/pipeline/createSession.ts`

`createSession(engine, deps)`: a `DeepgramSession` for `"deepgram"`, an `AgentSession` otherwise.

- **Exports:** `createSession` ([createSession.ts](../../src/lib/pipeline/createSession.ts)).
- **Depends on:** MOD-23, MOD-24, MOD-21.
- **Must not import:** `src/scene/*`.
- **Owns:** —
- **Tests:** none. Both page tests mock it ([token-gate.test.tsx](../../src/token-gate.test.tsx), [start-conversation.test.tsx](../../src/start-conversation.test.tsx)).
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** —

### MOD-23 `src/lib/pipeline/agentSession.ts`

The ElevenLabs engine. It translates SDK callbacks into stage events and conditions the output spectrum for the mouth. Read more: [pipeline.md](../pipeline.md) for the stage mapping.

- **Exports:** `AgentSession`, `AgentSessionDeps` ([agentSession.ts](../../src/lib/pipeline/agentSession.ts)).
- **Depends on:** `@elevenlabs/client`, MOD-19, MOD-14, MOD-15, MOD-12, MOD-21.
- **Must not import:** `src/scene/*`. It is the only file in `src/` that imports `@elevenlabs/client` besides its own test.
- **Owns:** —
- **Tests:** [agentSession.test.ts](../../src/lib/pipeline/agentSession.test.ts)
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** `AgentSession.stop()` does not call `onEnded` itself. The SDK's `endSession()` fires `onDisconnect` with reason `"user"`, which does. `DeepgramSession.stop()` calls `onEnded("user")` directly, so the two engines report a user stop by different routes. `mouthSpectrum` returns `null` once the SDK's buffer has not changed for 250 ms (`FROZEN_MS`). Its test file is the one pipeline file that imports `scene/turnModel`.

### MOD-24 `src/lib/pipeline/deepgramSession.ts`

The Deepgram engine over one WebSocket. Read more: [pipeline.md](../pipeline.md), "Backup engine: Deepgram".

- **Exports:** `DeepgramSession`, `DEEPGRAM_AGENT_URL`, `ClientFunction`, `InjectBehavior`, `DeepgramSessionDeps`, `DEEPGRAM_MODELS` ([deepgramSession.ts](../../src/lib/pipeline/deepgramSession.ts)).
- **Depends on:** MOD-19, MOD-14, MOD-15, MOD-12, MOD-25, MOD-21.
- **Must not import:** `src/scene/*`.
- **Owns:** [ENT-24](entities.md) (shared with MOD-25).
- **Tests:** [deepgramSession.test.ts](../../src/lib/pipeline/deepgramSession.test.ts), with a fake socket and a fake `DeepgramAudio`.
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** `sendText`, `injectAgentMessage` and the client functions are implemented and tested, but nothing in the product reaches them. The message names were not checked against Deepgram's docs (see Open questions).

### MOD-25 `src/lib/pipeline/deepgramAudio.ts`

Browser audio for the Deepgram engine: microphone capture in 20 ms frames, gapless playback at 24 kHz, flush on barge-in, and a spectrum for the mouth.

- **Exports:** `DeepgramAudio`, `OUTPUT_RATE`, `createBrowserAudio` ([deepgramAudio.ts](../../src/lib/pipeline/deepgramAudio.ts)).
- **Depends on:** MOD-19 (`resampleToSdkLayout`).
- **Must not import:** `src/scene/*`.
- **Owns:** [ENT-24](entities.md) (shared with MOD-24).
- **Tests:** none for `createBrowserAudio`. The session test imports only the type.
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** —

## src/scene/ and src/bench/

`src/scene/` draws what the pipeline reports and holds the shared design tokens. `src/bench/` is the `?bench` page. No file in `src/scene/` imports `src/lib/pipeline/*` (see [ARC-20](architecture.md)).

### MOD-26 `src/scene/Waterfall.tsx`

The six-row scrolling canvas of stages. The input level and token counter are written straight to the DOM, in line with the rule that high-frequency data lives in refs ([conventions.md](../conventions.md), "High-frequency data").

- **Exports:** `Waterfall` ([Waterfall.tsx](../../src/scene/Waterfall.tsx)).
- **Depends on:** MOD-12, MOD-11, MOD-27.
- **Must not import:** `src/lib/pipeline/*`.
- **Owns:** —
- **Tests:** [render-count.test.tsx](../../src/scene/render-count.test.tsx)
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** Under jsdom `getContext` is null, so the draw loop never runs in tests.

### MOD-27 `src/scene/turnModel.ts`

`TurnModel`: spans per stage, the active stage, the token count (reset on `turn-start`), pruning and the visible window.

- **Exports:** `Span`, `TurnModel` ([turnModel.ts](../../src/scene/turnModel.ts)).
- **Depends on:** MOD-12 (types).
- **Must not import:** `src/lib/pipeline/*`.
- **Owns:** [ENT-22](entities.md)
- **Tests:** [turnModel.test.ts](../../src/scene/turnModel.test.ts)
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** —

### MOD-28 `src/scene/Transcript.tsx`

The transcript, written to the DOM: user rows from `stt-result`, agent tokens streaming into one row that `agent-reply` replaces, and `stage-error` rows.

- **Exports:** `Transcript` ([Transcript.tsx](../../src/scene/Transcript.tsx)).
- **Depends on:** MOD-11 (type).
- **Must not import:** `src/lib/pipeline/*`.
- **Owns:** —
- **Tests:** none.
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** —

### MOD-29 `src/scene/StageBreakdown.tsx`

The last turn's per-stage share of `totalMs`, the slowest stage, tokens and characters.

- **Exports:** `StageBreakdown` ([StageBreakdown.tsx](../../src/scene/StageBreakdown.tsx)).
- **Depends on:** MOD-12.
- **Must not import:** `src/lib/pipeline/*`.
- **Owns:** —
- **Tests:** [stage-breakdown.test.tsx](../../src/scene/stage-breakdown.test.tsx)
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** —

### MOD-30 `src/scene/Mouth.tsx`

The character's mouth. One `requestAnimationFrame` loop starts once, reads the spectrum through a `MouthSource`, and shows one opaque sprite at a time. It closes when the tab becomes hidden.

- **Exports:** `MouthSource`, `Mouth` ([Mouth.tsx](../../src/scene/Mouth.tsx)).
- **Depends on:** MOD-17, MOD-18, MOD-19, MOD-20.
- **Must not import:** `src/lib/pipeline/*`; it does not.
- **Owns:** [ENT-21](entities.md) (shared with MOD-17 and MOD-18).
- **Tests:** [mouth-liveness.test.tsx](../../src/scene/mouth-liveness.test.tsx)
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** It imports four `lib/mouth*` modules, which the literal wording of `CLAUDE.md` rule 2 ("only `types.ts` and `events.ts`") does not list. See [ARC-20](architecture.md); no ruling is given here.

### MOD-31 `src/scene/decodePng.ts`

A minimal Node-only PNG decoder (8 bit, one IDAT stream) for the tests that measure sprites, so the repository adds no decoder dependency ([decodePng.ts](../../src/scene/decodePng.ts), header comment).

- **Exports:** `Bitmap`, `decodePng`, `loadSprite`, `mouthLuma` ([decodePng.ts](../../src/scene/decodePng.ts)).
- **Depends on:** `node:fs`, `node:zlib`.
- **Must not import:** — (browser code must never import it).
- **Owns:** [ENT-23](entities.md)
- **Tests:** used by [sprites.test.ts](../../src/scene/sprites.test.ts) and [mouthFrames.test.ts](../../src/scene/mouthFrames.test.ts); it has no test of its own.
- **Part of:** [ARC-19](architecture.md)
- **Watch out:** It reads only the kind of PNG the sprite builder writes.

### MOD-32 `src/scene/tokens.css`

The design tokens shared by the three pages ([tokens.css](../../src/scene/tokens.css)).

- **Exports:** —
- **Depends on:** —
- **Must not import:** —
- **Owns:** —
- **Tests:** —
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** [App.tsx](../../src/App.tsx), [Admin.tsx](../../src/Admin.tsx) and [LipSyncBench.tsx](../../src/bench/LipSyncBench.tsx) each import it.

### MOD-33 `src/bench/LipSyncBench.tsx`

The `?bench` page. It replays one of three hard-coded fixtures (JSON and MP3 from `public/fixtures/`) through a Web Audio analyser, the same `Desmoother` and the real `Mouth`, and shows level, shape and frame readouts.

- **Exports:** `LipSyncBench` ([LipSyncBench.tsx](../../src/bench/LipSyncBench.tsx)).
- **Depends on:** MOD-30, MOD-19, MOD-20, MOD-32, MOD-34.
- **Must not import:** —
- **Owns:** [ENT-16](entities.md)
- **Tests:** none.
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** The fixture list is the `FIXTURES` array in this file; adding one means a JSON file, an MP3 and an edit here. A `?record` download does not fit this shape.

### MOD-34 `src/bench/bench.css`

Styles for the bench page ([bench.css](../../src/bench/bench.css)).

- **Exports:** —
- **Depends on:** —
- **Must not import:** —
- **Owns:** —
- **Tests:** —
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** —

## worker/

The Cloudflare Worker: routing, sign-in, the address guard and the LLM proxy. The operator doc is [worker/README.md](../../worker/README.md). Routing order in `fetch`: origin check, `OPTIONS`, `/admin/signin`, `/admin/verify` and `/admin/signout`, other `/admin/*` (session or bootstrap), `/llm/v1/*`, then `POST` only for `/engine`, `/agent/token` and `/deepgram-token` ([index.js](../../worker/index.js)).

### MOD-35 `worker/index.js`

The entry: routing, origins and CORS, interview keys, the engine and token endpoints. It re-exports both Durable Object classes from the entry module.

- **Exports:** default `{ fetch }`, `AddressGuard`, `LlmBudget` ([index.js](../../worker/index.js)).
- **Depends on:** MOD-36, MOD-37, MOD-38.
- **Must not import:** —
- **Owns:** [ENT-9](entities.md)
- **Tests:** [index.test.js](../../worker/index.test.js) covers routing, origins, keys, engines, sign-in end to end, sign-out, limits and people. [llm.test.js](../../worker/llm.test.js) also calls it through `worker.fetch`.
- **Part of:** [ARC-3](architecture.md)
- **Watch out:** A comment above the `/admin/*` routes says "Guarded by ADMIN_TOKEN". It is stale: key routes take a signed-in session only, and `ADMIN_TOKEN` opens `/admin/people*` only. A test asserts the bootstrap password is refused on `/admin/keys` ([index.test.js](../../worker/index.test.js)). `npm run build` does not type-check this directory, and its tests run in jsdom from the repository root.

### MOD-36 `worker/signin.js`

Sign-in by Slack code, sessions, the allowlist, and helpers shared with the other modules.

- **Exports:** `SESSION_TTL_SECONDS`, `clientIp`, `withinLimit`, `sha256`, `requestCode`, `verifyCode`, `sessionEmail`, `endSession`, `listPeople`, `addPerson`, `removePerson` ([signin.js](../../worker/signin.js)). `slackDm` and `alertAdmins` are private.
- **Depends on:** MOD-37.
- **Must not import:** —
- **Owns:** [ENT-10](entities.md), [ENT-11](entities.md)
- **Tests:** none directly. [index.test.js](../../worker/index.test.js) drives the exports through `worker.fetch`.
- **Part of:** [ARC-3](architecture.md)
- **Watch out:** Requests over the per-address `SIGNIN_LIMIT` still answer `{ok: true}`, because the check runs after the response.

### MOD-37 `worker/guard.js`

The limits for codes and key minting, the pure operations `issue`, `verify` and `mint`, the `AddressGuard` class, and `guard`, the function that calls it.

- **Exports:** `CODE_TTL_MS`, `MAX_TRIES`, `CODE_LIMIT`, `CODE_LIMIT_WINDOW_MS`, `CODES_PER_DAY`, `ALERT_THRESHOLD`, `ALERT_WINDOW_MS`, `KEYS_PER_HOUR`, `issue`, `verify`, `mint`, `AddressGuard`, `guard` ([guard.js](../../worker/guard.js)).
- **Depends on:** —
- **Must not import:** `cloudflare:workers`. `AddressGuard` is a plain class with a `fetch` method for that reason: the test runner cannot import that module ([guard.js](../../worker/guard.js), comment above the class).
- **Owns:** [ENT-12](entities.md)
- **Tests:** [index.test.js](../../worker/index.test.js) runs the real class over a synchronous fake store.
- **Part of:** [ARC-3](architecture.md)
- **Watch out:** The code relies on `storage.kv` being synchronous, so each check-and-increment is atomic ([guard.js](../../worker/guard.js), header comment). There is no alarm, so an address's rows stay.

### MOD-38 `worker/llm.js`

The OpenRouter proxy for candidates and the `LlmBudget` Durable Object.

- **Exports:** `LLM_PATHS`, `MAX_BUDGET_USD`, `DEFAULT_BUDGET_USD`, `DEFAULT_MODELS`, `DEFAULT_MAX_TOKENS`, `MAX_BODY_BYTES`, `CEILING_USD_PER_TOKEN`, `allowedModels`, `budgetUsdOf`, `parseBudget`, `LlmBudget`, `spentUsd`, `handleLlm` ([llm.js](../../worker/llm.js)).
- **Depends on:** MOD-36 (`clientIp`, `sha256`, `withinLimit`).
- **Must not import:** —
- **Owns:** [ENT-13](entities.md)
- **Tests:** [llm.test.js](../../worker/llm.test.js)
- **Part of:** [ARC-3](architecture.md)
- **Watch out:** The proxy runs before the engine check, so a key on either engine reaches it.

### MOD-39 `worker/wrangler.toml`

The Worker's configuration: name, entry, observability, `[vars]`, the KV namespace `KEYS`, seven rate limiters, the Durable Object bindings `GUARD` and `LLM_BUDGET` and their SQLite migrations ([wrangler.toml](../../worker/wrangler.toml)).

- **Exports:** —
- **Depends on:** —
- **Must not import:** —
- **Owns:** [ENT-25](entities.md)
- **Tests:** [previews.test.js](../../worker/previews.test.js) parses the origin lists; [index.test.js](../../worker/index.test.js) asserts the token limits.
- **Part of:** [ARC-3](architecture.md)
- **Watch out:** Changing a var is a deploy. Secrets are not in this file.

## tools/, scripts/, .github/

Maintainer tooling that is not part of the shipped app: a sprite builder, a key audit, and the CI and delivery workflows.

### MOD-40 `tools/build-face-sprites.py`

Python (Pillow) that composites generated frames into the sprites in `public/face/`: one shared background, the mouth region pasted through a blurred mask, one palette for all frames ([build-face-sprites.py](../../tools/build-face-sprites.py), docstring).

- **Exports:** —
- **Depends on:** Pillow.
- **Must not import:** —
- **Owns:** —
- **Tests:** nothing runs it. [sprites.test.ts](../../src/scene/sprites.test.ts) verifies its output.
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** A maintainer runs it by hand.

### MOD-41 `scripts/audit-keys.mjs`

A read-only audit of the live interview keys for a signed-in admin.

- **Exports:** `concerns`, `auditLines` ([audit-keys.mjs](../../scripts/audit-keys.mjs)).
- **Depends on:** the admin API of the Worker.
- **Must not import:** —
- **Owns:** —
- **Tests:** [audit-keys.test.mjs](../../scripts/audit-keys.test.mjs) covers `concerns` and `auditLines` only.
- **Part of:** [ARC-8](architecture.md)
- **Watch out:** It sends an `Origin` (`ADMIN_ORIGIN`, default the Pages origin) because the admin API refuses calls without one. It prints the hint, never the key.

### MOD-42 `.github/scripts/unpack-artifact.py`

Unpacks a fork preview's artifact, which is untrusted. It accepts only `pr`, `sha` and regular files under `site/`, and rejects the whole artifact on anything else rather than skipping entries ([unpack-artifact.py](../../.github/scripts/unpack-artifact.py), docstring).

- **Exports:** —
- **Depends on:** —
- **Must not import:** —
- **Owns:** —
- **Tests:** none.
- **Part of:** [ARC-17](architecture.md)
- **Watch out:** Its limits are 5000 files and 200 MB (`MAX_FILES`, `MAX_TOTAL_BYTES`).

### MOD-43 Check workflows: `ci.yml`, `analysis.yml`

CI builds and tests; analysis scans the workflows and the dependencies.

- **Exports:** —
- **Depends on:** —
- **Must not import:** —
- **Owns:** —
- **Tests:** —
- **Part of:** [ARC-15](architecture.md)
- **Watch out:** [ci.yml](../../.github/workflows/ci.yml) runs on pushes to `main` and on every pull request, and runs `npm run build` then `npm test`. [analysis.yml](../../.github/workflows/analysis.yml) runs zizmor on pull requests and on pushes to `main`; the dependency review runs on pull requests only.

### MOD-44 Deploy workflows: `deploy.yml`, `worker.yml`

Both start after a successful CI run on `main`, or by hand. `deploy.yml` publishes the frontend to Pages; `worker.yml` deploys `worker/`.

- **Exports:** —
- **Depends on:** MOD-43 (the `CI` workflow run).
- **Must not import:** —
- **Owns:** —
- **Tests:** [previews.test.js](../../worker/previews.test.js) asserts that only `deploy.yml` checks out this repository's `gh-pages` branch.
- **Part of:** [ARC-16](architecture.md)
- **Watch out:** [worker.yml](../../.github/workflows/worker.yml) deploys only when `git diff HEAD~1 HEAD` touches `worker/` or the run was started by hand, and it has `cancel-in-progress: true`. A run cancelled by a newer run whose commit did not touch `worker/` could leave that change undeployed (see Open questions).

### MOD-45 Preview workflows: `preview.yml`, `preview-pr-build.yml`, `preview-pr-deploy.yml`, `preview-pr-cleanup.yml`

Branch previews, and fork-pull-request previews in three steps: build without secrets, publish after the artifact is validated, remove on close. Read more: [deploy.md](../deploy.md).

- **Exports:** —
- **Depends on:** MOD-42.
- **Must not import:** —
- **Owns:** —
- **Tests:** [previews.test.js](../../worker/previews.test.js) asserts the preview origins sit in `PREVIEW_ORIGINS` and not in `ALLOWED_ORIGINS`.
- **Part of:** [ARC-17](architecture.md)
- **Watch out:** [preview-pr-build.yml](../../.github/workflows/preview-pr-build.yml) is the only one that unsets an empty `VITE_WORKER_URL`; [deploy.yml](../../.github/workflows/deploy.yml) and [preview.yml](../../.github/workflows/preview.yml) pass the variable as it is.

## Root files and assets

Files at the root and under `public/` that the modules above depend on.

### MOD-46 Root files and assets: `index.html`, `vite.config.ts`, `tsconfig.json`, `AGENTS.md`, `public/face/`, `public/fixtures/`

The page shell, the build and test config, and the images and fixtures the code loads.

- **Exports:** —
- **Depends on:** —
- **Must not import:** —
- **Owns:** —
- **Tests:** [sprites.test.ts](../../src/scene/sprites.test.ts) reads `public/face/`.
- **Part of:** [ARC-2](architecture.md)
- **Watch out:** [index.html](../../index.html) mounts `#root` and loads `src/main.tsx`. [vite.config.ts](../../vite.config.ts) sets the base path (`BASE_PATH`, default `/voice-lab/`), the jsdom test environment, and excludes `.claude/`. [tsconfig.json](../../tsconfig.json) includes `src` only, so `npm run build` does not type-check `worker/`, `scripts/` or `tools/`. [AGENTS.md](../../AGENTS.md) points to `CLAUDE.md`. `public/face/` holds 25 PNGs; `public/fixtures/` holds three JSON and MP3 pairs.

## server/, src/kids/, src/guardian/ (Talk to Kids)

The local kids server, its text processing and the two pages that use it. Written in parallel with this page: the entries state the contract-level job from the readiness file, and the exact surface is in the source once it lands. Architecture: [ARC-23](architecture.md) to [ARC-25](architecture.md).

### MOD-47 `server/index.ts`

The entry of the local kids server: reads `KIDS_PORT` (default 8790) and `KIDS_DATA`, builds the store and the app, listens.

- **Exports:** — ([index.ts](../../server/index.ts)).
- **Depends on:** MOD-48, MOD-49.
- **Must not import:** `src/`; no npm packages.
- **Owns:** —
- **Tests:** none planned for the entry.
- **Part of:** [ARC-23](architecture.md)
- **Watch out:** started by the `server` script in [package.json](../../package.json), on Node type stripping.

### MOD-48 `server/app.ts`

The HTTP app: routes, CORS, the parent and kid authorisation checks and the calls into the processing modules.

- **Exports:** the app factory ([app.ts](../../server/app.ts)).
- **Depends on:** MOD-49 to MOD-52, MOD-54 to MOD-57, MOD-53 (types).
- **Must not import:** `src/`.
- **Owns:** the route table in [contract.ts](../../server/contract.ts).
- **Tests:** none yet; the end-to-end smoke run is the only check so far (see [talk-to-kids](../talk-to-kids.md)).
- **Part of:** [ARC-23](architecture.md), [ARC-24](architecture.md)
- **Watch out:** every kid route answers 401 `device-changed` when the recomputed device id differs from the session's.

### MOD-49 `server/store.ts`

Persistence: one JSON file written atomically, and an in-memory store for tests behind the same interface.

- **Exports:** the store interface and both implementations ([store.ts](../../server/store.ts)).
- **Depends on:** MOD-53 (types), `node:fs`.
- **Must not import:** MOD-48.
- **Owns:** the stored records of ENT-26 to ENT-29 and ENT-31.
- **Tests:** none yet; the end-to-end smoke run is the only check so far (see [talk-to-kids](../talk-to-kids.md)).
- **Part of:** [ARC-23](architecture.md)
- **Watch out:** a single file suits a local tool, not concurrent writers (A2).

### MOD-50 `server/identity.ts`

Passwords, tokens and sessions: scrypt hashing, random tokens, sha256 of tokens, session expiry.

- **Exports:** see [identity.ts](../../server/identity.ts).
- **Depends on:** `node:crypto`, MOD-53 (types).
- **Must not import:** MOD-49.
- **Owns:** ENT-28, ENT-29 (creation and checking).
- **Tests:** none yet; the end-to-end smoke run is the only check so far (see [talk-to-kids](../talk-to-kids.md)).
- **Part of:** [ARC-24](architecture.md)
- **Watch out:** only the sha256 of a token is stored, never the token.

### MOD-51 `server/fingerprint.ts`

Computes the device id: sha256 of the normalised `DeviceAttributes` plus the IP prefix (/24 for IPv4, /64 for IPv6).

- **Exports:** see [fingerprint.ts](../../server/fingerprint.ts).
- **Depends on:** `node:crypto`, MOD-53 (types).
- **Must not import:** MOD-48.
- **Owns:** ENT-30 (the device id).
- **Tests:** none yet; the end-to-end smoke run is the only check so far (see [talk-to-kids](../talk-to-kids.md)).
- **Part of:** [ARC-24](architecture.md)
- **Watch out:** a kid who changes network gets a new device id and must enter the password again.

### MOD-52 `server/http.ts`

Small HTTP helpers on `node:http`: JSON body reading, JSON replies, the `ApiError` shape and CORS headers.

- **Exports:** see [http.ts](../../server/http.ts).
- **Depends on:** `node:http`, MOD-53 (types).
- **Must not import:** MOD-49.
- **Owns:** —
- **Tests:** none yet; the end-to-end smoke run is the only check so far (see [talk-to-kids](../talk-to-kids.md)).
- **Part of:** [ARC-23](architecture.md)
- **Watch out:** the allowed origins are listed in [contract.ts](../../server/contract.ts).

### MOD-53 `server/contract.ts`

The shared contract: types, the signatures of the processing modules (as comments), the HTTP API and the constants `API_PREFIX` and `DEFAULT_PORT`.

- **Exports:** the types of ENT-26 to ENT-36, the request and response types, `API_PREFIX`, `DEFAULT_PORT` ([contract.ts](../../server/contract.ts)).
- **Depends on:** —
- **Must not import:** anything.
- **Owns:** ENT-26 to ENT-36 (definitions).
- **Tests:** none; `tsc -b` checks it.
- **Part of:** [ARC-23](architecture.md), [ARC-25](architecture.md)
- **Watch out:** erasable TypeScript only (no enums, namespaces, parameter properties), because Node strips the types.

### MOD-54 `server/processing/analyze.ts`

`analyzeUtterance(text, ctx)`: sentiment, topics, importance and the branch decision (continue, new branch by topic or sentiment shift, return to an earlier branch).

- **Exports:** `analyzeUtterance` ([analyze.ts](../../server/processing/analyze.ts)).
- **Depends on:** MOD-53 (types).
- **Must not import:** MOD-49, MOD-48.
- **Owns:** —
- **Tests:** none yet; the end-to-end smoke run is the only check so far (see [talk-to-kids](../talk-to-kids.md)).
- **Part of:** [ARC-23](architecture.md)
- **Watch out:** a heuristic: a sentiment word list, keyword topics and Jaccard overlap, no LLM call (A1).

### MOD-55 `server/processing/compress.ts`

`compress(conv, kid, now, opts)`: folds older live nodes into a summary of at most three sentences and keeps the pinned topics.

- **Exports:** `compress` ([compress.ts](../../server/processing/compress.ts)).
- **Depends on:** MOD-53 (types).
- **Must not import:** MOD-49, MOD-48.
- **Owns:** ENT-35 (builds it).
- **Tests:** none yet; the end-to-end smoke run is the only check so far (see [talk-to-kids](../talk-to-kids.md)).
- **Part of:** [ARC-23](architecture.md)
- **Watch out:** defaults are 12 live nodes to trigger and the newest 6 kept verbatim. Forgotten nodes are not counted and not summarised.

### MOD-56 `server/processing/tree.ts`

The conversation tree: `newConversation`, `appendUtterance`, `markForDeletion`, `unmark`, `deleteMarked`, `forget`, `kidView` and `NotFoundError`.

- **Exports:** the functions above ([tree.ts](../../server/processing/tree.ts)).
- **Depends on:** MOD-54, MOD-55, MOD-53 (types).
- **Must not import:** MOD-49, MOD-48.
- **Owns:** ENT-31 to ENT-34 (creates and changes them).
- **Tests:** none yet; the end-to-end smoke run is the only check so far (see [talk-to-kids](../talk-to-kids.md)).
- **Part of:** [ARC-23](architecture.md)
- **Watch out:** mutates the conversation it is given. A node delete re-parents the node's children; a branch delete removes its descendant branches too.

### MOD-57 `server/processing/instructions.ts`

`buildKidInstructions(kid, conv)` writes the agent's instructions for ages 6 to 12 from the profile, the pinned topics and the sub-instructions; `deriveSubInstruction(deleted, now, ids)` makes a sub-instruction from deleted nodes.

- **Exports:** `buildKidInstructions`, `deriveSubInstruction` ([instructions.ts](../../server/processing/instructions.ts)).
- **Depends on:** MOD-53 (types).
- **Must not import:** MOD-49, MOD-48.
- **Owns:** ENT-36 (creates it).
- **Tests:** none yet; the end-to-end smoke run is the only check so far (see [talk-to-kids](../talk-to-kids.md)).
- **Part of:** [ARC-23](architecture.md)
- **Watch out:** forgotten and deleted content is left out of the instructions.

### MOD-58 `src/kids/KidPage.tsx`

The kid's page: link info, password entry (kept in `sessionStorage`), the talk and the forget control.

- **Exports:** `KidPage` ([KidPage.tsx](../../src/kids/KidPage.tsx)).
- **Depends on:** MOD-59, MOD-60, MOD-61, MOD-2, MOD-53 (types).
- **Must not import:** MOD-10 (admin client), `src/guardian/`.
- **Owns:** —
- **Tests:** in `src/kids/`, planned as [KidPage.test.tsx](../../src/kids/KidPage.test.tsx).
- **Part of:** [ARC-25](architecture.md)
- **Watch out:** a 401 `device-changed` sends the kid back to the password step.

### MOD-59 `src/kids/kidApi.ts`

The kid's client for the server: link info, session, instructions, messages, conversation, forget. Sends `x-kid-session` and `x-device`.

- **Exports:** see [kidApi.ts](../../src/kids/kidApi.ts).
- **Depends on:** MOD-60, MOD-53 (types).
- **Must not import:** MOD-10, MOD-63.
- **Owns:** —
- **Tests:** [kidApi.test.ts](../../src/kids/kidApi.test.ts).
- **Part of:** [ARC-25](architecture.md)
- **Watch out:** the server URL comes from `VITE_KIDS_SERVER_URL`.

### MOD-60 `src/kids/fingerprint.ts`

Collects `DeviceAttributes` in the browser (user agent, platform, language, time zone, screen, cores).

- **Exports:** see [fingerprint.ts](../../src/kids/fingerprint.ts).
- **Depends on:** MOD-53 (types).
- **Must not import:** MOD-51 (server code stays out of the bundle).
- **Owns:** ENT-30 (browser side).
- **Tests:** [fingerprint.test.ts](../../src/kids/fingerprint.test.ts).
- **Part of:** [ARC-25](architecture.md)
- **Watch out:** the server adds the IP prefix; the browser cannot.

### MOD-61 `src/kids/capture.ts`

Turns the voice session's events into messages for the server: kid speech and agent speech, posted in order.

- **Exports:** see [capture.ts](../../src/kids/capture.ts).
- **Depends on:** MOD-59, MOD-21 (event types).
- **Must not import:** the scene.
- **Owns:** —
- **Tests:** [capture.test.ts](../../src/kids/capture.test.ts).
- **Part of:** [ARC-25](architecture.md)
- **Watch out:** it hangs on the optional `onEvent` prop of `App` (see MOD-65).

### MOD-62 `src/guardian/GuardianPage.tsx`

The parent's page: sign up or in, create a kid, set the link password, copy the kid link, list conversations, mark, unmark and delete.

- **Exports:** `GuardianPage` ([GuardianPage.tsx](../../src/guardian/GuardianPage.tsx)).
- **Depends on:** MOD-63, MOD-64, MOD-53 (types).
- **Must not import:** MOD-10, `src/kids/`.
- **Owns:** —
- **Tests:** [`guardian.test.tsx`](../../src/guardian/guardian.test.tsx).
- **Part of:** [ARC-25](architecture.md)
- **Watch out:** where the bearer token is kept is not settled (see Open questions).

### MOD-63 `src/guardian/guardianApi.ts`

The parent's client for the server, sending the bearer token.

- **Exports:** see [guardianApi.ts](../../src/guardian/guardianApi.ts).
- **Depends on:** MOD-53 (types).
- **Must not import:** MOD-59.
- **Owns:** —
- **Tests:** [`guardian.test.tsx`](../../src/guardian/guardian.test.tsx).
- **Part of:** [ARC-25](architecture.md)
- **Watch out:** separate from the admin client MOD-10 on purpose, like the live and admin clients ([ARC-2](architecture.md)).

### MOD-64 `src/guardian/ConversationTree.tsx`

Draws one conversation as a tree of branches and nodes, flags forgotten and marked nodes, and offers mark and unmark.

- **Exports:** `ConversationTree` ([ConversationTree.tsx](../../src/guardian/ConversationTree.tsx)).
- **Depends on:** MOD-53 (types).
- **Must not import:** MOD-63 (it takes callbacks).
- **Owns:** —
- **Tests:** [`guardian.test.tsx`](../../src/guardian/guardian.test.tsx).
- **Part of:** [ARC-25](architecture.md)
- **Watch out:** the guardian sees forgotten nodes, flagged; the kid never does.

### MOD-65 Changes to existing modules for Talk to Kids

Four small changes to modules that keep their own entries unedited. [`route.ts`](../../src/lib/route.ts) (MOD-6) gains two routes, for `?guardian` and `?kid=<token>`. [`main.tsx`](../../src/main.tsx) (MOD-1) renders `GuardianPage` and `KidPage` for them. [`App.tsx`](../../src/App.tsx) (MOD-2) takes optional props `systemPrompt` and `onEvent`. `SessionDeps` in [`session.ts`](../../src/lib/pipeline/session.ts) (MOD-21) gains an optional `systemPrompt`, used by [`agentSession.ts`](../../src/lib/pipeline/agentSession.ts) (MOD-23) and [`deepgramSession.ts`](../../src/lib/pipeline/deepgramSession.ts) (MOD-24).

- **Exports:** —
- **Depends on:** MOD-58, MOD-62 (from `main.tsx`).
- **Must not import:** —
- **Owns:** —
- **Tests:** [route.test.ts](../../src/lib/route.test.ts); the session tests of MOD-23 and MOD-24.
- **Part of:** [ARC-2](architecture.md), [ARC-25](architecture.md)
- **Watch out:** the old entries do not mention these changes; read this one with them. Without `systemPrompt` the sessions behave as before.

## Open questions

- Do the Deepgram message names in `deepgramSession.ts` match the current Deepgram Voice Agent docs? The repository has no vendor reference. [deepgramSession.ts](../../src/lib/pipeline/deepgramSession.ts) (MOD-24)
- Are `sendText`, `injectAgentMessage`, the client functions, the unused `LlmMessage` and the unselected `E*`, `U*`, `WQ*` sprites kept on purpose? Nothing in the product reaches them. [deepgramSession.ts](../../src/lib/pipeline/deepgramSession.ts), [transport.ts](../../src/lib/transport.ts), [mouthFrames.ts](../../src/lib/mouthFrames.ts) (MOD-24, MOD-9, MOD-17)
- Is the `cancel-in-progress` skip in `worker.yml` intended? [worker.yml](../../.github/workflows/worker.yml) (MOD-44)
- Is the repository variable `VITE_WORKER_URL` set and non-empty for `deploy.yml` and `preview.yml`? If it is empty and Vite exposes it as `""`, `loadConfig` takes the empty string and the page stays offline. The comment in [preview-pr-build.yml](../../.github/workflows/preview-pr-build.yml) asserts the Vite behaviour; the repository does not show it. (MOD-7, MOD-45)
- Is `Mouth.tsx` importing the `lib/mouth*` modules an accepted reading of `CLAUDE.md` rule 2? [CLAUDE.md](../../CLAUDE.md), [conventions.md](../conventions.md) (MOD-30)
- Are the file names and exports of MOD-47 to MOD-65 the ones that landed, and where does `GuardianPage` keep the bearer token? They were written from the readiness file while the code streams ran. [talk-to-kids.md](../talk-to-kids.md) (MOD-47 to MOD-65)
