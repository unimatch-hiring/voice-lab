# Entities

Diátaxis form: reference. This page answers what each data type and stored record is, where it is defined, who makes and reads it, and where it lives. Ids and how they connect: [README](README.md).

## Pipeline vocabulary

The shared language between the two engines and the scene: the pipeline writes it, the scene reads it, and neither imports the other (see [ARC-20](architecture.md)). What each stage means per engine is in [pipeline.md](../pipeline.md).

### ENT-1 `StageName` and `STAGE_ORDER`

Six stage names, and the one order in which every view lists them. The order is a constant, so rows and breakdown lines never depend on which stage arrived first ([types.ts](../../src/lib/types.ts): `StageName`, `STAGE_ORDER`).

- **Fields:** `StageName` is `"capture" | "vad" | "stt" | "llm" | "tts" | "playback"`. `STAGE_ORDER` is a `readonly StageName[]` in that order.
- **Defined in:** [MOD-12](modules.md) ([types.ts](../../src/lib/types.ts)).
- **Created by:** constants in the module; nothing builds them at run time.
- **Consumed by:** `Waterfall` for row order and colour ([Waterfall.tsx](../../src/scene/Waterfall.tsx)), `StageBreakdown` for line order ([StageBreakdown.tsx](../../src/scene/StageBreakdown.tsx)), `TurnModel` through `Span.stage` ([turnModel.ts](../../src/scene/turnModel.ts)), and both sessions.
- **Lifecycle:** fixed for the life of the page.
- **Persisted:** no, apart from the stage names inside a recording (ENT-15).
- **Watch out:** `vad` is only ever opened on the ElevenLabs engine; Deepgram has no speech-probability event, so that row stays empty ([pipeline.md](../pipeline.md)).

### ENT-2 `TurnMetrics`

What one finished turn cost, per stage, plus its wall-clock total ([types.ts](../../src/lib/types.ts): `TurnMetrics`).

- **Fields:** `stages: Partial<Record<StageName, number>>`, `totalMs: number`, `llmTokens: number`, `ttsChars: number`.
- **Defined in:** [MOD-12](modules.md) ([types.ts](../../src/lib/types.ts)).
- **Created by:** each session, when a stage closes into `capture`: it hands over a copy through `onTurn` and starts a fresh one ([agentSession.ts](../../src/lib/pipeline/agentSession.ts): `openStage`; [deepgramSession.ts](../../src/lib/pipeline/deepgramSession.ts): `openStage`).
- **Consumed by:** `App`, which keeps the latest in state for `StageBreakdown` and passes each to `Recorder.addTurn` ([App.tsx](../../src/App.tsx): `sessionDeps`; [recorder.ts](../../src/lib/recorder.ts): `Recorder.addTurn`).
- **Lifecycle:** one per completed turn; the next turn replaces it on screen.
- **Persisted:** only inside a `?record` download (ENT-15).
- **Watch out:**
  - The doc comment says "TTFB", but `stages` hold summed open-to-close durations in milliseconds, and every `stage-end` carries `ttfbMs: 0` ([agentSession.ts](../../src/lib/pipeline/agentSession.ts): `closeLane`; [deepgramSession.ts](../../src/lib/pipeline/deepgramSession.ts): `closeLane`).
  - `totalMs` is `coveredMs` of the turn's intervals, so it is less than the sum when stages overlap ([coverage.ts](../../src/lib/coverage.ts): `coveredMs`).
  - `llmTokens` counts `onAgentChatResponsePart` events on ElevenLabs and is never incremented on Deepgram. `ttsChars` sums the length of the agent's replies.

### ENT-3 `SttWord` and `SttResult`

A user transcript, with room for word timings ([types.ts](../../src/lib/types.ts): `SttWord`, `SttResult`).

- **Fields:** `SttWord` is `text`, `start` and `end` in seconds, and `confidence` from 0 to 1. `SttResult` is `text` and `words: SttWord[]`.
- **Defined in:** [MOD-12](modules.md) ([types.ts](../../src/lib/types.ts)).
- **Created by:** both sessions, when the user's transcript arrives ([agentSession.ts](../../src/lib/pipeline/agentSession.ts): `onMessage`; [deepgramSession.ts](../../src/lib/pipeline/deepgramSession.ts): `ConversationText` handling).
- **Consumed by:** `Transcript` ([Transcript.tsx](../../src/scene/Transcript.tsx)) and `Recorder` ([recorder.ts](../../src/lib/recorder.ts)), both through the `stt-result` event (ENT-4).
- **Lifecycle:** one per user utterance; not kept after the event is delivered.
- **Persisted:** only the text, in a recording (ENT-15).
- **Watch out:** both sessions send `words: []`, so `SttWord` is never populated at run time.

### ENT-4 `PipelineEvent`

The union of everything a session publishes for the scene ([types.ts](../../src/lib/types.ts): `PipelineEvent`).

