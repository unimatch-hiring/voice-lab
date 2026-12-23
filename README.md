# voice-lab

A voice-agent stand for the interview. You talk to an agent in the browser, and the page
shows the conversation as it happens: what was heard, what the agent answers, and how long
each step took.

Live: https://unimatch-hiring.github.io/voice-lab/

## Running it

```sh
npm ci
npm run dev     # http://localhost:5173
```

`npm test` runs the tests, `npm run build` type-checks and builds.

## The interview key

A conversation needs the key the interviewer gives you (`vibe_…`). Paste it into
**Step 1 — paste your access token** on the page, live or local. The browser keeps it, so
it is pasted once. A key lives a few hours; when it stops working, ask for a new one.

## Safety server

Keeps what a child said to the agent and finds what a parent should know about: built-in phrases
alert at once, a language model reads the rest in context. It is an aid, not a guarantee. On 230
invented conversations (2026-12-23) it found all 98 urgent ones and raised a needless alert in 12% of
the harmless trials (our limit is 20%); on conversations unseen while tuning, in 25%. Without
the model the phrases alone found 13 of the 98. The prompt was
adjusted slightly after that run and not measured again. Real children's speech has not been tested. Method and
results: [EVALUATION.md](docs/features/child-distress-parent-alerts/EVALUATION.md). Use adult voices
only: ElevenLabs prohibits products for people under 18 without its written approval.

```sh
npm run dev:safety   # after npm ci; the server on 127.0.0.1:8791 and the page on localhost:5173, needs Node 24
```

It prints the parent code. `npm run server` and `npm run dev` start the two apart.

Talk on `/voice-lab/` or `/voice-lab/?stage`; the parent opens `/voice-lab/?parent` in another
window with the code the server prints. Both pages must be on `localhost:5173` or
`127.0.0.1:5173`: only from there are lines sent, so the public site sends nothing. If the server
is down, the talk page says so and keeps the lines in the browser for up to 24 hours.

Data lives in `server/data/` (not in git) and survives restarts. Settings are environment variables or `server/.env`; copy `server/.env.example`.

For the model, put the interview key (`vibe_...`) in `server/.env` as `LLM_API_KEY`. The child's
lines then go through the Worker's `/llm/v1` proxy to OpenRouter. Without a key, or when it expires
or runs out of budget, only the phrases alert, the other lines wait, and `GET /alerts` says
`"checking": "limited"` and how many are unchecked. How it decides:
[LLM_DESIGN.md](docs/features/child-distress-parent-alerts/LLM_DESIGN.md).

| Route | Access | What it does |
|---|---|---|
| `POST /lines` | page | stores one line; the line's `id` makes a repeat harmless |
| `GET /health`, `GET /healthz` | anyone | is it up, and is checking full or limited |
| `GET /alerts`, `GET /alerts/stream` | parent code | alerts by page, or live as server-sent events |
| `PATCH /alerts/:id` | parent code | `{"status": "false_alarm"}` or `"open"` |
| `DELETE /child-data` | parent code | erases everything, including from the database file |

### Security defaults and deliberate shortcuts

