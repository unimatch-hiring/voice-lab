# Features

Diátaxis form: reference. This page answers what a person can do with the product, who does it, how it is reached, which modules and entities carry it, which tests prove it, and where it stops. Ids and how they connect: [README](README.md).

## The live page

### FEA-1 Live talk

A person holding an interview key opens the page, presses one button and talks; the page shows the pipeline's stages as they happen. Each start opens a paid session, so the button is disabled while one is starting ([`App.tsx`](../../src/App.tsx), `App` and `toggleConversation`).

- **Who:** a candidate or an interviewer with an interview key.
- **How reached:** the page with no query string ([`route.ts`](../../src/lib/route.ts), `pickRoute` returns `app`).
- **Modules:** MOD-2, MOD-7, MOD-9, MOD-13, MOD-21, MOD-22, MOD-23, MOD-24, MOD-25, MOD-26, MOD-27, MOD-28, MOD-29, MOD-30
- **Entities:** ENT-4, ENT-5, ENT-6, ENT-7, ENT-9
- **Tests:** [`start-conversation.test.tsx`](../../src/start-conversation.test.tsx) (no second paid session on a double press, button disabled while starting, a session still starting at unmount is closed); the session tests [`agentSession.test.ts`](../../src/lib/pipeline/agentSession.test.ts) and [`deepgramSession.test.ts`](../../src/lib/pipeline/deepgramSession.test.ts).
- **Limits:** needs the deployed Worker and a live key: `loadConfig` in [`config.ts`](../../src/lib/config.ts) marks the page `offline` without a token, and the start button stays disabled. The engine is asked of the Worker before every start (`transport.engine()` in `toggleConversation`), so a switch applies to the next conversation, not the running one. The ElevenLabs `vad` and `stt` lanes draw only if the agent sends the events that open them; that setting lives on the agent, not in this repository.
- **Read more:** [pipeline](../pipeline.md), stage mapping and the dead-lane case.

### FEA-2 Token gate

A visitor pastes the interview key once and the page keeps it, so live mode needs no rebuild. The published build ships without a token on purpose ([`config.ts`](../../src/lib/config.ts), `loadConfig`).

- **Who:** any visitor with a key.
- **How reached:** the field is on screen while no token is stored. With a token it sits behind "settings", next to "Forget token" ([`App.tsx`](../../src/App.tsx), `TokenGate`).
- **Modules:** MOD-2, MOD-7, MOD-8
- **Entities:** ENT-14
- **Tests:** [`token-gate.test.tsx`](../../src/token-gate.test.tsx) (the gate tests at the top of the file).
- **Limits:** no check on the format of the pasted value. A wrong or expired key shows up only when a start fails (FEA-3). `VITE_VIBE_TOKEN` at build time takes the place of the stored token: `loadConfig` uses `??`, so any defined value wins.
- **Read more:** the storage design is explained in the header comment of [`tokenStore.ts`](../../src/lib/tokenStore.ts).

### FEA-3 Start failure messages

When a start fails the status line says what to do, not the browser's raw wording ([`App.tsx`](../../src/App.tsx), `startFailureMessage`).

- **Who:** a visitor whose start failed.
- **How reached:** shown in the status line under the start button.
- **Modules:** MOD-2, MOD-9
- **Entities:** ENT-19
- **Tests:** [`token-gate.test.tsx`](../../src/token-gate.test.tsx) (the `startFailureMessage` cases and "start failures on the backup engine").
- **Limits:** a denied or missing microphone is named first. On Deepgram a Worker 401 (`WorkerError` in [`transport.ts`](../../src/lib/transport.ts)) means the token and anything else means the backup engine is down. On ElevenLabs, text matching `401|403|token` means the token, and any other message is shown as it came.
- **Read more:** —

### FEA-4 Backup engine

When ElevenLabs is down, an admin moves a key to Deepgram and the candidate keeps talking, with a notice that the voice is English only. The engine is set when the key is issued or later from the admin list ([`worker/index.js`](../../worker/index.js), `setKeyEngine`).