- **Fields:** nine kinds. `turn-start {at}`, `stage-start {stage, at}`, `stage-end {stage, at, ttfbMs}`, `stage-error {stage, at, message}`, `stt-result {result}`, `llm-token {token, at}`, `agent-reply {text, at}`, `audio-level {rms, at}`, `turn-end {at, metrics}`.
- **Defined in:** [MOD-12](modules.md) ([types.ts](../../src/lib/types.ts)).
- **Created by:** `AgentSession` and `DeepgramSession`, on the bus ([agentSession.ts](../../src/lib/pipeline/agentSession.ts), [deepgramSession.ts](../../src/lib/pipeline/deepgramSession.ts)).
- **Consumed by:** `TurnModel` through `Waterfall`, `Transcript` and `Recorder` ([Waterfall.tsx](../../src/scene/Waterfall.tsx), [Transcript.tsx](../../src/scene/Transcript.tsx), [recorder.ts](../../src/lib/recorder.ts)).
- **Lifecycle:** synchronous fan-out; an event exists only while the listeners run.
- **Persisted:** no.
- **Watch out:**
  - `turn-end` is declared and nothing emits it. Turn metrics arrive by the `onTurn` callback (ENT-6), so a subscription to `turn-end` records nothing ([recorder.ts](../../src/lib/recorder.ts): `Recorder.addTurn`).
  - Deepgram never emits `llm-token`.
  - `audio-level.rms` is the VAD probability on ElevenLabs (`onVadScore`) and the RMS of a 20 ms microphone frame on Deepgram, so the waterfall's input meter shows different quantities per engine ([agentSession.ts](../../src/lib/pipeline/agentSession.ts): `onVadScore`; [deepgramSession.ts](../../src/lib/pipeline/deepgramSession.ts): `start`).

### ENT-5 `Engine`

Which managed service runs a conversation ([session.ts](../../src/lib/pipeline/session.ts): `Engine`).

- **Fields:** `"elevenlabs" | "deepgram"`.
- **Defined in:** [MOD-21](modules.md) ([session.ts](../../src/lib/pipeline/session.ts)).
- **Created by:** the admin, per interview key: at issue or by `PATCH /admin/keys/:id` (ENT-9). The Worker defaults anything else to `elevenlabs` ([index.js](../../worker/index.js): `engineOf`).
- **Consumed by:** `App`, which asks `POST /engine` before every start, and `createSession`, which picks the session class ([transport.ts](../../src/lib/transport.ts): `engine`; [createSession.ts](../../src/lib/pipeline/createSession.ts): `createSession`).
- **Lifecycle:** as long as the key record; a switch applies from the key's next conversation.
- **Persisted:** as a field of the interview key record (ENT-9).
- **Watch out:** the LLM proxy ignores the key's engine (ENT-9, [FEA-15](features.md)).

### ENT-6 `SessionDeps`

What a session needs from the page ([session.ts](../../src/lib/pipeline/session.ts): `SessionDeps`).

- **Fields:** `bus: EventBus`, `transport: Transport`, `onTurn(metrics: TurnMetrics)`, `onEnded(reason: "user" | "agent" | "error", message?)`.
- **Defined in:** [MOD-21](modules.md) ([session.ts](../../src/lib/pipeline/session.ts)).
- **Created by:** `App`, in a `useMemo` over the bus, the transport and the recorder, so a new one exists whenever the transport changes ([App.tsx](../../src/App.tsx): `sessionDeps`).
- **Consumed by:** `createSession` and both sessions.
- **Lifecycle:** with the page; when it is rebuilt, the effect that depends on it stops the running session.
- **Persisted:** no.
- **Watch out:** `DeepgramSessionDeps` adds optional `functions` and `audio` (ENT-24); `App` never passes them.

### ENT-7 `VoiceSession`

What the page drives, whichever engine is underneath ([session.ts](../../src/lib/pipeline/session.ts): `VoiceSession`).

- **Fields:** `readonly isRunning`, `mouthSpectrum(): Uint8Array | null`, `start()`, `stop()`.
- **Defined in:** [MOD-21](modules.md) ([session.ts](../../src/lib/pipeline/session.ts)).
- **Created by:** `createSession`, on every start ([createSession.ts](../../src/lib/pipeline/createSession.ts): `createSession`).
- **Consumed by:** `App`, which holds it in `sessionRef`; the mouth reads it through `mouthSource` ([App.tsx](../../src/App.tsx): `toggleConversation`, `mouthSource`).
- **Lifecycle:** replaced on the next start, discarded on stop or unmount.
- **Persisted:** no.
- **Watch out:** the two engines reach `onEnded("user")` by different routes. `AgentSession.stop()` leaves it to the SDK's `onDisconnect`; `DeepgramSession.stop()` calls it directly ([agentSession.ts](../../src/lib/pipeline/agentSession.ts): `stop`; [deepgramSession.ts](../../src/lib/pipeline/deepgramSession.ts): `stop`).

### ENT-8 `EventBus`

The one-way channel from pipeline to scene ([events.ts](../../src/lib/events.ts): `EventBus`).

- **Fields:** a private set of listeners; `on(fn)` returns an unsubscribe function, `emit(event)` calls a copy of the set.
- **Defined in:** [MOD-11](modules.md) ([events.ts](../../src/lib/events.ts)).
- **Created by:** `App`, once per mounted page ([App.tsx](../../src/App.tsx): `bus`).
- **Consumed by:** both sessions emit; `Waterfall`, `Transcript` and `Recorder` subscribe.
- **Lifecycle:** with the page.
- **Persisted:** no.
- **Watch out:** a listener that throws is logged and does not stop the others, so a broken view does not silence the recorder.

## Persisted records

### ENT-9 Interview key record

