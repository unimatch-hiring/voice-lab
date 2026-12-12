# Talk to Kids

Diátaxis form: how-to and explanation. What the feature is, how to run it on your machine, how each part works, and what is still assumed or open. Written from the contract ([`server/contract.ts`](../server/contract.ts)) and the readiness file while the code was being written, so check the source where a detail matters. Ids: [dimensions](dimensions/README.md).

## What it is

A voice conversation page for kids aged 6 to 12, with a parent page beside it. A local Node server keeps the kids, their conversations and the instructions the voice agent runs under. The parent decides what stays. Nothing is deployed and the Worker is unchanged ([ARC-23](dimensions/architecture.md)).

## Quick start

1. Run `npm run server` and `npm run dev`.
2. Open the main page and use the quick links, or open `?guardian` and log in as `test` / `test`.
3. The test kid is `?kid=test` with password `test`.
4. `KIDS_SEED=0` turns the seeding off. The test accounts exist for local testing only.

## Run it locally

1. `npm run server` starts the server on port 8790.
2. `npm run dev` starts the page.
3. Open `?guardian`, sign up, create a kid and set the link password.
4. Open the kid link, `?kid=<token>`, enter the password and talk.

The kid page needs the same interview key as the live page ([FEA-1](dimensions/features.md)).

| Variable | Used by | Default |
|---|---|---|
| `KIDS_PORT` | server | `8790` |
| `KIDS_DATA` | server, the store file | `server/data/store.json` |
| `VITE_KIDS_SERVER_URL` | both pages | `http://localhost:8790` |

The server allows CORS from `http://localhost:5173`, `http://localhost:4173` and `https://unimatch-hiring.github.io`.

## How it works

**Fingerprint.** The browser sends its attributes in `x-device`. The server hashes them with the IP prefix (/24 IPv4, /64 IPv6) into a device id. A conversation belongs to one kid and one device. A different device id on a session answers 401 `device-changed` and the page asks for the password again ([FEA-22](dimensions/features.md), [ENT-30](dimensions/entities.md)).

**Branching and debranching.** Each utterance is analysed for sentiment and topics. A topic shift or a sentiment swing opens a branch. Talk that returns to an earlier branch's topics goes back to it ([FEA-23](dimensions/features.md), [ENT-33](dimensions/entities.md)).

**Compression.** Past 12 live nodes, older nodes fold into a summary of at most 3 sentences; the newest 6 stay verbatim. Pinned topics (recent, strong sentiment, repeated, from the profile) survive every compression ([ENT-35](dimensions/entities.md)).

**Guardian deletion.** The parent marks a node or a branch, can unmark, then deletes. A node delete re-parents its children; a branch delete removes its descendant branches ([FEA-24](dimensions/features.md)).

**Repeatable sub-instructions.** A mark set as repeatable adds a sub-instruction naming its topics when it is deleted. The instructions for the next session include it, so the topic comes up less ([ENT-36](dimensions/entities.md)).

**Kid forget.** The child's forget hides a node or branch from the kid view, the summary, the pinned topics and the instructions. The parent still sees it flagged. A forget never creates a sub-instruction ([FEA-25](dimensions/features.md)). The kid page lists one row per topic of the live conversation (a branch key with its title), and tapping one forgets every live node of the branches with that key. The child can also say it, for example "let's forget about the storm": that utterance and the agent's reply are forgotten with the topic, and "forget that" forgets the previous utterance.

## Topic analysis

The server never calls an AI. The analyst is **the kid's own ElevenLabs agent**, opened in the browser a second time with the analyst prompt as the system-prompt override ([`src/lib/analyst/elevenAnalyst.ts`](../src/lib/analyst/elevenAnalyst.ts)). The ElevenLabs SDK has no topic or sentiment API, so the agent is asked in plain text and answers in JSON.

- **How it connects.** First ElevenLabs [Chat Mode](https://elevenlabs.io/docs/agents-platform/guides/chat-mode): `startSession({ agentId, overrides: { conversation: { textOnly: true } } })` over a WebSocket, with no microphone and no audio. The agent id comes from the Worker's `/agent/token`. On the parent page only, if Chat Mode is refused, a normal session on the Worker's WebRTC token is used instead, with the microphone muted and the volume at 0. The kid page never does this: a second voice session next to the kid's call closed both calls.
- **Live.** For each kid message the kid page calls `POST /api/kid/analyst-input`, asks the agent, then posts the message with `analystReply` (or `analystError`). This runs while the kid hears the answer, so the voice turn does not wait.
- **What the agent returns.** One label per kid message: a stable topic **key**, a title, topics, sentiment, `moodShift`, a sentence on why the talk moved, and a forget request. [`server/processing/analyst.ts`](../server/processing/analyst.ts) builds the prompt and the input and checks the reply. One bad label does not cost the rest of a batch: a label without a key keeps the message on the current topic.
- **Branches.** The current topic's key continues it; a `moodShift` opens a mood-change branch with the same key. A key used before returns to that topic. A new key opens a new topic named by the label's title. Agent replies never branch.
- **Re-analyse.** The parent page asks the agent once per batch of up to 6 kid messages on one session, closes the session, then sends the replies to `POST /api/kids/:kidId/reanalyze`, which rebuilds all topics. `npm run reanalyze` uses the rules only.
- **Sessions close.** The analyst session ends 15 s after its last question and when re-analysing is done.

**Fallback.** The keyword rules decide a kid message when the browser has no interview key, ElevenLabs refuses the session, the agent does not answer in time, or the reply is not JSON. The parent page shows the reason. The rules handle English and Russian.

**Dashboard settings.** Chat Mode needs, in the agent's **Security** settings, the **Text only** override (the **System prompt** override is already on for the voice agent). It also needs the agent to accept connections by agent id; an agent that requires authentication would need a signed URL from the Worker, which it does not mint today.

**How to see it working.** The browser console shows each step as `[analyst] …`. The server prints one line per kid message, for example `analysis ai [weather] → new-branch 'Погода' (topic-shift)` or `analysis rules (<reason>) → continue`. The parent page says "Topics by the kid's voice agent" when the agent labelled the messages, and shows the reason when it did not.

## Starting assumptions

Owner: Artem.

- A1 Analysis is an LLM call through the Worker, with a deterministic heuristic as the fallback (sentiment word list, keyword topics, topic overlap). See [AI analysis](#ai-analysis).
- A2 Storage is one JSON file written atomically, plus an in-memory store for tests.
- A3 A kid's forget hides content from the agent but keeps it for the guardian, who can then delete it for real.
- A4 Parent auth is email and password (scrypt) with a bearer token. There is no email verification.
- A5 The server runs locally only (`npm run server`, Node 24 type stripping). It is not deployed and the Worker is not changed.

## Open questions

- Q1 Should a kid's forget hard-delete, so the parent sees only a tombstone? The default is A3.
- Q2 The operator's "note 2: About kid" never arrived.

## Where things are

Server: [`server/`](../server/contract.ts) and its processing, in modules [MOD-47](dimensions/modules.md) to [MOD-57](dimensions/modules.md). Pages: [MOD-58](dimensions/modules.md) to [MOD-64](dimensions/modules.md). Changes to existing modules: [MOD-65](dimensions/modules.md).