- **Who:** an admin switches; the candidate sees the notice.
- **How reached:** `PATCH /admin/keys/:id` with `{engine}`, or the engine chosen when the key is issued (FEA-10). The page shows `BACKUP_ENGINE_NOTICE` from [`engine.ts`](../../src/lib/engine.ts) when `/engine` answers `deepgram`.
- **Modules:** MOD-3, MOD-10, MOD-13, MOD-24, MOD-25, MOD-35
- **Entities:** ENT-5, ENT-6, ENT-7, ENT-9
- **Tests:** [`index.test.js`](../../worker/index.test.js) ("choosing the engine", "a key reaches only its own engine"); [`token-gate.test.tsx`](../../src/token-gate.test.tsx) ("the backup engine notice").
- **Limits:** English only: `DEEPGRAM_MODELS` in [`deepgramSession.ts`](../../src/lib/pipeline/deepgramSession.ts) uses `nova-3` with `language: "en"` and an English Aura voice. There is no `vad` lane on this engine, and `llmTokens` stays 0. A key mints only for its own engine; the other token endpoint answers 403 (`ENDPOINT_ENGINE` in `worker/index.js`).
- **Read more:** [pipeline](../pipeline.md), "Backup engine: Deepgram".

### FEA-5 Timing view

The live page always shows what each stage took: a scrolling waterfall, the transcript, and a breakdown of the last finished turn. The breakdown stays on screen because the waterfall's window is six seconds ([`StageBreakdown.tsx`](../../src/scene/StageBreakdown.tsx), header comment; `WINDOW_MS` in [`Waterfall.tsx`](../../src/scene/Waterfall.tsx)).