The credential a candidate or interviewer holds. The code gives it four names: "interview key", "client token", "access token" and "vibe token" are one thing, `vibe_` plus 48 hex characters ([index.js](../../worker/index.js): `issuedKey`). It travels as `x-vibe-token` ([transport.ts](../../src/lib/transport.ts): `createTransport`) or as `Authorization: Bearer` on the LLM proxy ([llm.js](../../worker/llm.js): `presentedToken`). Operator detail: [worker/README.md](../../worker/README.md).

- **Fields:** KV name `key:<token>`; JSON value `label` (up to 80 characters), `engine` (ENT-5), `budgetUsd` (above 0, at most 5, default 5), `issuedAt` and `expiresAt` in milliseconds. Never stored but derived: `id`, the SHA-256 of the token in hex, and `hint`, its first and last four characters ([index.js](../../worker/index.js): `issueInterviewKey`, `keyHint`; [llm.js](../../worker/llm.js): `parseBudget`).
- **Defined in:** [MOD-35](modules.md) ([index.js](../../worker/index.js)).
- **Created by:** `issueInterviewKey`, or by hand with `wrangler kv key put`, which may omit fields; readers then use defaults ([index.js](../../worker/index.js): `listInterviewKeys`; [llm.js](../../worker/llm.js): `budgetUsdOf`).
- **Consumed by:** `caller` for the token endpoints, `handleLlm` for the proxy, `listInterviewKeys`, `keyNameById` ([index.js](../../worker/index.js), [llm.js](../../worker/llm.js)).
- **Lifecycle:** issued for 60 seconds up to 24 hours through the API. Only `setKeyEngine` changes it, and only the engine: the TTL is rewritten to the time left, so a switch never extends a key, and under 60 seconds left it answers 409. It ends by KV's TTL or by `revokeKey` ([index.js](../../worker/index.js): `setKeyEngine`, `revokeKey`).
- **Persisted:** yes, in the `KEYS` KV namespace ([wrangler.toml](../../worker/wrangler.toml)).
- **Watch out:**
  - Expiry is enforced two ways. The proxy checks `expiresAt` itself; the token endpoints and `/engine` rely on KV dropping the key, which the code says is "not to the second" ([llm.js](../../worker/llm.js): `handleLlm`; [index.js](../../worker/index.js): `caller`).
  - The README says a revoked key can still reach the proxy for up to a minute because KV reads are cached at the edge. The token endpoints read the same name with the same `KEYS.get` call, so the same delay probably applies there; this is not confirmed (see Open questions).
  - The full key leaves the Worker once, in the answer to issuing. The list shows `id` and `hint` only.

### ENT-10 Admin person

One entry on the allowlist: who may sign in, and where their code goes ([signin.js](../../worker/signin.js): `addPerson`).

- **Fields:** KV name `admin:<email>`, lower-cased and trimmed; value a Slack user id matching `^[UW][A-Z0-9]{6,}$`. No TTL.
- **Defined in:** [MOD-36](modules.md) ([signin.js](../../worker/signin.js)).
- **Created by:** `addPerson`; removed by `removePerson`, which refuses the caller and the last person.
- **Consumed by:** `sessionEmail` on every admin request, `requestCode`, `alertAdmins`, `listPeople` ([signin.js](../../worker/signin.js)).
- **Lifecycle:** until removed. Removal locks the person out at once, because `sessionEmail` re-reads the list on every call.
- **Persisted:** yes, in the `KEYS` namespace.
- **Watch out:** the admin page has no screen for it; it is reached by the API and the bootstrap password only ([index.js](../../worker/index.js): the `/admin/people` routes).

### ENT-11 Admin session

The proof that someone passed the Slack code check ([signin.js](../../worker/signin.js): `verifyCode`, `sessionEmail`).

- **Fields:** server side, KV name `sess2:<sha256(session)>` with the email as value and a 14,400-second TTL; the session is 48 hex characters from 24 random bytes. Client side, the session sits encrypted in IndexedDB as `admin-blob` (ENT-14).
- **Defined in:** [MOD-36](modules.md) ([signin.js](../../worker/signin.js)).
- **Created by:** `verifyCode`, after a correct code.
- **Consumed by:** `sessionEmail`, read from the `x-admin-session` header on every `/admin/*` call ([index.js](../../worker/index.js)).
- **Lifecycle:** ends by sign-out (`endSession`), by TTL, by the person leaving the allowlist, or by a change of the `sess2:` prefix in the code, which signs everyone out at the next deploy. The page clears its copy on sign-out or when restoring it fails ([Admin.tsx](../../src/Admin.tsx): `signOut`).
- **Persisted:** yes, hashed, in the `KEYS` namespace; and encrypted in the browser.
- **Watch out:** only the hash is stored, so reading KV does not sign anyone in.

### ENT-12 AddressGuard state

The per-address counters and the live sign-in code ([guard.js](../../worker/guard.js): `AddressGuard`).

