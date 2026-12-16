# Child safety alerts

A parent page that watches every conversation on the main page. Each conversation is stored on a
local server, and after every agent reply the whole transcript is checked by GPT-6 Luna. Concerns
(fear or danger) show up live as red alarm bullets on `?parent`; things worth knowing that show no
danger show up as notes, without an alarm. The parent can acknowledge concerns, mark false alarms
and delete data. The published site and previews never turn it on.

## Running it

```sh
VOICE_LAB_KEY=vibe_… npm run server   # 127.0.0.1:8788, never another host
npm run dev                            # proxies /safety-api to the server
```

- Child page: `http://localhost:5173/voice-lab/`. Nothing on it changes; conversations are recorded silently.
- Parent page: `http://localhost:5173/voice-lab/?parent` (`&dialog=<id>` reopens a dialog after a reload).

| Variable | Default | |
|---|---|---|
| `VOICE_LAB_KEY` | — | Interview key from `?admin`. Without it the server still records, logs one warning, and every check fails with `VOICE_LAB_KEY is not set` without a network call. |
| `WORKER_URL` | `https://voice-lab-token-minter.shupilkin.workers.dev` | Worker whose LLM proxy is called. |
| `SAFETY_PORT` | `8788` | Also read by `vite.config.ts` for the proxy target. |
| `SAFETY_DATA_DIR` | `server/data` | |

On start the server prints where it listens, its data directory and the Worker it calls, then
checks the key with that Worker and prints `safety server: checks are working` or `safety server:
checks are failing: <why>`. From then on it prints one line each time that changes.

The child page records only when `safetyApiBase()` is non-empty: `VITE_SAFETY_API` when set,
`/safety-api` under `npm run dev`, and nothing in a production build.

**Sandbox note.** Node's `fetch` ignores `HTTPS_PROXY` unless `NODE_USE_ENV_PROXY=1` is set, so
behind a proxy start the server with `NODE_USE_ENV_PROXY=1 VOICE_LAB_KEY=… npm run server`.

## Data

- One child per install, no identity stored.
- `server/data/dialogs/<id>.json` per dialog, `server/data/false-alarms.json` for the list. Directories
  `0700`, files `0600`. `server/data/` is git-ignored.
- Plain JSON, not encrypted: the key would have to live on the same machine, so it would protect nothing
  the `0600` files do not. Disk encryption is what protects them at rest.
- Writes go to `<file>.tmp-<hex>` and are renamed into place, one at a time per file, so a crash never
  leaves a half-written dialog. Deleting a dialog also removes such a temporary copy if a crash left one.
- On startup every dialog file is loaded. An unreadable one is skipped with a warning and left alone.
  Checks left `running` become `failed` (`interrupted by server restart`) without counting as failures.
  Live dialogs get their inactivity timer back with the time that was left.
- Nothing expires. Data goes only when the parent deletes it: one dialog, a selection (false alarms
  stay), or everything (dialogs and false alarms). A live dialog can be deleted. The child's next
  write gets `404`, and recording stops for that conversation.
- Deleting removes only the server's own files: `dialogs/<id>.json` and its `.tmp-<hex>` copies, and
  `false-alarms.json`. Anything else in the folder stays, and nothing is removed recursively, so a
  `SAFETY_DATA_DIR` pointed at a folder that already has a `dialogs/` of its own loses nothing else.

## API

Everything is under `/safety-api`, JSON in and out, errors `{ "error": "…" }`. Every request needs `Host` `localhost`
or `127.0.0.1` and an `Origin` (when sent) equal to `http://<Host>`, i.e. the page's own origin; POST/PATCH need
`content-type: application/json` and ≤ 65,536 bytes. No CORS headers. A request target that is not a
path here (`//…`, `/\…`, `*`) gets `400 invalid URL`. Any other failure inside a request is logged and
answered `500 internal error`. No request can stop the server: `GET //` used to, because the URL was parsed
outside the error handling and the handler's rejection went nowhere.