- **Who:** any visitor on the live page.
- **How reached:** always present on the live page (FEA-1).
- **Modules:** MOD-26, MOD-27, MOD-28, MOD-29
- **Entities:** ENT-1, ENT-2, ENT-3, ENT-4, ENT-22
- **Tests:** [`render-count.test.tsx`](../../src/scene/render-count.test.tsx), [`turnModel.test.ts`](../../src/scene/turnModel.test.ts), [`stage-breakdown.test.tsx`](../../src/scene/stage-breakdown.test.tsx), [`agentSession.test.ts`](../../src/lib/pipeline/agentSession.test.ts) (the end-to-end time is the turn's wall-clock time).
- **Limits:** the numbers are durations between events, not latencies reported by a vendor. The bars in `StageBreakdown` are shares of the turn's wall-clock time, so they can add up to more than 100%. [`Transcript.tsx`](../../src/scene/Transcript.tsx) has no test of its own.
- **Read more:** [pipeline](../pipeline.md), "Turn boundaries".

### FEA-6 Mouth lip sync

The character's mouth follows the sound leaving the speaker. It appears on the live page and on the bench (FEA-7).

- **Who:** any visitor on the live page; a maintainer on the bench.
- **How reached:** always present on the live page ([`App.tsx`](../../src/App.tsx) renders `Mouth`).
- **Modules:** MOD-17, MOD-18, MOD-19, MOD-20, MOD-30
- **Entities:** ENT-21
- **Tests:** [`mouth-liveness.test.tsx`](../../src/scene/mouth-liveness.test.tsx), [`mouthFrame.test.ts`](../../src/lib/mouthFrame.test.ts), [`mouthLevel.test.ts`](../../src/lib/mouthLevel.test.ts), [`mouthShape.test.ts`](../../src/lib/mouthShape.test.ts), [`mouthFrames.test.ts`](../../src/scene/mouthFrames.test.ts), [`sprites.test.ts`](../../src/scene/sprites.test.ts).
- **Limits:** five shapes are selected at runtime although eight visemes are drawn: `LADDER` in [`mouthFrames.ts`](../../src/lib/mouthFrames.ts) addresses five, `MOUTH_SPRITES` lists eight. It reads the agent's output only, never the microphone. The mouth closes when the tab is hidden ([`Mouth.tsx`](../../src/scene/Mouth.tsx)), and, through `mouthSpectrum` in [`agentSession.ts`](../../src/lib/pipeline/agentSession.ts), when the SDK's buffer stops changing for `FROZEN_MS` or the session is no longer running.
- **Read more:** [mouth](../mouth.md), "Invariants" and "Thresholds".

## Maintainer modes

### FEA-7 `?bench`

A page that replays recorded speech through the live mouth path without a microphone, so a lip-sync change can be judged by two runs that differ only by the code between them ([`LipSyncBench.tsx`](../../src/bench/LipSyncBench.tsx), header comment).

- **Who:** a maintainer.
- **How reached:** `?bench`. Nothing links to it. It also works on preview builds: the preview flag changes only `?admin` ([`route.ts`](../../src/lib/route.ts), `pickRoute`).
- **Modules:** MOD-6, MOD-17, MOD-19, MOD-20, MOD-30, MOD-33, MOD-34
- **Entities:** ENT-16, ENT-18
- **Tests:** [`route.test.ts`](../../src/lib/route.test.ts) covers the route only. The bench page itself has no test.
- **Limits:** three fixtures, hard-coded in `FIXTURES`. Needs no Worker and no key.
- **Read more:** [mouth](../mouth.md), "Checking a change".

### FEA-8 `?record`

A control on the live page that saves the conversation to a JSON file when it ends: lines with timings plus the metrics of every turn. It is off unless asked for, so the published page is unchanged ([`recorder.ts`](../../src/lib/recorder.ts), `Recorder`; [`App.tsx`](../../src/App.tsx), `saveRecording`).

- **Who:** a maintainer.
- **How reached:** `?record` added to the live page (FEA-1).
- **Modules:** MOD-2, MOD-16
- **Entities:** ENT-15
- **Tests:** [`recorder.test.ts`](../../src/lib/recorder.test.ts). The control on the page has no test.
- **Limits:** the file has no audio. It downloads when the user ends the conversation, and also when the agent or an error ends it (`onEnded` in `App`). A recording is not a bench fixture: the shapes and the places differ, and nothing converts one to the other.
- **Read more:** [deploy](../deploy.md), "Recording fixtures".

## Admin

### FEA-9 Admin sign-in

An interviewer on the allowlist types their work email, receives a code as a Slack message and trades it for a session. This replaced a shared password: access is removed one person at a time ([`signin.js`](../../worker/signin.js), header comment).

- **Who:** an interviewer whose address is on the allowlist (FEA-11).
- **How reached:** `?admin` on the main site, or on a local dev or `vite preview` origin ([`Admin.tsx`](../../src/Admin.tsx); `ALLOWED_ORIGINS` in [`wrangler.toml`](../../worker/wrangler.toml)).
- **Modules:** MOD-3, MOD-10, MOD-36, MOD-37
- **Entities:** ENT-10, ENT-11, ENT-12, ENT-14
- **Tests:** [`admin.test.tsx`](../../src/admin.test.tsx), [`adminKeys.test.ts`](../../src/lib/adminKeys.test.ts) ("sign-in by code"), [`index.test.js`](../../worker/index.test.js) ("signing in by code", "limits per caller address", "counting sign-in attempts").
- **Limits:** needs Slack to be up. The code has 8 digits and lives ten minutes; five wrong tries burn it. Three codes per 15 minutes and ten per day per address (`CODE_LIMIT`, `CODES_PER_DAY` in [`guard.js`](../../worker/guard.js)). The session lasts four hours (`SESSION_TTL_SECONDS` in [`signin.js`](../../worker/signin.js)). A request over the per-address `SIGNIN_LIMIT` is refused silently: the answer is still `{ok: true}` and no message is sent, because that check runs after the response is built. Only `SIGNIN_IP_LIMIT` gives a visible 429. The page shows "That code did not work." for every 401, including an expired session during issue or revoke.
- **Read more:** [worker README](../../worker/README.md), "Signing in".

### FEA-10 Interview key management

A signed-in interviewer issues keys for candidates, sees the live ones with their time left and spend, switches a key's engine, revokes a key and signs out ([`Admin.tsx`](../../src/Admin.tsx); [`adminKeys.ts`](../../src/lib/adminKeys.ts), `createAdminClient`).

- **Who:** a signed-in interviewer.
- **How reached:** the admin page after sign-in (FEA-9).
- **Modules:** MOD-3, MOD-10, MOD-35, MOD-37, MOD-38
- **Entities:** ENT-9, ENT-13, ENT-20
- **Tests:** [`admin-session.test.tsx`](../../src/admin-session.test.tsx), [`adminKeys.test.ts`](../../src/lib/adminKeys.test.ts), [`index.test.js`](../../worker/index.test.js) ("issuing interview keys", "listing and revoking", "the key list never carries a usable key", "limits on issuing keys", "signing out"), [`llm.test.js`](../../worker/llm.test.js) ("spending in the admin list").
- **Limits:** the page offers 2, 4 or 8 hours (`TTL_CHOICES`); the API accepts up to 24 (`MAX_TTL_HOURS` in [`worker/index.js`](../../worker/index.js)). The page sends no `budgetUsd`, so every key issued from it gets the default $5 (`DEFAULT_BUDGET_USD` in [`llm.js`](../../worker/llm.js)); another budget is possible through the API only. Each admin may issue 30 keys an hour (`KEYS_PER_HOUR` in [`guard.js`](../../worker/guard.js)). The full key is shown once, at issue; the list carries a hint only.
- **Read more:** [worker README](../../worker/README.md), "Interview keys".

### FEA-11 Allowlist (`/admin/people`)

The list of people who may sign in, kept in KV so that adding someone is not a deploy ([`signin.js`](../../worker/signin.js), `addPerson`, `removePerson`).

- **Who:** an admin with a session, or anyone holding `ADMIN_TOKEN` (the bootstrap password).
- **How reached:** API only: `GET` and `POST /admin/people`, `DELETE /admin/people/:email`. The admin page has no screen for it.
- **Modules:** MOD-35, MOD-36
- **Entities:** ENT-10
- **Tests:** [`index.test.js`](../../worker/index.test.js) ("removing admins", and the bootstrap and no-`ADMIN_TOKEN` cases).
- **Limits:** needs an origin from `ALLOWED_ORIGINS`, like every admin call. Nobody removes themselves or the last admin. The bootstrap password opens `/admin/people*` only; it cannot issue keys ([`worker/index.js`](../../worker/index.js), `bootstrapAllowed`).
- **Read more:** [worker README](../../worker/README.md), "Signing in".

### FEA-12 Sign-in alerts

All admins on the list get a Slack message when one address passes ten code requests or ten failed codes in ten minutes, at most once per window ([`guard.js`](../../worker/guard.js), `shouldAlert`; [`signin.js`](../../worker/signin.js), `alertAdmins`).

- **Who:** every admin on the allowlist receives it.
- **How reached:** sent by the Worker; nothing to open.
- **Modules:** MOD-36, MOD-37
- **Entities:** ENT-10, ENT-12
- **Tests:** [`index.test.js`](../../worker/index.test.js) ("counting sign-in attempts", the two alert tests).
- **Limits:** the alert fires at the eleventh event (`count <= ALERT_THRESHOLD` gives none). Counts are per address.
- **Read more:** —

### FEA-13 `?admin` on a preview

On a preview build `?admin` shows "The admin page is not available in a preview." and never reads or writes the admin session ([`main.tsx`](../../src/main.tsx); [`route.ts`](../../src/lib/route.ts), `pickRoute`).

- **Who:** a visitor of a preview.
- **How reached:** `?admin` on a preview build (`VITE_PREVIEW=1`).
- **Modules:** MOD-1, MOD-6
- **Entities:** ENT-18
- **Tests:** [`route.test.ts`](../../src/lib/route.test.ts); [`index.test.js`](../../worker/index.test.js) ("a pull request preview").
- **Limits:** the flag is a convenience, as `main.tsx` says: a pull request can rewrite it. The real protection is that previews are served from another origin and the Worker refuses that origin under `/admin/`.
- **Read more:** [deploy](../deploy.md), "Origins".

## Worker endpoints

| Path | Method | Feature |
|---|---|---|
| `/admin/signin` | `POST` | FEA-9 |
| `/admin/verify` | `POST` | FEA-9 |
| `/admin/signout` | `POST` | FEA-10 |
| `/admin/keys` | `POST`, `GET` | FEA-10 |
| `/admin/keys/:id` | `PATCH`, `DELETE` | FEA-10 |
| `/admin/people` | `GET`, `POST` | FEA-11 |
| `/admin/people/:email` | `DELETE` | FEA-11 |
| `/engine` | `POST` | FEA-14 |
| `/agent/token` | `POST` | FEA-14 |
| `/deepgram-token` | `POST` | FEA-14 |
| `/llm/v1/models` | `GET` | FEA-15 |
| `/llm/v1/chat/completions` | `POST` | FEA-15 |

Every path also answers `OPTIONS` with 204 for an allowed origin ([`worker/index.js`](../../worker/index.js), `fetch`).

### FEA-14 Candidate Worker endpoints

Three endpoints for a candidate's page or a candidate's own backend, all guarded by the interview key in `x-vibe-token`: which engine the key is set to, an ElevenLabs session token, and a short-lived Deepgram grant. The browser never sees the vendor API key ([`worker/index.js`](../../worker/index.js), `fetch`).

- **Who:** the live page (FEA-1) and a candidate's own backend, which sends no `Origin`.
- **How reached:** `POST /engine`, `POST /agent/token`, `POST /deepgram-token`.
- **Modules:** MOD-35
- **Entities:** ENT-9
- **Tests:** [`index.test.js`](../../worker/index.test.js) ("minting a session token", "who may call the candidate's endpoints", "minting a Deepgram grant", "limits on spending minutes").
- **Limits:** `POST` only. 30 requests a minute per IP and 20 a minute per key (`TOKEN_IP_LIMIT`, `TOKEN_KEY_LIMIT` in [`wrangler.toml`](../../worker/wrangler.toml)); `/engine` and the two token paths count in separate key buckets. Both limits count per Cloudflare location, so they are approximate. 502 when the vendor fails; 503 when `DEEPGRAM_API_KEY` is not set. Any other path answers 405 for a non-`POST` and 404 for a `POST`; this includes an unknown `/admin/` path from a signed-in caller. Expiry and revocation on these three endpoints rest on KV alone (see ENT-9).
- **Read more:** [worker README](../../worker/README.md), "Who may call it" and "Rate limits".

### FEA-15 LLM proxy for candidates

An OpenAI-compatible endpoint a candidate's server calls with the interview key as the API key. It forwards to OpenRouter and meters spend per key, so the OpenRouter key stays in the Worker ([`llm.js`](../../worker/llm.js), `handleLlm`).

- **Who:** a candidate's own server, through any OpenAI client with base URL `<worker>/llm/v1`.
- **How reached:** `GET /llm/v1/models`, `POST /llm/v1/chat/completions`.
- **Modules:** MOD-38
- **Entities:** ENT-9, ENT-13
- **Tests:** [`llm.test.js`](../../worker/llm.test.js).
- **Limits:** only models in `LLM_MODELS`; text only; `max_tokens` at most 1024; no streaming; the body at most 64 kB (`MAX_BODY_BYTES`). Each key has a dollar budget, and a call that does not fit its reservation gets 402. 120 requests a minute per IP and per key. The proxy ignores the key's engine: a Deepgram-only key still reaches OpenRouter. It checks `expiresAt` itself, but a revoked key can still reach it for up to a minute because KV reads are cached at the edge (see ENT-9). Without `OPENROUTER_API_KEY` it answers 503.
- **Read more:** [worker README](../../worker/README.md), "LLM proxy for candidates".

## Maintainer tools and delivery

### FEA-16 Key audit

A read-only list of live interview keys: masked key, label, time left and LLM spend, with flags for what an auditor should look at ([`audit-keys.mjs`](../../scripts/audit-keys.mjs), `concerns`).

- **Who:** an interviewer or a maintainer.
- **How reached:** `node scripts/audit-keys.mjs <email>`, which asks for the Slack code, or with `VOICE_LAB_ADMIN_SESSION` in the environment.
- **Modules:** MOD-41
- **Entities:** ENT-9, ENT-11
- **Tests:** [`audit-keys.test.mjs`](../../scripts/audit-keys.test.mjs).
- **Limits:** reads only; revoking stays on the admin page. It prints the hint, never the key. It flags a missing label, a key issued for over 8 hours, spend at 80% of budget and a key past expiry.
- **Read more:** [worker README](../../worker/README.md), "Auditing the keys".

### FEA-17 Sprite build

Builds the mouth sprites in `public/face/` from generated frames, so everything outside the mouth is bit-identical between frames ([`build-face-sprites.py`](../../tools/build-face-sprites.py), header comment).

- **Who:** a maintainer.
- **How reached:** `python3 tools/build-face-sprites.py <frames dir>`.
- **Modules:** MOD-40
- **Entities:** —
- **Tests:** the output is checked by [`sprites.test.ts`](../../src/scene/sprites.test.ts) and [`mouthFrames.test.ts`](../../src/scene/mouthFrames.test.ts); the script has no test of its own.
- **Limits:** without an argument it reads a path that exists only on one machine (`SRC` defaults to `/tmp/vl-face/racoon`).
- **Read more:** [mouth](../mouth.md), "What the sprites can actually show".

### FEA-18 Previews

A pushed branch or a fork's pull request gets its own URL, so a change can be looked at without merging it. Previews are served from another account's Pages, so unreviewed code shares no browser storage with the admin page ([`preview.yml`](../../.github/workflows/preview.yml), header comment).

- **Who:** a maintainer and a reviewer.
- **How reached:** push a branch (`…/branch/<slug>/`) or open a pull request from a fork (`…/pr-<N>/`; the `preview` label runs the build again, see [`preview-pr-build.yml`](../../.github/workflows/preview-pr-build.yml)). The link arrives as a pull request comment, a deployment and the run summary.
- **Modules:** MOD-42, MOD-45
- **Entities:** —
- **Tests:** [`previews.test.js`](../../worker/previews.test.js).
- **Limits:** `KEEP: 4` of each kind; past that the oldest go. Dependabot branches get none. All previews share one origin (`PREVIEWS_URL`), and the page's database name is fixed (`DB_NAME` in [`tokenStore.ts`](../../src/lib/tokenStore.ts)), so a key saved in one preview is readable from another. Every preview build sets `VITE_PREVIEW=1`.
- **Read more:** [deploy](../deploy.md), "Where previews live", "Branch previews" and "Fork previews".

### FEA-19 Deploy pipeline

A merge to `main` publishes the page and, if the last commit touched `worker/`, deploys the Worker. Both run after CI passes, not on the push, so red tests do not publish ([`deploy.yml`](../../.github/workflows/deploy.yml), header comment).

- **Who:** a maintainer.
- **How reached:** a merge to `main`, or a manual run of either workflow.
- **Modules:** MOD-43, MOD-44, MOD-45 (the test below reads its workflows)
- **Entities:** —
- **Tests:** [`previews.test.js`](../../worker/previews.test.js) ("only the main deploy writes this repository's Pages branch").
- **Limits:** the page is always republished. The Worker step is skipped unless the last commit touched `worker/`, or the run is manual. A run cancelled by a newer one whose commit did not touch `worker/` leaves the change unshipped until a later `worker/` commit or a manual run (`concurrency` and the `git diff HEAD~1 HEAD` check in [`worker.yml`](../../.github/workflows/worker.yml)). A missing `CLOUDFLARE_API_TOKEN` fails the run with the fix in its summary.
- **Read more:** [deploy](../deploy.md), "Frontend — GitHub Pages" and "Worker — Cloudflare"; [worker README](../../worker/README.md), "Deploy".

## Talk to Kids

Written from the readiness file and the contract while the code streams run; the Tests lines name the planned test files. How to run it: [talk-to-kids](../talk-to-kids.md).

### FEA-20 Guardian page

A parent signs up, creates a kid with age and sentiment info, sets the link password, copies the kid's link and reads each kid's conversations as a tree, with forgotten nodes flagged.

- **Who:** a parent.
- **How reached:** `?guardian` ([`route.ts`](../../src/lib/route.ts)), with the server running.
- **Modules:** MOD-62, MOD-63, MOD-64, MOD-48, MOD-65
- **Entities:** ENT-26, ENT-27, ENT-28, ENT-31
- **Tests:** [`guardian.test.tsx`](../../src/guardian/guardian.test.tsx).
- **Limits:** local server only (A5). An age outside 6 to 12 is refused (400 `bad-age`). No email verification (A4).
- **Read more:** [talk-to-kids](../talk-to-kids.md).

### FEA-21 Kid page

A child opens the link, enters the password once per browser session and talks to the voice agent under the instructions the server wrote. What both sides say is posted to the server.

- **Who:** a child aged 6 to 12.
- **How reached:** `?kid=<linkToken>` ([`route.ts`](../../src/lib/route.ts)).
- **Modules:** MOD-58, MOD-59, MOD-61, MOD-65, MOD-2, MOD-23, MOD-24
- **Entities:** ENT-27, ENT-29, ENT-31
- **Tests:** [`KidPage.test.tsx`](../../src/kids/KidPage.test.tsx), [`kidApi.test.ts`](../../src/kids/kidApi.test.ts), [`capture.test.ts`](../../src/kids/capture.test.ts).
- **Limits:** needs a live interview key and Worker like the live page (FEA-1), plus the local server. No password set answers 409 `no-password`.
- **Read more:** [talk-to-kids](../talk-to-kids.md).

### FEA-22 Conversation persistence by device fingerprint

The server keeps one conversation per kid and device, so the talk continues where it stopped on the same device. Two kids on one device stay apart. A changed fingerprint asks for the password again.

- **Who:** a child, indirectly; the parent sees the result.
- **How reached:** every kid request carries `x-device`; no separate screen.
- **Modules:** MOD-51, MOD-60, MOD-48, MOD-49, MOD-50
- **Entities:** ENT-29, ENT-30, ENT-31
- **Tests:** none yet; the end-to-end smoke run is the only check so far (see [talk-to-kids](../talk-to-kids.md)).
- **Limits:** the fingerprint is coarse (browser attributes and an IP prefix), so a network change looks like a new device and a like-for-like device can look the same.
- **Read more:** [ARC-24](architecture.md).

### FEA-23 Tree branching and compression

Each utterance joins a tree: a topic shift or a sentiment swing opens a branch, and coming back to an earlier subject returns to that branch. Past 12 live nodes older ones fold into a summary of at most 3 sentences, while recent and important topics stay pinned.

- **Who:** automatic; the parent sees the tree.
- **How reached:** by talking (FEA-21); drawn on the guardian page (FEA-20).
- **Modules:** MOD-54, MOD-55, MOD-56, MOD-64
- **Entities:** ENT-31, ENT-32, ENT-33, ENT-35
- **Tests:** none yet; the end-to-end smoke run is the only check so far (see [talk-to-kids](../talk-to-kids.md)).
- **Limits:** a heuristic (word lists, keywords, Jaccard overlap), not a model (A1); it will misjudge some sentences.
- **Read more:** [talk-to-kids](../talk-to-kids.md).

### FEA-24 Guardian deletion with repeatable sub-instructions

The parent marks a node or a whole branch, can unmark it, then deletes the marks. A node delete re-parents its children; a branch delete removes its descendant branches. A mark set as repeatable adds a sub-instruction, so the topic comes up less in future.

- **Who:** a parent.
- **How reached:** the guardian page (FEA-20): mark, unmark, delete.
- **Modules:** MOD-56, MOD-57, MOD-48, MOD-62, MOD-64
- **Entities:** ENT-31, ENT-32, ENT-33, ENT-34, ENT-36
- **Tests:** none yet; the end-to-end smoke run is the only check so far (see [talk-to-kids](../talk-to-kids.md)).
- **Limits:** a deletion is final. No route removes a sub-instruction.
- **Read more:** [talk-to-kids](../talk-to-kids.md).

### FEA-25 Kid forget

The child can ask to forget a node or a branch. It disappears from the kid's view, the summary, the pinned topics and the instructions. The parent still sees it, flagged, and can delete it for real.

- **Who:** a child.
- **How reached:** the forget control on the kid page (FEA-21), `POST /api/kid/forget`.
- **Modules:** MOD-56, MOD-58, MOD-59, MOD-48
- **Entities:** ENT-32, ENT-34
- **Tests:** none yet; the end-to-end smoke run is the only check so far (see [talk-to-kids](../talk-to-kids.md)).
- **Limits:** forgetting hides the content from the agent but does not erase it (A3; open question Q1). It never creates a sub-instruction.
- **Read more:** [talk-to-kids](../talk-to-kids.md).

## Open questions

- Does `CEILING_USD_PER_TOKEN` stay above the real price of every model in `LLM_MODELS`? The prices are not in the repository and no test checks them. [`llm.js`](../../worker/llm.js), [`wrangler.toml`](../../worker/wrangler.toml) (FEA-15)
- Is the ElevenLabs agent configured to send `vad_score` and `asr_initiation_metadata`, and to allow the prompt override? That setting lives on the agent. [pipeline](../pipeline.md), "Stage mapping" and "Who decides the role" (FEA-1)
- Should the admin page expose the budget, keys longer than 8 hours or the allowlist? The Worker supports all three; the page does not. [`Admin.tsx`](../../src/Admin.tsx) (FEA-10, FEA-11)
- The worker README ("Who may call it", second paragraph) and [deploy](../deploy.md) ("Origins") list the preview-reachable endpoints without `/llm/v1/…`; the code includes them in `CANDIDATE_PATHS`. [`worker/index.js`](../../worker/index.js) (FEA-14, FEA-15)
- Should a kid's forget hard-delete, so the parent sees only a tombstone? The default is A3. [talk-to-kids](../talk-to-kids.md) (FEA-25)