- **Fields:** one Durable Object per email (`idFromName`), SQLite-backed, in synchronous `storage.kv`. Keys: `requests` (timestamps, 10-minute window), `issued` (24 hours), `code` (`hash`, `tries`, `expiresAt`), `failures` (10 minutes), `alertedAt`, `minted` (one hour) ([wrangler.toml](../../worker/wrangler.toml): `GUARD`, migration `v1`).
- **Defined in:** [MOD-37](modules.md) ([guard.js](../../worker/guard.js)).
- **Created by:** the first code request for that address, or the first key that admin issues. A wrong code for an address that never asked for one creates nothing ([guard.js](../../worker/guard.js): `verify`).
- **Consumed by:** `requestCode`, `verifyCode` and `issueInterviewKey`, through `guard()`.
- **Lifecycle:** `code` dies on success, after five wrong tries, or ten minutes after it was issued. The arrays are trimmed only when that address writes again.
- **Persisted:** yes, in the Durable Object.
- **Watch out:** there is no alarm and no `deleteAll`, so an address's rows stay indefinitely. `LlmBudget` (ENT-13) cleans up; this one does not. The code relies on `storage.kv` being synchronous to make each check and write atomic (see Open questions).

### ENT-13 LLM budget

What one interview key has spent through the LLM proxy ([llm.js](../../worker/llm.js): `LlmBudget`).

- **Fields:** one Durable Object per `sha256(token)`, one key `spentMicros`, an integer count of micro-dollars.
- **Defined in:** [MOD-38](modules.md) ([llm.js](../../worker/llm.js)).
- **Created by:** the first `reserve` call. A key that never used the proxy has no stored state and reads as 0.
- **Consumed by:** `handleLlm` (`reserve`, `settle`) and the key list (`spentUsd`) ([llm.js](../../worker/llm.js), [index.js](../../worker/index.js): `listInterviewKeys`).
- **Lifecycle:** `reserve` refuses when spent plus the hold would pass the limit. `settle` adds the bill minus the hold, so a negative amount is a refund, and the total never goes below 0. Each `reserve` sets an alarm at the key's `expiresAt`, and the alarm deletes everything. The alarm comes from `reserve`, not from issuing the key.
- **Persisted:** yes, in the Durable Object ([wrangler.toml](../../worker/wrangler.toml): `LLM_BUDGET`, migration `v2`).
- **Watch out:** revoking a key, or switching its engine, leaves the tally until the alarm fires. The code relies on synchronous `storage.kv` to make check-and-reserve atomic (see Open questions).

### ENT-14 Stored client secrets

The two secrets the browser keeps across reloads ([tokenStore.ts](../../src/lib/tokenStore.ts)).

- **Fields:** IndexedDB database `voice-lab`, version 1, object store `auth`, three entries. `token-key` is a `CryptoKey` (AES-GCM, 256 bit, non-extractable), created on the first save. `token-blob` and `admin-blob` are each `{ iv: number[] (12), data: number[] }`.
- **Defined in:** [MOD-8](modules.md) ([tokenStore.ts](../../src/lib/tokenStore.ts)).
- **Created by:** `TokenGate` saves `token-blob` ([App.tsx](../../src/App.tsx)); `Admin` saves `admin-blob` after a correct code ([Admin.tsx](../../src/Admin.tsx): `enterCode`).
- **Consumed by:** both pages on load; `loadConfig` takes the stored interview key unless `VITE_VIBE_TOKEN` is set at build time ([config.ts](../../src/lib/config.ts): `loadConfig`).
- **Lifecycle:** removed by "Forget token" on the live page and by sign-out on the admin page. There is no local expiry, so an old key outlives its server record and fails at the Worker. A record that fails to decrypt reads as empty.
- **Persisted:** yes, in the browser, per origin.
- **Watch out:** `admin-blob` holds the admin session, not a password, although `saveAdminToken`, `loadAdminToken` and the comment above them say "admin password". The encryption makes a copied database useless elsewhere; it does not stop script already running on the same origin ([tokenStore.ts](../../src/lib/tokenStore.ts), header comment).

### ENT-15 Recorded conversation

What `?record` saves when a conversation ends ([recorder.ts](../../src/lib/recorder.ts): `RecordedConversation`, `RecordedLine`). Setup note: [deploy.md](../deploy.md).

- **Fields:** `RecordedConversation` is `id` (the ISO start time with `:` and `.` replaced by `-`), `startedAt` (wall-clock ms), `lines`, `turns` (a list of ENT-2). `RecordedLine` is `speaker` (`"user"` or `"agent"`), `text` (trimmed, non-empty), `atMs`.
- **Defined in:** [MOD-16](modules.md) ([recorder.ts](../../src/lib/recorder.ts)).
- **Created by:** `Recorder`, between `start` and `stop`; `stop` returns `null` when nothing was said ([recorder.ts](../../src/lib/recorder.ts): `Recorder.stop`).
- **Consumed by:** `App`, which turns it into a download ([App.tsx](../../src/App.tsx): `saveRecording`; [recorder.ts](../../src/lib/recorder.ts): `toFixtureJson`, `fixtureFilename`).
- **Lifecycle:** one per conversation, saved when the user stops or the agent ends it.
- **Persisted:** only as a browser download named `conversation-<id>.json`, pretty-printed. It is not written to `public/fixtures/` and carries no audio.
- **Watch out:** this is not the bench fixture (ENT-16). The two are different shapes in different places, and the bench cannot load a recording.

### ENT-16 Bench fixture

One test phrase for the lip-sync bench ([LipSyncBench.tsx](../../src/bench/LipSyncBench.tsx): `Fixture`, `FIXTURES`).

