# Architecture

Diátaxis form: explanation. What runs where, how the pieces talk, where trust stops, and why the repository is shaped this way. Ids and how they connect: [README](README.md).

Four pieces carry the product: a static browser app, one Cloudflare Worker that holds every paid key, four outside services, and GitHub Actions that publish both. Audio goes from the browser straight to a voice service; the Worker only hands out short-lived credentials. Trust stops at the interview key and at the admin session, and the sections below say where each is checked.

## What runs where

### ARC-1 Runtime pieces

Four pieces. The browser app is a static Vite and React 19 build served by GitHub Pages ([`package.json`](../../package.json)). The Worker is one Cloudflare Worker, `voice-lab-token-minter`, with one KV namespace (`KEYS`), two Durable Object classes (`AddressGuard` as `GUARD`, `LlmBudget` as `LLM_BUDGET`) and seven rate-limiter bindings ([`wrangler.toml`](../../worker/wrangler.toml)). The outside services are ElevenLabs Agents, Deepgram Voice Agent, OpenRouter and Slack. GitHub Actions, plus a second GitHub account's Pages repository for previews, build and publish the rest ([`deploy.md`](../deploy.md)).

- **Modules:** broken down under [ARC-2](architecture.md) to [ARC-4](architecture.md) and [ARC-15](architecture.md) to [ARC-17](architecture.md).
- **Entities:** —
- **Read more:** [`README.md`](../../README.md) says what the product is.
- **Watch out:** —

### ARC-2 Browser app: three pages behind one entry

One bundle, three pages. [`main.tsx`](../../src/main.tsx) asks `pickRoute` in [`route.ts`](../../src/lib/route.ts) and renders `App` (live talk), `Admin` (`?admin`), `LipSyncBench` (`?bench`), or a one-line notice for `?admin` on a preview build. Pages are chosen by query string because GitHub Pages has no rewrites: a real path would answer 404 before React runs (comment in `route.ts`).