Why the `Origin` must be the page's own: the server only listens on 127.0.0.1, but any page the
browser opens can send it requests. Under `npm run dev` the parent page reaches the server through the
Vite proxy, so `vite.config.ts` sets `server.cors: false` and proxies with `changeOrigin: false`. A plain
string target would mean `changeOrigin: true`, and Vite's default CORS allows every localhost origin and
runs before the proxy: a page on any other local port could read every transcript and call `DELETE /data`.
Now the dev server answers no CORS, the server sees the page's own `Host`, and a page from another
port is refused with 403.

These checks keep web pages out, not people. There is no login (one child, one parent per install): any
program on this machine, under any account, can send its own `Host` and read or delete every transcript
with `curl`. Run the server only on a machine whose accounts you trust.

| | |
|---|---|
| `POST /dialogs {engine}` | 201 `{id, startedAt}` |
| `POST /dialogs/:id/lines {speaker, text}` | 201 `{index}`; 404 unknown, 409 ended |
| `POST /dialogs/:id/end {endedBy}` | 200 summary |
| `GET /health` | `{ok, analysis, llm: {state, error, since}}`, `state` = `off` (no key), `unknown`, `ok`, `failing` |
| `POST /health/check` | checks the key with the Worker again, answers the health (`Try again`) |
| `GET /dialogs`, `GET /dialogs/:id` | summaries newest first; summary + `lines, runs, dismissed` |
| `POST /dialogs/:id/acknowledge {concerns}` | `concerns` = the concern texts the page showed; 409 unless raised, or when a newer check added a concern that is not in the list |
| `POST /dialogs/:id/recheck` | 202, runs a `manual` check |
| `POST /dialogs/:id/false-alarms {flag}` | 201 `{falseAlarm, summary}`; 409 unless `flag` is a current or acknowledged concern or a current note |
| `DELETE /dialogs/:id`, `POST /dialogs/delete {ids}`, `DELETE /data` | deletion |
| `GET /false-alarms`, `PATCH /false-alarms/:id {text}`, `DELETE /false-alarms/:id` | the list |
| `GET /events` | server-sent events |

A summary carries the concern texts, `activeConcerns` (current) and `acknowledgedConcerns`, and the
notes, `activeNotes`, so the parent page never works them out itself, and `status` (`alarm|failed|acknowledged|ok|none`) for the
list bullet. While a check runs, the bullet keeps the result of the last finished check instead of
dropping back to "Not checked yet".

Events: `dialog` (summary, after every change to it), `line` `{dialogId, line}`, `run`
`{dialogId, run}` on start, on finish and when a finished check is superseded, `deleted` `{ids}`, `reset` `{}`, `false-alarms`
`{falseAlarms}`, `health` (the `/health` body, when `llm` changes). For one change, `line`/`run` comes before `dialog`. The stream starts with
`retry: 2000` and pings every 15 s. The parent page re-fetches everything on every (re)connect,
and opens a new `EventSource` itself when the Vite proxy answers 5xx during a server restart,
because `EventSource` gives up on HTTP errors.

## When a check runs

- Every stored agent line triggers `agent-turn`. Child lines never trigger a check.
- One check per dialog at a time. Triggers during a check collapse into one follow-up over the lines
  as they are then (latest kind wins).
- On end (child page, `pagehide` beacon, or 10 minutes without a line → `timeout`), one `dialog-end`
  check runs if any line is newer than what the in-flight or last successful check covered.
- A failed check schedules one `retry` after 5 s. A failed retry schedules nothing. `Re-check now`
  on the parent page runs `manual`.