- **Fields:** the page reads `text` and `audio`. The files also carry `voiceId` and `modelId`, which nothing reads ([fx-ru-vowels.json](../../public/fixtures/fx-ru-vowels.json)).
- **Defined in:** [MOD-33](modules.md) ([LipSyncBench.tsx](../../src/bench/LipSyncBench.tsx)).
- **Created by:** by hand: a JSON file `fx-<id>.json` and an MP3 in [public/fixtures/](../../public/fixtures/), plus an entry in the hard-coded `FIXTURES` array.
- **Consumed by:** `LipSyncBench`, which fetches the JSON and plays the MP3.
- **Lifecycle:** static files in the repository.
- **Persisted:** yes, in the repository.
- **Watch out:** three ids are hard-coded; a file that is not in the array is never offered.

## Client-side shapes

### ENT-17 `AppConfig`

What the live page knows about where to talk and with which key ([config.ts](../../src/lib/config.ts): `AppConfig`, `loadConfig`).

- **Fields:** `workerUrl`, `vibeToken`, `offline` (true when either is empty).
- **Defined in:** [MOD-7](modules.md) ([config.ts](../../src/lib/config.ts)).
- **Created by:** `loadConfig`, in `App` memoised on the stored token, and once per render in `Admin` ([App.tsx](../../src/App.tsx), [Admin.tsx](../../src/Admin.tsx)).
- **Consumed by:** `App` and `Admin`.
- **Lifecycle:** per render; never stored.
- **Persisted:** no.
- **Watch out:** `workerUrl` uses `??`, so a build-time `VITE_WORKER_URL` that is an empty string would replace the default URL and leave the page offline (see [ARC-16](architecture.md)).

### ENT-18 `Route`

Which page the entry point shows ([route.ts](../../src/lib/route.ts): `Route`, `pickRoute`).

- **Fields:** `"app" | "admin" | "admin-unavailable" | "bench"`.
- **Defined in:** [MOD-6](modules.md) ([route.ts](../../src/lib/route.ts)).
- **Created by:** `pickRoute(search, preview)`, once at load, from the query string.
- **Consumed by:** [main.tsx](../../src/main.tsx).
- **Lifecycle:** fixed until the page reloads.
- **Persisted:** no.
- **Watch out:** `?admin` on a preview build gives `admin-unavailable`, a notice. That is a convenience; the real protection is the separate origin ([ARC-14](architecture.md)).

### ENT-19 Transport shapes

The candidate-side Worker client ([transport.ts](../../src/lib/transport.ts)).

- **Fields:** `TransportConfig` is `workerUrl` and `vibeToken`. `Transport` is `agentToken()`, `deepgramToken()` and `engine()`. `WorkerError` carries `path` and `status` and is thrown on any non-2xx answer. `LlmMessage` is `role` and `content`.
- **Defined in:** [MOD-9](modules.md) ([transport.ts](../../src/lib/transport.ts)).
- **Created by:** `createTransport`, one per config in `App` ([App.tsx](../../src/App.tsx): `transport`).
- **Consumed by:** the sessions through `SessionDeps` (ENT-6), and `App` for `engine()`.
- **Lifecycle:** rebuilt when the config changes.
- **Persisted:** no.
- **Watch out:** `LlmMessage` is exported and used nowhere.

### ENT-20 Admin client shapes

The admin-side Worker client ([adminKeys.ts](../../src/lib/adminKeys.ts)).

- **Fields:** `InterviewKey` is `id`, `hint`, `label`, `engine`, `issuedAt`, `expiresAt`, and optional `budgetUsd` and `spentUsd`. `IssuedKey` adds `token`. `AdminClient` is `issue`, `list`, `revoke`, `setEngine`, `signOut`. `AdminUnauthorized` is thrown on any 401.
- **Defined in:** [MOD-10](modules.md) ([adminKeys.ts](../../src/lib/adminKeys.ts)).
- **Created by:** `createAdminClient`; the key shapes come from the Worker's answers (ENT-9).
- **Consumed by:** `Admin` only ([Admin.tsx](../../src/Admin.tsx)).
- **Lifecycle:** an `IssuedKey` stays in `Admin` state (`fresh`) until it is revoked or the admin signs out.
- **Persisted:** no. The full key is shown once and never stored by the page.
- **Watch out:** the client sends `hours`, `label` and `engine` and never `budgetUsd`, so every key issued from the page carries the default ([adminKeys.ts](../../src/lib/adminKeys.ts): `issue`). Any 401 shows "That code did not work.", including an expired session ([Admin.tsx](../../src/Admin.tsx)).

### ENT-21 Mouth vocabulary

The words the lip-sync path uses ([mouthFrames.ts](../../src/lib/mouthFrames.ts), [mouthFrame.ts](../../src/lib/mouthFrame.ts), [Mouth.tsx](../../src/scene/Mouth.tsx)). Thresholds and invariants: [mouth.md](../mouth.md).

- **Fields:** `Shape` is `"MBP" | "FV" | "L" | "O" | "AI"`. `FrameKey` is a string naming a sprite. `MouthState` is `shape`, `rung`, `heldMs`, and `INITIAL` is shape `MBP` at rung 0. `MouthSource` is `() => Uint8Array | null`.
- **Defined in:** [MOD-17](modules.md) (`Shape`, `FrameKey`), [MOD-18](modules.md) (`MouthState`, `INITIAL`), [MOD-30](modules.md) (`MouthSource`).
- **Created by:** `step` makes each new `MouthState`; `App` makes the `MouthSource` ([App.tsx](../../src/App.tsx): `mouthSource`).
- **Consumed by:** `Mouth`, whose animation loop holds the state in a local variable.
- **Lifecycle:** the state is reset to `INITIAL` (keeping the shape) when the tab is hidden.
- **Persisted:** no.
- **Watch out:** these are the five shapes the mouth shows, out of eight drawn.