- **Modules:** entry [MOD-1](modules.md), [MOD-6](modules.md), [MOD-46](modules.md). Live page [MOD-2](modules.md), [MOD-7](modules.md) to [MOD-9](modules.md), [MOD-11](modules.md) to [MOD-30](modules.md), [MOD-32](modules.md). Admin [MOD-3](modules.md), [MOD-4](modules.md), [MOD-7](modules.md), [MOD-8](modules.md), [MOD-10](modules.md), [MOD-13](modules.md), [MOD-32](modules.md). Bench [MOD-17](modules.md) to [MOD-20](modules.md), [MOD-30](modules.md), [MOD-32](modules.md) to [MOD-34](modules.md). Build time [MOD-5](modules.md), [MOD-40](modules.md).
- **Entities:** —
- **Read more:** —
- **Watch out:** the live page and the admin page use separate Worker clients: [`App.tsx`](../../src/App.tsx) uses `createTransport` (carries the candidate's key) and [`Admin.tsx`](../../src/Admin.tsx) uses [`adminKeys.ts`](../../src/lib/adminKeys.ts) (carries the admin session). The header of `adminKeys.ts` says it is imported only by the admin route.

### ARC-3 Cloudflare Worker, KV and Durable Objects

The Worker is four JavaScript modules and a config: [`index.js`](../../worker/index.js) (routing, CORS, interview keys, the engine and token endpoints; re-exports both Durable Object classes), [`signin.js`](../../worker/signin.js) (Slack-code sign-in, sessions, allowlist), [`guard.js`](../../worker/guard.js) (`AddressGuard`), [`llm.js`](../../worker/llm.js) (the OpenRouter proxy and `LlmBudget`) and [`wrangler.toml`](../../worker/wrangler.toml). No audio passes through it, only short JSON ([`worker/README.md`](../../worker/README.md)). KV holds the keys, the allowlist and the sessions. A Durable Object does the counting, because KV cannot count: parallel read-modify-writes see the same tally (comment in `guard.js`).

- **Modules:** [MOD-35](modules.md) to [MOD-39](modules.md).
- **Entities:** [ENT-9](entities.md) to [ENT-13](entities.md), [ENT-25](entities.md).
- **Read more:** [`worker/README.md`](../../worker/README.md) is the operator doc for setup, endpoints and limits.
- **Watch out:** `npm run build` does not type-check the Worker (see [ARC-19](architecture.md)).

### ARC-4 External services

Each service has one caller. ElevenLabs: the browser through [`AgentSession`](../../src/lib/pipeline/agentSession.ts) for the conversation, the Worker for the session token. Deepgram: the browser through [`DeepgramSession`](../../src/lib/pipeline/deepgramSession.ts) and [`deepgramAudio.ts`](../../src/lib/pipeline/deepgramAudio.ts) for the conversation, the Worker for the grant. OpenRouter: only the Worker, through `handleLlm`. Slack: only the Worker, through `slackDm`, which calls `chat.postMessage` to send sign-in codes and alerts.

- **Modules:** ElevenLabs [MOD-23](modules.md) and [MOD-35](modules.md); Deepgram [MOD-24](modules.md), [MOD-25](modules.md) and [MOD-35](modules.md); OpenRouter [MOD-38](modules.md); Slack [MOD-36](modules.md).
- **Entities:** —
- **Read more:** [`pipeline.md`](../pipeline.md) for what each engine does in a turn.
- **Watch out:** `AgentSession` is the only importer of `@elevenlabs/client`. The Deepgram message names in `deepgramSession.ts` could not be checked against the vendor docs here (see Open questions).

## How a live turn flows

### ARC-5 Live turn on ElevenLabs

Pressing the button runs `toggleConversation` in [`App.tsx`](../../src/App.tsx). It asks `POST /engine` (any failure means `elevenlabs`), builds the session with `createSession` from [`createSession.ts`](../../src/lib/pipeline/createSession.ts), and `AgentSession.start` calls `POST /agent/token` through [`transport.ts`](../../src/lib/transport.ts) with the key in `x-vibe-token`. The Worker checks, in this order: origin, `TOKEN_IP_LIMIT` by caller address, the key in KV, that the key's engine matches the endpoint, `TOKEN_KEY_LIMIT` by the key's hash. Then it asks ElevenLabs for a conversation token with its own API key and returns `{token, agentId}` ([`index.js`](../../worker/index.js)). The browser opens the conversation straight with ElevenLabs through `Conversation.startSession`; microphone and speaker audio never touch the Worker.

The event order is the SDK's, not ours. Per agent audio chunk it calls `onAudio` first and only then sets mode `speaking`, so the `tts` lane opens before the `playback` stage (`node_modules/@elevenlabs/client/dist/VoiceConversation.js`, 1.17.0). A user transcript arrives as `onMessage` with `source: "user"`, an agent reply with `source: "ai"`, and an interruption sets mode `listening` (`node_modules/@elevenlabs/client/dist/BaseConversation.js` and `VoiceConversation.js`, 1.17.0). `Mode` has two values, `"speaking" | "listening"` (`node_modules/@elevenlabs/client/dist/types.d.ts`, 1.17.0). Every way of ending calls `onDisconnect` once with a reason: `endSession()` is `user`, the agent's `end_call` tool is `agent`, a `max_duration_exceeded` server error is `error` (`BaseConversation.js`, 1.17.0).

- **Modules:** [MOD-2](modules.md), [MOD-9](modules.md), [MOD-22](modules.md), [MOD-23](modules.md), [MOD-35](modules.md).
- **Entities:** [ENT-4](entities.md), [ENT-5](entities.md), [ENT-9](entities.md).
- **Read more:** [`pipeline.md`](../pipeline.md) has the stage mapping, turn boundaries and why we do not run our own pipeline.
- **Watch out:** every `stage-end` event carries `ttfbMs: 0`, and the numbers in `TurnMetrics.stages` are summed open-to-close durations, not time to first byte. `pipeline.md` does not say either.

### ARC-6 Live turn on Deepgram

The same press path, except the key is set to the backup engine. [`DeepgramSession.start`](../../src/lib/pipeline/deepgramSession.ts) opens the microphone first, so a denied permission fails before a grant is spent, then calls `POST /deepgram-token`. The Worker posts to Deepgram's grant endpoint with its API key and returns `{token}`; the grant lives 30 seconds and is checked only when the socket opens, so it may reach the browser ([`index.js`](../../worker/index.js)). The browser opens `wss://agent.deepgram.com/v1/agent/converse` with the token as a subprotocol, sends `Settings` after `Welcome`, and streams microphone frames only after `SettingsApplied`. The frames are 20 ms of audio, and agent audio comes back as binary PCM played at 24 kHz on the same `AudioContext` as the microphone ([`deepgramAudio.ts`](../../src/lib/pipeline/deepgramAudio.ts), constants `FRAME_MS` and `OUTPUT_RATE`).

- **Modules:** [MOD-24](modules.md), [MOD-25](modules.md), [MOD-35](modules.md).
- **Entities:** [ENT-4](entities.md), [ENT-5](entities.md), [ENT-9](entities.md).
- **Read more:** [`pipeline.md`](../pipeline.md), section "Backup engine: Deepgram".
- **Watch out:** the same `ttfbMs: 0` applies. `vad` stays blank on this engine because Deepgram sends no speech-probability event (`pipeline.md`).

### ARC-7 From pipeline to scene

The session publishes `PipelineEvent`s on one `EventBus` that `App` creates ([`events.ts`](../../src/lib/events.ts)). `Waterfall` (through `TurnModel`), `Transcript` and `Recorder` subscribe with `bus.on`. Turn metrics do not travel on the bus: they reach `App` through the `onTurn` callback in `SessionDeps`, and `App` hands them to the recorder. The mouth is pulled: its `requestAnimationFrame` loop calls `mouthSource` in `App`, which calls `VoiceSession.mouthSpectrum()`. The bus is what keeps the pipeline unaware of what draws it (see [ARC-20](architecture.md)).

- **Modules:** [MOD-2](modules.md), [MOD-11](modules.md), [MOD-16](modules.md), [MOD-26](modules.md), [MOD-28](modules.md), [MOD-30](modules.md).
- **Entities:** [ENT-2](entities.md), [ENT-4](entities.md), [ENT-6](entities.md), [ENT-7](entities.md), [ENT-8](entities.md).
- **Read more:** [`mouth.md`](../mouth.md) for the mouth's signal path.
- **Watch out:** `turn-end` is in the `PipelineEvent` union in [`types.ts`](../../src/lib/types.ts) but nothing emits it, as the comment in [`recorder.ts`](../../src/lib/recorder.ts) says. Subscribing to it records nothing.

## Admin and LLM flows

### ARC-8 Admin sign-in and key issuing

Sign-in. `POST /admin/signin {email}` answers 429 only when `SIGNIN_IP_LIMIT` is hit; otherwise it always answers `{ok: true}` before reading anything. The rest runs after the response when the runtime allows: the per-address limit, the allowlist lookup, a code issued by that address's `AddressGuard` (it stores a hash only), and an eight-digit code sent as a Slack DM. The answer is the same for listed and unlisted addresses, and nothing is read before replying, so a listed address is not slower ([`signin.js`](../../worker/signin.js), `requestCode`). `POST /admin/verify {email, code}` applies two limits, asks the guard to `verify` (single use, five tries, ten minutes; [`guard.js`](../../worker/guard.js)) and on success stores a session in KV for four hours (`verifyCode` in `signin.js`). The page keeps the session encrypted in IndexedDB ([`Admin.tsx`](../../src/Admin.tsx)). The code relies on the guard's synchronous `storage.kv` for its check-and-write to be atomic; the repository cannot confirm that platform behaviour.

Issuing. `POST /admin/keys` needs `x-admin-session`. `sessionEmail` re-reads the allowlist on every call, the guard's `mint` allows 30 keys per admin per hour, and the Worker writes `key:<token>` with a TTL of at most 24 hours (default four) whose `expiresAt` matches the stored TTL ([`index.js`](../../worker/index.js), `issueInterviewKey`). The response carries the full key once, with `id` (the SHA-256 of the key) and a masked `hint`. List, engine switch and revoke name a key by `id` only, so the key never sits in a URL or a log.

- **Modules:** [MOD-3](modules.md), [MOD-10](modules.md), [MOD-35](modules.md) to [MOD-38](modules.md), [MOD-41](modules.md).
- **Entities:** [ENT-9](entities.md) to [ENT-13](entities.md).
- **Read more:** [`worker/README.md`](../../worker/README.md), sections "Interview keys" and "Signing in".
- **Watch out:** requests over `SIGNIN_LIMIT` (per address) get `{ok: true}` and no DM, because the check runs after the response. Only `SIGNIN_IP_LIMIT` gives a visible 429.

### ARC-9 LLM proxy

A candidate's own server can reach OpenRouter with only its interview key. `handleLlm` in [`llm.js`](../../worker/llm.js) runs, in order: `LLM_LIMIT` by caller address; the key from `Authorization: Bearer` or `x-vibe-token`; the KV lookup plus an explicit `expiresAt` check; `LLM_LIMIT` by the key's hash. `GET /llm/v1/models` then lists the allowed models. `POST /llm/v1/chat/completions` needs `OPENROUTER_API_KEY` and the `LLM_BUDGET` binding (else 503), a body of at most 64 kB, and a validated request: model on the list, text-only messages, function tools only, `n` of 1, `max_tokens` within the cap, no streaming; other fields are dropped. It then reserves the worst-case cost in the key's `LlmBudget` before the call, scrubs the OpenRouter key from the answer, and settles to the cost OpenRouter reports. An OpenRouter 401, 402 or 403 reaches the candidate as 502, because it is about our account, not their key. Reserving first is what stops parallel calls from overspending together.

- **Modules:** [MOD-35](modules.md), [MOD-38](modules.md).
- **Entities:** [ENT-9](entities.md), [ENT-13](entities.md).
- **Read more:** [`worker/README.md`](../../worker/README.md), section "LLM proxy for candidates".
- **Watch out:** the proxy does not check the key's engine, so a key set to Deepgram still reaches OpenRouter: the proxy branch runs before the engine check in `index.js`.

## Trust boundaries

### ARC-10 Boundary: browser origin to Worker

Every path answers the origins in `ALLOWED_ORIGINS`. The candidate paths (`/engine`, `/agent/token`, `/deepgram-token`, `/llm/v1/chat/completions`, `/llm/v1/models`) also answer `PREVIEW_ORIGINS`, `http://localhost` and `http://127.0.0.1` on any port, and requests with no `Origin` at all (a candidate's own backend). `/admin/*` answers `ALLOWED_ORIGINS` only, and never a call without `Origin`. An unknown origin gets 403 and no CORS headers. CORS echoes the origin and sets `Vary: Origin`, so a CDN cannot serve one origin's header to another ([`index.js`](../../worker/index.js), `originAllowed`, `corsHeaders`; values in [`wrangler.toml`](../../worker/wrangler.toml)).

- **Modules:** [MOD-35](modules.md), [MOD-39](modules.md).
- **Entities:** [ENT-25](entities.md).
- **Read more:** [`deploy.md`](../deploy.md), section "Origins".
- **Watch out:** an `Origin` header is easy to forge outside a browser; the comment in `index.js` says so. The rule only keeps a preview page from driving the admin API through a visitor's browser. The key is what guards the candidate paths.

### ARC-11 Boundary: interview key to paid endpoints

A key must be alive in KV (`key:<token>`). The token endpoints check `TOKEN_IP_LIMIT` before looking the key up, so guessing costs as much as using. A key set to the other engine is refused with 403 before it spends its rate budget, and minting and `/engine` count in separate buckets keyed by the key's hash ([`index.js`](../../worker/index.js)). A key never opens `/admin/*`: that block resolves only `x-admin-session` (and `x-admin-token` on `/admin/people*`).

- **Modules:** [MOD-35](modules.md), [MOD-38](modules.md).
- **Entities:** [ENT-9](entities.md).
- **Read more:** [`worker/README.md`](../../worker/README.md), section "Backup engine".
- **Watch out:** expiry is enforced differently. The proxy checks `expiresAt` itself; the token endpoints trust KV's TTL alone, and the comment in `llm.js` says KV drops an expired key "not to the second".

### ARC-12 Boundary: admin authority

Admin authority is `x-admin-session`, resolved to an email and checked against `admin:<email>` on every request, so removing a person locks them out at once. `ADMIN_TOKEN` (header `x-admin-token`, timing-safe compare) is honoured only on paths starting `/admin/people`, never for keys; [`index.test.js`](../../worker/index.test.js) asserts the refusal on `/admin/keys`. Codes and sessions are stored hashed, so reading KV or the guard's storage does not sign anyone in ([`signin.js`](../../worker/signin.js)).

- **Modules:** [MOD-35](modules.md), [MOD-36](modules.md).
- **Entities:** [ENT-10](entities.md), [ENT-11](entities.md).
- **Read more:** [`worker/README.md`](../../worker/README.md), section "Signing in".
- **Watch out:** the comment above the sign-in routes in [`index.js`](../../worker/index.js) still says key management is "Guarded by ADMIN_TOKEN". The code says otherwise.

### ARC-13 Secrets and short-lived credentials

The Worker holds five secrets: `ELEVENLABS_API_KEY`, `DEEPGRAM_API_KEY`, `OPENROUTER_API_KEY`, `SLACK_BOT_TOKEN` and `ADMIN_TOKEN` (each read in [`index.js`](../../worker/index.js), [`signin.js`](../../worker/signin.js) or [`llm.js`](../../worker/llm.js), and none is in `[vars]` in [`wrangler.toml`](../../worker/wrangler.toml)). [`deploy.md`](../deploy.md) says the provider keys and `ADMIN_TOKEN` are bound with `wrangler secret put` and that a deploy does not touch them, so they never pass through CI. Only short-lived credentials reach the browser: a one-conversation ElevenLabs token and a 30-second Deepgram grant. The OpenRouter key is scrubbed from every upstream answer (`redact` in `llm.js`).

- **Modules:** [MOD-35](modules.md), [MOD-36](modules.md), [MOD-38](modules.md).
- **Entities:** [ENT-25](entities.md).
- **Read more:** [`deploy.md`](../deploy.md), section "Worker — Cloudflare".
- **Watch out:** `deploy.md` lists the secrets without `SLACK_BOT_TOKEN`; this list follows the code.

### ARC-14 Browser storage and origin separation

[`tokenStore.ts`](../../src/lib/tokenStore.ts) encrypts the stored secrets with an AES-GCM key created non-extractable. A copied database is useless on another machine, but the file's own header says it does not stop script already running on the same origin. That is why previews are served from another GitHub account's Pages: `github.io` is on the Public Suffix List, so it is a different site, and unreviewed code cannot share IndexedDB with the admin session ([`deploy.md`](../deploy.md), "Where previews live"). `VITE_PREVIEW` turns `?admin` into a notice, but only as a convenience: a pull request can rewrite the code that reads it ([`main.tsx`](../../src/main.tsx)).

- **Modules:** [MOD-1](modules.md), [MOD-8](modules.md).
- **Entities:** [ENT-14](entities.md).
- **Read more:** [`deploy.md`](../deploy.md), section "Where previews live".
- **Watch out:** all previews share one origin with each other, so one preview can read a key saved by another.

## Delivery and operations

### ARC-15 CI trust model

No credential that can write ever runs fork code. Fork code runs only in `pull_request` jobs with `contents: read` and no secrets ([`ci.yml`](../../.github/workflows/ci.yml), [`preview-pr-build.yml`](../../.github/workflows/preview-pr-build.yml)). A job that holds a write credential either runs no project code (the `publish` jobs, [`preview-pr-deploy.yml`](../../.github/workflows/preview-pr-deploy.yml), [`preview-pr-cleanup.yml`](../../.github/workflows/preview-pr-cleanup.yml)) or deploys exactly the commit CI tested and refuses a run from a fork branch named `main` (the `head_repository` check in [`deploy.yml`](../../.github/workflows/deploy.yml) and [`worker.yml`](../../.github/workflows/worker.yml)). Hardening on top: `npm ci --ignore-scripts`, `persist-credentials: false` except on the checkout that pushes, no npm cache in deploy builds, actions pinned by SHA, Wrangler pinned to an exact version, `harden-runner` in audit mode on the deploy and preview jobs, and zizmor and dependency review in [`analysis.yml`](../../.github/workflows/analysis.yml).

- **Modules:** [MOD-43](modules.md).
- **Entities:** —
- **Read more:** [`deploy.md`](../deploy.md), section "Fork previews".
- **Watch out:** dependency review runs on pull requests only; zizmor runs on pull requests and on pushes to `main`.

### ARC-16 Deployment topology

The frontend: `deploy.yml` runs after a successful CI run on `main` (or by hand), builds with the repository variable `VITE_WORKER_URL` and the default base `/voice-lab/` ([`vite.config.ts`](../../vite.config.ts)), and replaces the whole `gh-pages` branch of this repository, served at `https://unimatch-hiring.github.io/voice-lab/`. The Worker: `worker.yml` runs after the same CI run and deploys `worker/` only when the last commit touched `worker/` or the run was started by hand; the default address is in [`config.ts`](../../src/lib/config.ts). Previews live in `unimatch-screening/voice-lab-previews` ([ARC-17](architecture.md)). CI secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `PREVIEWS_DEPLOY_KEY`. Both deploy workflows run after every green CI run on `main`, so [`deploy.md`](../deploy.md) holds as an effect (a frontend edit does not redeploy the Worker) and not as a trigger description.

- **Modules:** [MOD-44](modules.md).
- **Entities:** —
- **Read more:** [`deploy.md`](../deploy.md).
- **Watch out:** `worker.yml` has `cancel-in-progress: true` and decides by comparing the last commit with its parent. If a run for a commit that touched `worker/` is cancelled by a newer run whose commit did not, the newer run skips the deploy, and the Worker change waits for a later `worker/` commit or a manual run. Also, only `preview-pr-build.yml` unsets an empty `VITE_WORKER_URL`; `deploy.yml` and `preview.yml` pass the variable as is. If the variable is set but empty and Vite exposes it as an empty string, `??` in `loadConfig` would not fall back and the page would stay offline. Whether that applies depends on the variable (see Open questions).

### ARC-17 Previews

Three lines. A branch pushed to this repository (not `main`, not `gh-pages`) is built with its own `BASE_PATH` and `VITE_PREVIEW=1` and pushed to the previews repository with a deploy key ([`preview.yml`](../../.github/workflows/preview.yml)). A fork's pull request is built without secrets in `preview-pr-build.yml`; `preview-pr-deploy.yml` (always the copy on `main`) publishes it after the artifact is unpacked by [`unpack-artifact.py`](../../.github/scripts/unpack-artifact.py). `preview-pr-cleanup.yml` removes it when the pull request closes. Four branch previews and four fork previews are kept.

- **Modules:** [MOD-42](modules.md), [MOD-45](modules.md).
- **Entities:** —
- **Read more:** [`deploy.md`](../deploy.md), sections "Branch previews" and "Fork previews".
- **Watch out:** —

### ARC-18 Observability

Workers Logs keeps every request (`head_sampling_rate = 1` in [`wrangler.toml`](../../worker/wrangler.toml)). Every refusal writes one JSON line with `reason`, `path`, `origin` and `method`, and no token, key or address; `/admin/keys/<id>` is logged as `/admin/keys/:id` ([`index.js`](../../worker/index.js), `logRefusal`). Sign-in failures are `console.warn` lines in [`signin.js`](../../worker/signin.js), and they do include the email and the address.

- **Modules:** [MOD-35](modules.md), [MOD-36](modules.md), [MOD-39](modules.md).
- **Entities:** —
- **Read more:** [`worker/README.md`](../../worker/README.md), section "Who may call it".
- **Watch out:** a refusal line carries no address, but a sign-in failure line does.

## Constraints and why

### ARC-19 Checks, tests and proof

Done means `npm test` and `npm run build` both pass, with the output shown; the build includes `tsc -b` ([`package.json`](../../package.json), [`CLAUDE.md`](../../CLAUDE.md)). CI runs both on every push to `main` and every pull request. A live turn needs the deployed Worker and a key, so behaviour is proven by tests: [`agentSession.test.ts`](../../src/lib/pipeline/agentSession.test.ts) drives the SDK callbacks directly. Tests assert what the product promises, not numbers the code assigns, which is why [`sprites.test.ts`](../../src/scene/sprites.test.ts) measures pixels. The decoder it uses, [`decodePng.ts`](../../src/scene/decodePng.ts), is test-only and Node-only.

- **Modules:** [MOD-31](modules.md).
- **Entities:** —
- **Read more:** [`CLAUDE.md`](../../CLAUDE.md) and [`conventions.md`](../conventions.md), section "Tests".
- **Watch out:** [`tsconfig.json`](../../tsconfig.json) includes `src` only, so `npm run build` does not type-check `worker/`, `scripts/` or `tools/`; the Worker is checked only by its tests. Those run in the same jsdom environment as the browser tests ([`vite.config.ts`](../../vite.config.ts)), and `previews.test.js` reads files relative to `process.cwd()`, so it must run from the repository root.

### ARC-20 Scene and pipeline boundary

The rule: `src/scene/*` does not import `src/lib/pipeline/*`, so the pipeline does not know it is being drawn and either half changes without breaking the other. Two facts about the code, with no ruling. No file in `src/scene/` imports `lib/pipeline/*`, and no production pipeline file imports `src/scene/` (only `agentSession.test.ts` imports `scene/turnModel`). [`Mouth.tsx`](../../src/scene/Mouth.tsx) imports four `lib/mouth*` modules, while the rule in [`CLAUDE.md`](../../CLAUDE.md) and [`conventions.md`](../conventions.md) says "only `types.ts` and `events.ts`". No test or lint rule checks imports.

- **Modules:** [MOD-23](modules.md), [MOD-30](modules.md).
- **Entities:** —
- **Read more:** [`conventions.md`](../conventions.md), section "Module boundaries".
- **Watch out:** whether the `Mouth.tsx` imports are an accepted reading of the rule is open (see Open questions).

### ARC-21 High-frequency data in refs

Audio frames, tokens, animation frames and stage progress live in refs, and one `requestAnimationFrame` reads them and draws, with zero React renders per frame. A 100 Hz event stream turned into 100 renders a second makes the UI lag, and then the timings stop being honest ([`conventions.md`](../conventions.md)). [`render-count.test.tsx`](../../src/scene/render-count.test.tsx) fails if this slips.

- **Modules:** [MOD-26](modules.md), [MOD-30](modules.md).
- **Entities:** —
- **Read more:** [`conventions.md`](../conventions.md), section "High-frequency data".
- **Watch out:** —

### ARC-22 Dependencies, comments, SDK authority, branches

Four smaller rules, each with its reason. No new runtime dependencies beyond React and the ElevenLabs client ([`package.json`](../../package.json) lists exactly those three packages), because a dependency arriving in a pull request is code that runs in CI and in the browser; the dependency-review job in [`analysis.yml`](../../.github/workflows/analysis.yml) is the CI-side reminder. Comments say only what the code cannot, in one or two lines. For ElevenLabs events the SDK's `.d.ts` is the authority for shape and its `.js` for order; what the docs say is observation. A green CI run on `main` deploys, so `main` is never pushed to directly, and commit subjects are plain imperative sentences without prefixes ([`CLAUDE.md`](../../CLAUDE.md)).

- **Modules:** —
- **Entities:** —
- **Read more:** [`conventions.md`](../conventions.md), sections "Comments" and "Dependencies".
- **Watch out:** —

## Talk to Kids

A second, local-only piece beside the Worker: a small Node server that stores kids, their conversations and the instructions the voice agent runs under. Nothing here is deployed. The contract between the streams is [`server/contract.ts`](../../server/contract.ts); how to run it is [`talk-to-kids.md`](../talk-to-kids.md).

### ARC-23 Local kids server

One Node process, `npm run server`, listening on port 8790 (`KIDS_PORT`). It uses node built-ins only (no new runtime dependency, see [ARC-22](architecture.md)) and runs TypeScript by type stripping, so `server/` uses erasable syntax only ([`contract.ts`](../../server/contract.ts), header). State is one JSON file, `server/data/store.json` (`KIDS_DATA`), written atomically; tests use an in-memory store instead. The Worker is unchanged and the process is not deployed, so no public host holds children's conversations (starting assumption A5 in [`talk-to-kids.md`](../talk-to-kids.md)). Conversation and person ids live here and nowhere else. The text analysis is a deterministic heuristic, not a model call (A1).

- **Modules:** [MOD-47](modules.md) to [MOD-57](modules.md).
- **Entities:** [ENT-26](entities.md) to [ENT-36](entities.md).
- **Read more:** [`talk-to-kids.md`](../talk-to-kids.md).
- **Watch out:** `tsconfig.json` must include `server/` for `tsc -b` to check it; the readiness file plans that change, so confirm it landed.

### ARC-24 Kids trust boundaries

Three callers, three credentials. A parent holds a bearer token from signup or signin; the server stores only its sha256 ([ENT-28](entities.md)). A kid holds a session token from `POST /api/kid/session`, given only for the right link token and link password, and the session is bound to the device id ([ENT-29](entities.md), [ENT-30](entities.md)). Every kid route recomputes the device id from the `x-device` header and the caller's IP prefix; a mismatch answers 401 `device-changed` and the page asks for the password again. Browser access is limited by CORS to `http://localhost:5173`, `http://localhost:4173` and `https://unimatch-hiring.github.io`. Passwords are scrypt hashes. The kid's own routes never return forgotten nodes; only the parent routes do, flagged ([ENT-32](entities.md)).

- **Modules:** [MOD-48](modules.md), [MOD-50](modules.md), [MOD-51](modules.md), [MOD-52](modules.md).
- **Entities:** [ENT-26](entities.md), [ENT-28](entities.md) to [ENT-30](entities.md).
- **Read more:** the route table at the end of [`contract.ts`](../../server/contract.ts).
- **Watch out:** the fingerprint is coarse on purpose (browser attributes plus an IP prefix), so it separates devices loosely and is not proof of identity. Parent accounts have no email verification (A4).

### ARC-25 Kid and guardian pages

Two more pages in the one browser bundle, picked by query string like the others ([ARC-2](architecture.md)): `?kid=<linkToken>` for the child and `?guardian` for the parent. The kid page asks the server for the instructions and passes them to the voice session as `SessionDeps.systemPrompt`; it posts what the kid and the agent say back to the server. The guardian page signs the parent in, creates kids, sets the link password and shows each conversation as a tree. Both talk to the server at `VITE_KIDS_SERVER_URL` (default `http://localhost:8790`). The kid page reuses the live scene and sessions; the scene still does not import the pipeline ([ARC-20](architecture.md)).

- **Modules:** [MOD-58](modules.md) to [MOD-65](modules.md).
- **Entities:** [ENT-27](entities.md), [ENT-31](entities.md).
- **Read more:** [`talk-to-kids.md`](../talk-to-kids.md).
- **Watch out:** a published build has no reachable server (A5), so these pages work only on a developer machine.

## Open questions

- Is `Mouth.tsx` importing the `lib/mouth*` modules an accepted reading of the scene rule, or a violation? `CLAUDE.md` and `conventions.md` say "only `types.ts` and `events.ts`", and the code does otherwise. ([`CLAUDE.md`](../../CLAUDE.md), [`Mouth.tsx`](../../src/scene/Mouth.tsx)) ([ARC-20](architecture.md))
- Do `ALLOWED_ORIGINS` and `PREVIEW_ORIGINS` match the origins the Pages sites are actually served from? Only the file values are visible. ([`wrangler.toml`](../../worker/wrangler.toml)) ([ARC-10](architecture.md))
- Is the repository variable `VITE_WORKER_URL` set and non-empty for `deploy.yml` and `preview.yml`, and does Vite expose an empty variable as an empty string? Neither can be seen from the repository. ([`deploy.yml`](../../.github/workflows/deploy.yml), [`preview-pr-build.yml`](../../.github/workflows/preview-pr-build.yml)) ([ARC-16](architecture.md))
- Are `ADMIN_TOKEN`, `DEEPGRAM_API_KEY`, `OPENROUTER_API_KEY` and `SLACK_BOT_TOKEN` bound in production? Secret presence is not visible. ([`worker/README.md`](../../worker/README.md)) ([ARC-13](architecture.md))
- Which Pages source settings serve `unimatch-hiring/voice-lab` and `unimatch-screening/voice-lab-previews`? Repository settings live outside the repository. ([`deploy.md`](../deploy.md)) ([ARC-16](architecture.md))
- Is it intended that a cancelled `worker.yml` run can leave a `worker/` change undeployed? ([`worker.yml`](../../.github/workflows/worker.yml)) ([ARC-16](architecture.md))
- Do the Deepgram message names in `deepgramSession.ts` match the current Deepgram Voice Agent docs? No network was available. ([`deepgramSession.ts`](../../src/lib/pipeline/deepgramSession.ts)) ([ARC-4](architecture.md))
- Three doc passages disagree with the code and are left unedited. The second paragraph of "Who may call it" in [`worker/README.md`](../../worker/README.md) and the "Origins" section of [`deploy.md`](../deploy.md) list the preview-reachable endpoints without `/llm/v1/...`, while the code includes them. The secrets list in `deploy.md` omits `SLACK_BOT_TOKEN`. `deploy.md` says `worker.yml` "runs only on changes under `worker/`" and `deploy.yml` "publishes on push to `main`", while both run after every green CI run on `main`. ([ARC-10](architecture.md), [ARC-13](architecture.md), [ARC-16](architecture.md))
- Should a kid's forget hard-delete, so the parent sees only a tombstone, instead of hiding the content from the agent and keeping it for the guardian? The default is the second (A3). ([talk-to-kids.md](../talk-to-kids.md)) ([ARC-24](architecture.md))
- Do the default `VITE_KIDS_SERVER_URL` and the three CORS origins fit how the pages are really served? Only the contract is visible; the server code was written in parallel. ([contract.ts](../../server/contract.ts)) ([ARC-23](architecture.md), [ARC-25](architecture.md))
