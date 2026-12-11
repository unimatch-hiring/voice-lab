# voice-lab

An interactive explainer of a voice-agent pipeline. Talk to it and watch the conversation
move through capture → VAD → STT → LLM → TTS → playback: real milliseconds per stage, how
they overlap, and a character articulating the reply from the loudness of the voice you are
hearing.

Live: https://unimatch-hiring.github.io/voice-lab/

## Running it

```sh
npm ci
npm run dev     # http://localhost:5173
```

The conversation runs on [ElevenLabs
Agents](https://elevenlabs.io/docs/agents-platform/overview), so it needs a deployed Worker
(`worker/`) to mint session tokens and a client token to reach it.

`VITE_WORKER_URL` is a repository variable and ends up in the bundle: the Worker's address
is not a secret, access is gated by its origin list and by the token. The token itself is
deliberately absent from the published build — it spends a paid quota, so baking it in would
hand that quota to every visitor.

To switch the deployed site into live mode, paste the token into the field on the page. It
is kept in IndexedDB, encrypted under a non-extractable key, so it survives a reload without
a rebuild. For local runs a build-time variable also works:

```sh
VITE_VIBE_TOKEN=<token> npm run dev
```

## Child memory (local only)

The agent can remember facts about the child between conversations. A parent can check
them, change their priority or remove them at `?parent`, and the child can ask the agent to
forget them. It needs the memory server in `server/`, running separately:

```sh
cd server && npm start                              # http://localhost:8790
VITE_MEMORY_URL=http://localhost:8790 npm run dev   # from the repo root
```

Then talk at `http://localhost:5173/voice-lab/?child=mia` and check what was saved at
`http://localhost:5173/voice-lab/?parent&child=mia`. Without `VITE_MEMORY_URL` nothing is
remembered, and the published site never sets it. How it works and what it does not do yet:
[server/README.md](server/README.md).

## Looking at a branch

Push it. Every branch but `main` is published under its own path, so a change can be
looked at — and talked to — without merging:

```
git push -u origin my-branch
→ https://unimatch-screening.github.io/voice-lab-previews/branch/my-branch/
```

The link arrives on its own: as a comment on the pull request, as a deployment on the
branch, and in the run's summary. Four previews live at once, and deleting the branch
removes its own.

A pull request from a fork gets one too, at `…/voice-lab-previews/pr-<N>/`, linked from a comment
on the pull request and removed when it closes. The fork's code is built without any
write access, and a separate job on `main` publishes the result as untrusted files. How
and why that is safe: [docs/deploy.md](docs/deploy.md#fork-previews). Previews are served
from another account's Pages, so unreviewed code never shares an origin with the admin
page: [docs/deploy.md](docs/deploy.md#where-previews-live).

## How it fits together

- `src/lib/pipeline/` — the conversation and the stage stream it emits
- `src/lib/` — transport, config, token storage, the mouth's signal path
- `src/lib/persona.ts` — the agent's role, sent as an override when the session opens
- `src/lib/memory.ts` — child memory: loads facts into the prompt, extracts and removes them after a session
- `src/Parent.tsx` — the `?parent` page: what is saved about a child, and a Remove button
- `src/scene/` — the scene; reads the event stream only and knows nothing about the pipeline
- `worker/` — Cloudflare Worker minting short-lived tokens (no audio flows through it)
- `server/` — the child-memory store: a separate Node process with SQLite, run locally
- `tools/` — sprite builder for the character

More detail, by area: [docs/](docs/). Working on the code: [CLAUDE.md](./CLAUDE.md).

## License

MIT.