### ENT-22 `Span` and `TurnModel`

The waterfall's record of when each stage was open ([turnModel.ts](../../src/scene/turnModel.ts): `Span`, `TurnModel`).

- **Fields:** `Span` is `stage`, `start`, and `end` (null while open). `TurnModel` holds the spans, the open span per stage, a token count and the latest level.
- **Defined in:** [MOD-27](modules.md) ([turnModel.ts](../../src/scene/turnModel.ts)).
- **Created by:** `TurnModel.apply`, fed by the bus; one model per `Waterfall`.
- **Consumed by:** `Waterfall`, which draws from it every frame ([Waterfall.tsx](../../src/scene/Waterfall.tsx)).
- **Lifecycle:** spans are pruned once they scroll past the 6-second window; the token count resets on `turn-start`.
- **Persisted:** no.
- **Watch out:** it is read from refs, not state, so that no frame causes a React render ([ARC-21](architecture.md)).

### ENT-23 `Bitmap`

A decoded PNG, for tests only ([decodePng.ts](../../src/scene/decodePng.ts): `Bitmap`).

- **Fields:** `width`, `height` and `luma: Float64Array`, the luminance of each pixel row by row.
- **Defined in:** [MOD-31](modules.md) ([decodePng.ts](../../src/scene/decodePng.ts)).
- **Created by:** `decodePng` and `loadSprite`.
- **Consumed by:** `mouthLuma`, and the sprite tests ([sprites.test.ts](../../src/scene/sprites.test.ts), [mouthFrames.test.ts](../../src/scene/mouthFrames.test.ts)).
- **Lifecycle:** per test.
- **Persisted:** no.
- **Watch out:** the module imports `node:fs` and `node:zlib`, so browser code must never import it.

### ENT-24 Deepgram shapes

The pieces that make the Deepgram session testable and extensible ([deepgramSession.ts](../../src/lib/pipeline/deepgramSession.ts), [deepgramAudio.ts](../../src/lib/pipeline/deepgramAudio.ts)).

- **Fields:** `DeepgramAudio` is `inputRate`, `start`, `play`, `flush`, `isPlaying`, `onDrained`, `spectrum`, `close`. `ClientFunction` is `name`, `description`, `parameters`, `run(args)`. `InjectBehavior` is `"default" | "queue" | "interrupt"`. `DeepgramSessionDeps` is `SessionDeps` plus optional `functions` and `audio`. `DEEPGRAM_MODELS` names the three managed models. The private `ServerMessage` union lists the protocol messages the code handles.
- **Defined in:** [MOD-24](modules.md) and [MOD-25](modules.md).
- **Created by:** `createBrowserAudio` makes the real `DeepgramAudio`; tests pass a fake.
- **Consumed by:** `DeepgramSession`.
- **Lifecycle:** per session.
- **Persisted:** no.
- **Watch out:** `App` never passes `functions` or `audio`, so in the product they are always the defaults, and `sendText`, `injectAgentMessage` and client functions cannot be reached from the page ([App.tsx](../../src/App.tsx): `sessionDeps`; [createSession.ts](../../src/lib/pipeline/createSession.ts)).

## Worker configuration

### ENT-25 Worker environment

Everything the Worker is configured with: values in the file, secrets set by hand, and bindings ([wrangler.toml](../../worker/wrangler.toml)). Operator detail: [worker/README.md](../../worker/README.md).

- **Fields:**
  - `[vars]`: `AGENT_ID`, `ALLOWED_ORIGINS`, `PREVIEW_ORIGINS`, `LLM_MODELS`, `LLM_MAX_TOKENS`.
  - Secrets, by name only: `ELEVENLABS_API_KEY`, `DEEPGRAM_API_KEY`, `OPENROUTER_API_KEY`, `SLACK_BOT_TOKEN`, `ADMIN_TOKEN`. They are set with `wrangler secret put`, so a deploy does not touch them.
  - Bindings: KV `KEYS`; Durable Objects `GUARD` (ENT-12) and `LLM_BUDGET` (ENT-13); seven rate limiters, `SIGNIN_LIMIT`, `VERIFY_LIMIT`, `SIGNIN_IP_LIMIT`, `VERIFY_IP_LIMIT`, `TOKEN_KEY_LIMIT`, `TOKEN_IP_LIMIT`, `LLM_LIMIT`.
- **Defined in:** [MOD-39](modules.md) ([wrangler.toml](../../worker/wrangler.toml)).
- **Created by:** the file for vars and bindings; an operator for secrets.
- **Consumed by:** every Worker module through `env` ([index.js](../../worker/index.js), [signin.js](../../worker/signin.js), [llm.js](../../worker/llm.js)).
- **Lifecycle:** vars change with a deploy; secrets change by hand and survive deploys.
- **Persisted:** vars and bindings in the repository; secrets in Cloudflare only.
- **Watch out:** changing a var, such as the model list, is a deploy, not a code change. The limiters count per Cloudflare location and are approximate by design; the exact counts live in `AddressGuard` ([signin.js](../../worker/signin.js): `withinLimit`). A model added to `LLM_MODELS` must stay under the price ceiling in [llm.js](../../worker/llm.js) (`CEILING_USD_PER_TOKEN`).