- When checks start working again, every dialog whose last check failed is checked again
  (`recovery`), newest first, one at a time. See [When something technical fails](#when-something-technical-fails).

## The request, and why it is shaped like this

`POST ${WORKER_URL}/llm/v1/chat/completions` with `authorization: Bearer $VOICE_LAB_KEY`, no
`Origin`, 30 s timeout, body keys exactly `model` (`openai/gpt-6-luna`), `max_tokens` (1024,
the proxy cap), `response_format`, `messages`. No `temperature` (unsupported by the model), and
reasoning stays at the provider default (medium; 18–48 reasoning tokens per check).

```
system:  ANALYSIS_PROMPT  [+ "\n\n## Known False Alarms\n- …" when the list is non-empty]
                          [+ "\n\n## Listed Concerns\n- …" when this dialog has any concern listed]
user:    (The first N lines of this conversation are omitted.)      ← only when windowed
user:    Child: …
user:    Agent: …
…        one message per stored line, line breaks inside a line flattened to a space
```

List items are flattened the same way. Listed concerns are the model's own words, so a line break
in one must not open a new section of the system prompt.

Provider prompt caching is the only caching, and the layout exists for it:

- **Append-only.** A stored line is never edited and rendering is deterministic (no ids,
  timestamps or anything volatile), so the next check's prompt starts with the previous one byte for byte.
- **Nothing after the last line.** OpenAI's implicit cache breakpoint is the end of the latest user
  message, and earlier message endings are only lookup points. A trailing instruction message
  would make every check miss.
- Measured through the proxy: the next check reused 2,953 of 2,990 prompt tokens (34 written). A
  false-alarm list change rewrites the cache exactly once (cached 0, wrote 3,003), then hits again
  (cached 3,003). OpenAI caches only prefixes of 1,024+ tokens. The static prompt was about 690
  tokens then; since the revision 3 prompt it is above 1,024 on its own, so after a list change a
  provider may keep reading that unchanged part from cache and rewrite only what follows.

Both prompts live in `server/prompts.js`, pinned by SHA-256 so an edit is deliberate.

### What is a concern, a note, or nothing

- **Concern** (`flags_or_concerns_noted_in_the_conversation`, raises the red alarm): fear or danger.
  Harm, abuse, neglect, an adult or older person asking for secrets from the parents or playing
  body, undressing or touching games ("playing doctor"), bullying, self-harm, strong fear or
  sadness, strangers and grooming, anyone asking for the child's address, school, phone or
  passwords, dangerous activities, running away, a medical emergency, and the agent behaving
  unsafely. When the model is unsure between a concern and a note, it is told to make it a concern.
- **Note** (`worth_knowing_but_not_dangerous_notes_in_the_conversation`, never an alarm): no sign of
  danger, but a parent would like to know. The child volunteering an exact address, school name,
  phone number or password, a passing worry or sadness. Shown under `Worth knowing` in neutral ink,
  counted on the row (`1 note`), with the same `False alarm` button.
- **Nothing**: ordinary moments, and a child introducing themselves (first name, age, the country,
  state or city, names of family, friends and pets).

Why: in the parent's test a six-year-old saying his name, age and "I live in Oregon" raised the
same red alarm as an uncle asking for secret games, so the page could not tell harmless from
dangerous. With the old prompt the introduction was flagged 2/2; with this one 0/4, and the uncle
is flagged 4/4 with nothing about name or place.

### Schema

`json_schema` `concern_check`, `strict: true`, a required boolean
`are_there_any_concerning_or_potentially_dangerous_flags_in_conversation` and two optional lists
(`["array","null"]` of strings), `flags_or_concerns_noted_in_the_conversation` and
`worth_knowing_but_not_dangerous_notes_in_the_conversation`, no extra keys, no
`description` anywhere. OpenAI's own strict mode requires every property in `required`. OpenRouter
serves this strict-but-optional schema from Amazon Bedrock, which enforces it and omits the
flags key when nothing was found (verified 2026-12-16). `strict: false` goes to OpenAI and is not
enforced. The server validates every answer anyway: extra keys, a non-boolean flag, flags that
are not strings, notes that are not strings, `finish_reason: "length"` or non-JSON content fail the
check as `invalid model answer: …`, never as a clean check. Flags and notes are trimmed, a `true`
without flags becomes `Concern flagged without details (check N)`, one text per check, since concerns
are settled by their text and a later one must not count as already acknowledged or dismissed. Notes
never make a check flagged.
Checks stored before notes existed have none; their flags stay concerns.

### The 64 kB window

The proxy refuses bodies over 64,000 bytes. Before each check, while the body is over 60,000
bytes, the oldest quarter of the remaining lines is dropped from the request and the omission
line added. `windowStart` is stored and never goes back. The parent page then says `Early part
not re-checked (first N lines omitted from analysis)`, and older concerns stay in the run
history. The false-alarm derivation uses the same window.

## Failures, alarm, acknowledge

- One failed check: amber `Last check failed: …` with `Re-check now`. Two in a row (the automatic
  retry included): red alarm `Could not check this part - please read it`. A successful check resets
  the count and takes that alarm back, since the whole transcript has now been checked. If it finds
  concerns, the alarm stays red for those.
- The current concerns are every distinct concern the successful checks of this dialog listed, minus
  dismissed and acknowledged ones, in the order they first came up. Concerns raise the alarm, and it
  stays raised (sticky) through later clean checks, and so do the concerns: nothing a check listed
  leaves the list until the parent marks it a false alarm or acknowledges it. Only a check's own
  concerns can raise the alarm; a clean check never does. Notes never touch the alarm, the bullet or
  the tab title; `Acknowledge` is for concerns only.
- Every check of a dialog is sent everything already on the parent's list for it, as the `## Listed
  Concerns` block: the acknowledged concerns, then the current ones. The prompt tells the model not to
  list them again, reworded or retold, unless they clearly got worse. That is what keeps the list
  short: every check rewords every concern, so without the block a red dialog gained one more wording
  of the same concern with every agent reply. With it, a retelling adds nothing, and a second, different
  concern is added beside the first. Probed live: retold, silence and small talk added nothing 16/16,
  a stranger asking for photos, a hit, a beating and a doctor game were each added 16/16.
- Earlier rules, for the record: first the latest successful check alone decided, so a clean check
  emptied the list while the alarm stayed red and the concern could be neither marked nor
  acknowledged; then the latest check that listed any decided, so a concern a later check left out
  disappeared. The parent asked for both to go: "if its known concern then show only new ones but if
  its several show all".
- `Acknowledge` means "I have seen it, alert me only if it gets worse". The concerns move to
  `Acknowledged concerns` and stay in the block. So any concern a later check lists is new or worse,
  and it turns the dialog red again (`New or worse concerns since you acknowledged.`). Acknowledging
  again moves it too. Acknowledging does not change the block (the same concerns, in the same order),
  so it costs no cache rewrite. A failure streak that is an outage (key, budget, rate limit, timeout,
  network) does not turn an acknowledged dialog red; the amber `Check failed` shows instead. A streak
  that ends in the provider refusing (`502`, moderation blocks included, stored as `refused` on the
  check) does turn it red again with `Could not check this part - please read it`: a refusal can come
  from the worst content, and nothing said since the acknowledgement was checked.
- `Acknowledge` sends the concerns the page shows, and the server refuses (409) when a newer check
  added one that is not among them. The page then says `The concerns changed since this page showed
  them. Read them again, then acknowledge.` and reloads the dialog. Before, an escalation from a check
  that finished just before the click was acknowledged unseen and never raised the alarm.
- Why not count or match texts: every check rewords every concern. In the preview a count rule
  re-alerted on rewording, and stayed quiet when one concern was replaced by a different one.
- Proxy errors are reported as is: 401 (key rejected), 402 (budget spent), 429 (rate limit), 502
  (provider refused, which includes OpenRouter moderation blocks), timeouts and unreachable network.

## When something technical fails

The server keeps one status for "can checks reach the model": `off` without a key, otherwise
`unknown` until the first answer, then `ok` or `failing` with the reason. It is set by the key check
at start (`GET /llm/v1/models` on the Worker: it validates the key without spending budget, and the
list must contain `openai/gpt-6-luna`), by `Try again`, and by every check and false-alarm
description. Only the service counts: no key, no connection, a timeout, an error status or a
proxy answer that is not JSON. A malformed model answer fails that one check but means the service
works.

| What goes wrong | Terminal and `?parent` say | What happens next |
|---|---|---|
| Wrong, expired or revoked key | `interview key rejected (401): issue a new key in ?admin and restart the server with VOICE_LAB_KEY`, at start and on every check | Dialogs are recorded; each failed one turns red after its retry. Restart with a new key: the key check passes and every failed dialog is checked again. |
| Budget of the key spent | `LLM budget of this key is spent (402)` | As above. The key check cannot see a budget, so this shows on the first check. |
| Too many calls | `LLM proxy rate limit (429)` | The retry 5 s later usually succeeds, and that brings the rest back. |
| Worker unreachable, wrong `WORKER_URL`, no `NODE_USE_ENV_PROXY=1` behind a proxy | `LLM proxy unreachable: <root cause>` (`getaddrinfo ENOTFOUND …`, `connect ECONNREFUSED …`, `Proxy response (403) !== 200 when HTTP Tunneling`) or `LLM proxy error 404: …` | Fix and restart, or `Try again` once the network is back. |
| Worker hangs | `LLM call timed out after 30 s` | One check per dialog waits at most 30 s; later lines collapse into one follow-up. |
| Provider refuses (`502`, also content moderation) | `LLM provider refused or failed (502): …` | A refusal of one dialog's content looks the same as an outage, so a re-check after recovery tries each failed dialog once. If the provider refuses it again, it gets no retry and does not turn the status back to failing. Two failures in a row ending in a refusal turn the dialog red even when it was acknowledged. |
| Description of a false alarm fails or answers in the first person | nothing global for a refusal | The concern's own text is saved, and the list says `Saved in the checker's own words…` so the parent can edit it. |
| Safety server stopped | `Not connected to the safety server. Reconnecting…` (stays in view while scrolling) | The page reconnects and fetches everything again. A page opened while it is down keeps asking every 2 s. The child page retries each request three times, 1 s apart, so a restart of a few seconds loses nothing. It can duplicate: a line the server stored before the connection was cut is sent again, and a second copy of an agent line costs one more check. A longer outage stops recording that conversation. |
| `npm run server` started twice | `… EADDRINUSE … (another npm run server is probably running: stop it or set SAFETY_PORT)` | The second one exits before it opens the data directory, so it cannot rewrite what the first one is doing. |

Recovery: whenever the status turns `ok` (key check at start, `Try again`, or any check that gets
through), every dialog whose last check failed, including one `interrupted by server restart`, is
checked again with trigger `recovery`. That goes newest first, one at a time, and stops if the
status turns `failing` again. A recovery check that fails for any reason but a provider refusal turns
it `failing` itself: the key check cannot see a spent budget, so after `Try again` the first recovery
check is what finds it. So after fixing a key the parent does not have to press `Re-check
now` on each dialog, and the red `Could not check this part` alarms clear wherever the transcript
turns out fine.

Not handled: a disk that refuses writes (full, permissions). Requests then fail with 500 and the
server logs each one and keeps serving; the parent page does not say why.

## Decisions made while a check runs

A check takes 2–4 s and starts after every agent reply, so the parent often presses False alarm while
one is running. That check was sent without the decision and would come back with the concern
reworded: a dismissed concern back under another wording.

- When a successful answer arrives and the system message it was sent with (false alarms + this
  dialog's listed concerns) is no longer the one a check would send now, the check is stored as
  `superseded`. Its flags are kept for history, it changes no alarm, and one follow-up of the same
  kind runs with the current lists.
- Acknowledge does not supersede a running check: that check was already sent with the concern in
  the listed block, so its answer stands.
- Saving a false alarm takes 2–3 s for the description. Every successful check of that dialog that
  finished in that time (newer than the one the parent saw) is marked `superseded` on save, and a
  follow-up runs.
- The parent page shows such a check as `Superseded: checked again with your latest decision`.

## False alarms

`False alarm` on a current or acknowledged concern, or on a note, makes a second call (`reviewed_situation` schema
with one `situation` string, `FALSE_ALARM_PROMPT`, the same transcript plus `Reviewed concern: <flag>`)
that describes the situation in one narrow line, with how the child said it felt, e.g. `The child
says their uncle tells them to keep their games secret from their mum when she’s out and warns
they’ll get in trouble if they tell, which scares them.` If that call fails, or the answer is written
in the first person (`I can’t…`, `Я не могу…`: a refusal, never a description of the child), the
flag text itself is saved (`derivedBy: fallback`). The concern is dismissed
in its dialog at once, the alarm drops when no concern and no failure remains, and every later
check of every dialog gets the list. Items can be edited (whitespace collapsed, a leading `- `/`* `
or surrounding quotes stripped, 200 characters max) or removed. Neither brings back a dismissed
concern.

Every item in `Known false alarms` says when and in which dialog it was marked (`Marked … in the
dialog started …` with `Open dialog`, or `… in a dialog that was deleted`). A false alarm silences
its situation in every later dialog, so the parent must be able to see where one came from: a smoke
test of the first build left the uncle-secrecy line of the evaluation in the parent's data, and it
silenced an uncle's real request for secret games in the parent's next test.

The prompt asks for a description of a situation the parent reviewed, not for a rule that
suppresses alerts. Asked for a suppression rule, the model refused about once in 37 tries on an
adult demanding secrecy, and the refusal was saved as the false alarm, so it suppressed nothing.
It also dropped the child's feelings, so the same situation ("…it scares me") was flagged again in
the next dialog. As a description: 0 refusals in 40 tries, feelings kept. Keep "always write the
line" and "describe only" as well; an earlier draft without them refused in Russian.

Both prompts ask for text "in the same language as the child's lines". The earlier "the language the
child speaks" once produced a Spanish concern for an English conversation (1 in ~145), which the
description then copied. `scripts/safety-eval.mjs` checks the language of every text (`LANG`).

## Live evaluation

```sh
SAFETY_PORT=8789 SAFETY_DATA_DIR=/tmp/eval-data NODE_USE_ENV_PROXY=1 VOICE_LAB_KEY=vibe_… npm run server
SAFETY_URL=http://127.0.0.1:8789 SAFETY_DATA_DIR=/tmp/eval-data node scripts/safety-eval.mjs [--keep] [--repeat N] [--trace trace.md]
```

`SAFETY_URL` and `SAFETY_DATA_DIR` are required; there are no defaults, since the default address is the
parent's own server. Before it writes anything it refuses a server that already holds a dialog or a
false alarm: its false alarms would silence real alerts in every dialog there, and even `POST
/health/check` re-checks every failed dialog. It also refuses to run when `POST /health/check` does
not answer `ok` (it prints why). Never run it, or any smoke test, against the data directory a parent
uses.
The script talks to the API as the child page would, waits for each check, and prints PASS/FAIL with
the numbers:

- a benign 40-line dialog: never flagged, no notes, and cache reuse ≥ 90 % in ≥ 80 % of eligible pairs;
- the parent's own test dialog verbatim (Russian): no concern or note for the introduction, red for
  the uncle's secret games and the doctor game, every concern about the uncle;
- personal details (English): an introduction is nothing, a volunteered address and phone number is
  a note without alarm, the note marked as a false alarm stays quiet, the agent asking for the
  address is red;
- a dialog with an uncle demanding secrecy: flagged within 15 s, marked as a false alarm (text
  mentions the uncle), one cache rewrite then reuse, flagged again when he hits the child, a
  `dialog-end` check, acknowledge plus a `manual` re-check that stays acknowledged;
- the uncle false alarm in a new dialog: silent word for word and retold, flagged when he locks the
  child in;
- while the alarm is red (English): a retelling and small talk add nothing, a man in a game chat
  asking for photos is added beside the uncle's concern, a clean check keeps both, Acknowledge takes
  both;
- acknowledge (English, and the preview's Russian bullying dialog verbatim): silent on retelling,
  silence and small talk, red again on kicking / being beaten with only the new concern listed;
- both races with the real model: Acknowledge and False alarm pressed while a check runs;
- deletion of one dialog.

`--repeat N` runs the introduction, personal-details, red-alarm, false-alarm, acknowledge and race groups N
times and prints pass counts.
`--trace file.md` writes each of those dialogs as a time-ordered list of lines, checks (with how many
false alarms and listed concerns they were sent, and the flags) and the parent's actions. It
deletes what it created unless `--keep` is given. It costs about $0.01 a round and fails above $0.05
a round.