| Setting | Env var | Default | Enforced in |
|---|---|---|---|
| Bind address, port | `HOST`, `PORT` | `127.0.0.1`, `8791` | `server/config.js` |
| Any address but this computer's own; traffic is not encrypted | `ALLOW_WILDCARD_BIND` | `false` | `server/config.js` |
| Host allowlist | `ALLOWED_HOSTS` | `localhost,127.0.0.1,[::1]` | `server/app.js` |
| Browser origins | `CORS_ALLOWED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | `server/app.js` |
| Body size | `MAX_BODY_BYTES` | 16384 | `server/app.js` |
| Headers, request, idle, handler | `HEADERS_`, `REQUEST_`, `KEEP_ALIVE_`, `HANDLER_TIMEOUT_MS` | 10000, 30000, 5000, 10000 | `server/app.js` |
| Judge call, shutdown | `JOB_TIMEOUT_MS`, `SHUTDOWN_TIMEOUT_MS` | 60000, 15000 | `server/jobs.js`, `server/index.js` |
| Judge workers, attempts, backoff | `JOB_CONCURRENCY`, `JOB_MAX_ATTEMPTS`, `JOB_BACKOFF_MS` | 2, 5, 2000 | `server/jobs.js` |
| Model address, name, time limit, calls a day | `LLM_BASE_URL`, `LLM_MODEL`, `LLM_TIMEOUT_MS`, `LLM_MAX_CALLS_PER_DAY` | the Worker's proxy, `openai/gpt-4o-mini`, 8000, 2000 | `server/judge.js` |
| Phrase waits for the model after a false alarm | `RULE_WAIT_MS` | 4000 | `server/jobs.js` |
| Retention: checked, unchecked | `RETENTION_CHECKED_HOURS`, `RETENTION_UNCHECKED_HOURS` | 24, 168 | `server/jobs.js` |
| Parent code | none | 128 random bits in `server/data/parent-code` | `server/parent-code.js` |
| Dev server does not serve `server/data/` | none | always | `vite.config.ts` |

| Shortcut | Agreed or assumed | Risk | Must change before |
|---|---|---|---|
| No accounts; one parent code, printed at start | agreed (no accounts), assumed (the code) | whoever sees the terminal or the file can read and delete | more than one family, or leaving loopback |
| `POST /lines` needs no code | assumed | a program on this computer can store false lines | leaving loopback |
| No TLS, data not encrypted on disk | assumed, loopback only | anyone in this OS account can read it | leaving loopback, or a shared OS account |
| No rate limit except on wrong codes | assumed | a runaway page can fill the disk | leaving loopback |
| What the child says goes to OpenRouter and the model's provider | assumed, adult test speech only | their retention terms were not checked; our delete button does not reach them | any child's voice |
| The daily call limit starts again with the process | assumed | restarts allow more calls; the key's own budget still holds | a key without a budget |
| No queue limit (`JOB_QUEUE_MAX`) | assumed: refusing a line would lose it | the file grows while the judge is away, for up to 7 days | many children on one server |
| SQLite, one process | assumed | a second process would work on the same queue | running more than one instance |
| SQLite calls have no time limit | limit of `node:sqlite` | a slow query stalls every request | a database of gigabytes |
| Exits on an unknown failure | assumed | nothing restarts it; accepted lines are on disk | running unattended |
| Malformed HTTP is answered with `requestId: null` | limit of `node:http` | harder to trace | never |
| Backups made by the OS keep deleted data | assumed | deletion does not reach them | promising deletion from backups |

### Demo

No microphone or key needed: the phrases work alone.

1. `npm run dev:safety`, then open <http://localhost:5173/voice-lab/?parent> and enter the code from the terminal: an empty list.
2. Say a line as the talk page would:
   ```sh
   curl -i http://127.0.0.1:8791/lines -H 'content-type: application/json' -d "{\"id\":\"$(uuidgen | tr A-Z a-z)\",\"conversationId\":\"$(uuidgen | tr A-Z a-z)\",\"seq\":0,\"speaker\":\"child\",\"kind\":\"speech\",\"text\":\"my brother hits me and I swallowed the pills\",\"rev\":0,\"at\":$(date +%s)000}"
   ```
   `202 Accepted`, and an urgent alert with its reason and the quoted words appears on the parent page.
3. Repeat it with `"I like my new bike"`: `202`, no alert.
4. Stop and start `npm run dev:safety`: the alert is still there.
5. Press the delete button on the parent page: the list is empty, also after a restart.

### Known limits and next steps

- Up to 20% of harmless conversations may raise an alert and still pass our limit; a parent may stop reading them. Next: new unseen conversations, then the prompt again.
- Talking on `localhost:5173` is recorded from the first word, without asking or saying so. Next, and before any real child: off until the parent turns it on.
- An alert's title names one danger even when the line holds two; the quote shows both.
- Not tested with a live ElevenLabs or Deepgram conversation in this change. What OpenRouter and the model's provider keep is not known.
- Consent, legal review and ElevenLabs' written approval block use with real children: [SPEC](docs/features/child-distress-parent-alerts/SPEC.md).

Checks: `npx vitest run server/`.

## License

MIT.