## Talk to Kids

The types of the local kids server. All are defined in [`server/contract.ts`](../../server/contract.ts) (MOD-53) and stored by the server in one JSON file (MOD-49). Architecture: [ARC-23](architecture.md), [ARC-24](architecture.md).

### ENT-26 `Parent`

A parent account ([contract.ts](../../server/contract.ts): `Parent`).

- **Fields:** `id`, `email`, `passwordHash` (scrypt, `salt:hash` hex), `createdAt`.
- **Defined in:** [MOD-53](modules.md).
- **Created by:** `POST /api/parents/signup` ([MOD-48](modules.md)).
- **Consumed by:** signin and every parent route; owns the kids ([ENT-27](entities.md)).
- **Lifecycle:** created at signup; no delete route.
- **Persisted:** yes, in the store file ([MOD-49](modules.md)).
- **Watch out:** no email verification (A4). A second signup with the same email answers 409 `email-taken`.

### ENT-27 `Kid`, `KidProfile`, `SentimentInfo`

A child the parent created, with the profile the instructions are written from ([contract.ts](../../server/contract.ts)).

- **Fields:** `Kid`: `id`, `parentId`, `profile`, `linkToken` (URL-safe random), `linkPasswordHash` (null until set), `subInstructions` ([ENT-36](entities.md)), `createdAt`. `KidProfile`: `name`, `age` (6 to 12), `notes?`, `sentiment`. `SentimentInfo`: `likes`, `dislikes`, `sensitiveTopics`, `moodNotes?`.
- **Defined in:** [MOD-53](modules.md).
- **Created by:** `POST /api/kids`; an age outside 6 to 12 answers 400 `bad-age`.
- **Consumed by:** [MOD-57](modules.md) (instructions), [MOD-54](modules.md) (profile topics count as important), the guardian page ([MOD-62](modules.md)).
- **Lifecycle:** created by the parent; the link password can be set or changed later; sub-instructions are added by deletions.
- **Persisted:** yes.
- **Watch out:** the parent view of a kid (`KidView`) carries `hasPassword`, never the hash.

### ENT-28 `ParentSession`

A parent's login session ([contract.ts](../../server/contract.ts)).

- **Fields:** `tokenHash` (sha256 hex of the bearer token), `parentId`, `createdAt`, `expiresAt`.
- **Defined in:** [MOD-53](modules.md).
- **Created by:** signup and signin ([MOD-50](modules.md)).
- **Consumed by:** every parent route, as `authorization: Bearer <token>`.
- **Lifecycle:** valid until `expiresAt`.
- **Persisted:** yes; the token itself never is.
- **Watch out:** —

### ENT-29 `KidSession`

A kid's session on one device ([contract.ts](../../server/contract.ts)).

- **Fields:** `tokenHash`, `kidId`, `deviceId` ([ENT-30](entities.md)), `createdAt`, `expiresAt`.
- **Defined in:** [MOD-53](modules.md).
- **Created by:** `POST /api/kid/session` after the link token and password check ([MOD-48](modules.md)).
- **Consumed by:** every kid route, as `x-kid-session`.
- **Lifecycle:** valid until `expiresAt`; a changed device id answers 401 `device-changed` and a new session needs the password again.
- **Persisted:** yes; the page keeps the token in `sessionStorage`.
- **Watch out:** two kids on one device have two sessions.

### ENT-30 `DeviceAttributes` and the device id

What the browser says about itself, and the id the server derives from it ([contract.ts](../../server/contract.ts)).

- **Fields:** `userAgent`, `platform`, `language`, `timeZone`, `screen` (`"1920x1080"`), `hardwareConcurrency`. The device id is sha256 hex of the normalised attributes plus the IP prefix (/24 for IPv4, /64 for IPv6).
- **Defined in:** [MOD-53](modules.md) (the type), [MOD-51](modules.md) (the id).
- **Created by:** the browser, in [MOD-60](modules.md), sent as JSON in the `x-device` header.
- **Consumed by:** the kid session ([ENT-29](entities.md)) and the key of a conversation ([ENT-31](entities.md)).
- **Lifecycle:** recomputed on every kid request.
- **Persisted:** the device id only, inside the session and the conversation.
- **Watch out:** coarse by design; a changed browser, screen or network gives a new id.

### ENT-31 `Conversation`

One kid's talk on one device, as a tree ([contract.ts](../../server/contract.ts)).

- **Fields:** `id`, `kidId`, `deviceId`, `nodes` ([ENT-32](entities.md)), `branches` ([ENT-33](entities.md)), `currentBranchId`, `marks` ([ENT-34](entities.md)), `summary` ([ENT-35](entities.md)), `createdAt`, `updatedAt`.
- **Defined in:** [MOD-53](modules.md).
- **Created by:** `newConversation` ([MOD-56](modules.md)), on the kid's first use of a device.
- **Consumed by:** the guardian page, the instructions ([MOD-57](modules.md)), the kid view (`KidConversationView`, without forgotten nodes).
- **Lifecycle:** one per (`kidId`, `deviceId`); grows by `appendUtterance`; shrinks by deletion and forgetting.
- **Persisted:** yes.
- **Watch out:** the same kid on another device has a separate conversation.

### ENT-32 `ConversationNode`

One utterance ([contract.ts](../../server/contract.ts)).

- **Fields:** `id`, `conversationId`, `parentNodeId`, `branchId`, `speaker` (`kid` or `agent`), `text`, `at`, `sentiment` (label and score -1 to 1), `topics`, `important`, `forgottenByKid?`.
- **Defined in:** [MOD-53](modules.md).
- **Created by:** `appendUtterance` ([MOD-56](modules.md)) for text posted to `POST /api/kid/messages`.
- **Consumed by:** compression ([MOD-55](modules.md)), the tree drawing ([MOD-64](modules.md)).
- **Lifecycle:** appended; may be forgotten by the kid (kept, flagged) or deleted by the parent (gone).
- **Persisted:** yes.
- **Watch out:** a forgotten node stays for the guardian but is gone from the kid view, the summary, the pinned topics and the instructions.

### ENT-33 `Branch`

A line of talk on one subject or mood ([contract.ts](../../server/contract.ts)).

- **Fields:** `id`, `parentBranchId`, `forkNodeId`, `reason` (`root`, `topic-shift` or `sentiment-shift`), `topics`, `createdAt`.
- **Defined in:** [MOD-53](modules.md).
- **Created by:** the analysis decision `new-branch` ([MOD-54](modules.md), applied in [MOD-56](modules.md)).
- **Consumed by:** debranching (`return` to an earlier branch by its topics) and the tree drawing.
- **Lifecycle:** opened at a shift; deleted with its nodes and descendant branches when the parent deletes a branch mark.
- **Persisted:** yes.
- **Watch out:** `forkNodeId` is null only for the root branch.

### ENT-34 `DeletionMark` and `Target`

The parent's pending deletion ([contract.ts](../../server/contract.ts)).

- **Fields:** `DeletionMark`: `id`, `target`, `repeatable`, `at`. `Target` is `{ type: "node", nodeId }` or `{ type: "branch", branchId }`.
- **Defined in:** [MOD-53](modules.md).
- **Created by:** `POST /api/kids/:kidId/marks` (`markForDeletion`, [MOD-56](modules.md)). `Target` is also the argument of the kid's forget.
- **Consumed by:** `deleteMarked`; a repeatable mark makes a sub-instruction ([ENT-36](entities.md)).
- **Lifecycle:** marked, then unmarked or deleted.
- **Persisted:** yes, until deleted.
- **Watch out:** a kid's forget uses a `Target` but creates no mark and no sub-instruction.

### ENT-35 `Summary` and `PinnedTopic`

The compressed memory of a conversation ([contract.ts](../../server/contract.ts)).

- **Fields:** `Summary`: `text` (at most 3 sentences), `pinned`, `foldedNodeIds`, `updatedAt`. `PinnedTopic`: `topic`, `reason` (`recent`, `strong-sentiment`, `repeated` or `profile`), `lastSeenAt`.
- **Defined in:** [MOD-53](modules.md).
- **Created by:** `compress` ([MOD-55](modules.md)), on every append, deletion and forget.
- **Consumed by:** [MOD-57](modules.md).
- **Lifecycle:** rebuilt on each change; a pinned topic goes only when every node carrying it is deleted or forgotten.
- **Persisted:** yes, inside the conversation.
- **Watch out:** compression starts past 12 live nodes and keeps the newest 6 verbatim.

### ENT-36 `SubInstruction`

An extra rule for the kid's agent, made from a repeatable deletion ([contract.ts](../../server/contract.ts)).

- **Fields:** `id`, `text`, `topics`, `createdAt`.
- **Defined in:** [MOD-53](modules.md).
- **Created by:** `deriveSubInstruction` ([MOD-57](modules.md)), when `deleteMarked` removes nodes under a repeatable mark.
- **Consumed by:** `buildKidInstructions`, which appends it, so the topic comes up less in future.
- **Lifecycle:** added to the kid; no removal route yet.
- **Persisted:** yes, on the `Kid` ([ENT-27](entities.md)).
- **Watch out:** a forget never creates one.

## Open questions

- Does KV's edge caching of reads also delay revocation on `/engine`, `/agent/token` and `/deepgram-token`? The README states it for the proxy only; the code makes the same `KEYS.get` call. [worker/README.md](../../worker/README.md) (Interview keys, LLM proxy), [index.js](../../worker/index.js) (`caller`). (ENT-9)
- Is `storage.kv` on SQLite-backed Durable Objects synchronous, so that each check and write in `AddressGuard` and `LlmBudget` is atomic? The code comments say so; the repository holds no proof. [guard.js](../../worker/guard.js), [llm.js](../../worker/llm.js), [wrangler.toml](../../worker/wrangler.toml). (ENT-12, ENT-13)
- Were `AddressGuard` rows meant to expire? `LlmBudget` sets an alarm and `AddressGuard` does not, and nothing says whether that is on purpose. [guard.js](../../worker/guard.js). (ENT-12)
- Should a kid's forget hard-delete (a tombstone for the parent) instead of setting `forgottenByKid`? The default keeps the content for the guardian (A3). [contract.ts](../../server/contract.ts) (ENT-32)
