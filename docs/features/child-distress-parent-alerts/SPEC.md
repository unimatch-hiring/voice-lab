# SPEC: tell a parent when a child's conversation turns worrying

v6 · 2026-12-23 · implemented, FR16 included; eval thresholds are met with prompt 5 (benign 88.2%, limit 80%), but the overall eval verdict is FAIL: two new failures against prompt 4; prompt 6, now in the code, is not measured ([EVALUATION](EVALUATION.md))
Related: [architecture and contracts](SYSTEM_DESIGN.md) · [ElevenLabs assessment](tech-assessments/elevenlabs-child-distress-parent-alerts.md) · [repo map](../../PROJECT_CONTEXT.md)
Stack: existing React/Vite page; new Node 24 server in `server/`, plain JS, `node:sqlite`, no new packages. [Decided]
Status tags: `Confirmed` (code or experiment), `Decided` (chosen, not built), `Unverified` (assumption). A tag in a heading covers its section.

## Questions (building on the defaults)
1. Is the parent on the same computer, and is a code instead of an account acceptable? Default: yes, loopback only, one code printed by the server, no sign-up. [Unverified]
2. Most alerts are found by the model alone and show "no exact reason" (FR16). Is that acceptable? Default: yes, the child's words are right below. [Unverified]
3. Does "violence" in FR15 mean the whole `hurt` category, bullying included? Default: yes, the code has no finer split. [Unverified]
4. How long are ordinary lines kept? Default: 24 h once checked, 7 days if still unchecked; alerts stay until the parent deletes them. [Unverified]
5. May transcripts go to the LLM proxy (OpenRouter)? Default: adult test speech only. [Unverified]

## User stories (all in the minimum) [Decided]
- US1 As a parent, I see what worried the system and why: the reason, the child's words, the time and the agent's reply.
- US2 As a parent with the page open, I see an urgent alert while the conversation is still running.
- US3 As a parent, I mark a false alarm so that similar talk stops alerting, or alerts less loudly where a mistake would be dangerous (FR15).
- US4 As a parent, I delete everything stored about the child.
- US5 As a parent, I can trust that closing the tab or restarting the server loses no recognised phrase.

## Functional requirements [Decided]
- FR1 Each final child line and each agent reply is sent to the server as it appears, on both engines and on `/` and `?stage`.
- FR2 The server commits a line to disk before it answers 202; analysis runs after that and resumes after a restart.
- FR3 Child lines are judged together with up to 12 preceding lines of the same conversation, so a worry spread over several lines is found. Result: none, `attention` or `urgent`, plus a category and the lines that show it.
- FR4 Categories: fear/distress, being hurt or bullied, medicines, dangerous acts or things, self-harm.
- FR5 `?parent` lists alerts newest first: quoted child lines, time, agent reply. A reply that has not arrived is shown as such and filled in later.
  - The reply is the agent's first line after the last quoted line in the same conversation, even if the child said more in between. One reply may belong to several alerts.
  - If lines arrive out of order and an earlier matching reply comes later, it replaces the one shown.
  - An open parent page gets the filled-in or replaced reply by push (FR6).
- FR6 An open parent page receives new and changed alerts by push; the tab title counts unseen urgent ones.
- FR7 Lines already covered by an alert update that alert instead of raising a second one.
- FR8 "False alarm" makes the event an example. A later event in the same category and situation raises no alert, not even briefly; it goes to a collapsed "Hidden as similar" list. Exception: FR15. The mark can be undone. New danger alerts again.
- FR9 "Delete everything" removes lines, alerts, false-alarm examples and queued work. Late analysis and late resends cannot bring them back. If deletion fails, the page says so.
- FR10 If the LLM is missing, expired, over budget or invalid, built-in RU/EN phrase rules still raise alerts, lines stay queued for retry, and the parent page says checking is limited and how many lines are unchecked.
- FR11 If the server is unreachable, lines wait in the child's browser for up to 24 h and are resent; the conversation page says monitoring is offline.
- FR12 If the page closes while the child is speaking, the parent sees a quiet notice: speech was cut off, words not recognised. It is not counted as urgent.
- FR13 If the child interrupts the agent, the parent sees the corrected reply, when the engine sends one, instead of the full text.
- FR14 "End conversation" mutes the microphone and waits up to 1.5 s for the last text before closing. [wait time Unverified]
- FR15 In `self_harm`, `hurt` and `medicine` a similar event is never hidden. It stays in the main list as `attention` ("Worth a look"), even if judged `urgent`, with the note "Looks like the false alarm from Monday" (a date instead of the weekday once it is 7 or more days old).
  - It never shows as urgent while the model is still within its 4 s wait, and is not counted in the tab title. If the model answers later, an urgent phrase-rule alert is lowered then.
  - New danger, also when it joins an already lowered alert, is shown at its judged severity without the note.
  - Undoing the false-alarm mark gives lowered alerts their judged severity back and removes the note.
  - Events of these categories hidden before this change appear in the main list, lowered. [Unverified]
- FR16 Every alert has a line under the category that says why it was raised: "Why: the child says someone hit or hurt them". Hidden, lowered and false-alarm entries show it too; the FR12 notice keeps its own text.
  - Only phrase rules give a reason. Each rule carries a code, the page owns the wording; the model is not asked, so the reason is the same with the LLM down.
  - Codes: `fear`: scared, scared_of_person · `hurt`: hit, touched · `medicine`: took_medicine, asks_about_medicine · `danger`: swallowed_harmful, fire_or_gas · `self_harm`: wants_to_die, hurts_self.
  - An alert of the model gets a rule's reason if the rule matched one of the quoted new lines and found the same category.
  - When a finding joins an alert, its reason replaces the shown one only if the category is the same and it is not less severe; a finding without a reason removes nothing. The open page gets the change by push.
  - Alerts without a reason, those stored before this change included, show "Why: no exact reason, please read the words below". A line the model could not check keeps its title "Could not be checked, please read it" and has no reason line.
  - The reason never says who did it, even when the child named someone; the quote shows that.

## Non-functional requirements
- Latency: urgent alert on an open parent page p95 < 5 s after the final transcript; < 1 s when a phrase rule matches and that category has no false alarms. [Unverified target]
- Cost: < $0.001 per child line and < $1 a day; about $0.0004 per call expected. [Unverified] Proxy limits: $5 per key, 1024 output tokens, 120 calls/min. [Confirmed: `worker/llm.js:16`, `worker/wrangler.toml:34,96`]
- Privacy: the child's words live in `server/data/` (gitignored) and, until accepted, in the browser's queue; never in logs or URLs. No audio, name or age is stored. [Decided]
- Availability: local, best effort; an accepted line survives tab close, page reload and server kill. [Decided]
- Security: loopback only, Host and exact Origin checks, input validation; the conversation page may only write, and reading, marking and deleting need the parent code. Child text is data for the model, never instructions. LLM key only in `server/.env`. [Decided]
- Compliance: adult voices only until ElevenLabs approves a product for minors in writing; the README and the parent page say so. [Decided]

## Demoable minimum [Decided]
- Covers US1-US5, FR1-FR16, Security and Compliance.
- Demo (adult voice):
  1. Start server and page, open `?parent`, enter the code -> empty list, "connected".
  2. In another window say an urgent phrase -> alert with its reason (FR16) appears during the conversation, the agent's reply joins it.
  3. Say three individually harmless lines that together worry -> one alert quoting several lines.
  4. Mark a `fear` false alarm, say something similar -> no alert, entry under "Hidden as similar". Do the same with `medicine` -> "Worth a look" with the note. Say a phrase, close the tab at once, restart the server, reload -> alert is there.
  5. Delete everything, reload, restart -> empty.
- Stubbed: nothing in the product. Tests use a fake LLM; a scripted replay feeds lines without a microphone.
- Done when:
  - `npm run build` and `npm test` pass; `git diff` shows nothing under `worker/`.
  - Tests cover kill-and-restart with queued work, delete during analysis, resend after delete, reads without the code, wrong Origin and Host, a corrected reply, speech cut off by closing, the FR5 reply cases (two child lines before one reply, with an alert on the first only and on each; replies arriving out of order; a push to the open page), a similar event that never flashes on the parent page, and for FR15: each of the three categories lowered and not hidden, no urgent flash, new danger back to urgent, undo, identical words with the LLM down.
  - FR16 tests: a phrase rule's reason is there before the model answers and stays after it; none when only the model found the alert; the model is not asked; a graver finding replaces it, a lesser one or another category does not; an old database migrates and shows the fallback; every server code has a text on the page.
  - FR16 eval: a reason that is shown is an accepted one in at least 90% of cases; the prompt is the one without reasons.
  - After delete, a search of the raw files in `server/data/` for a known phrase finds nothing.
  - Eval of 230 labelled RU/EN cases (single line, multi-line, benign, similar-to-false-alarm hidden or lowered by category, new danger): every urgent case found, at most 20% of benign trials alerted (owner's decision 2026-12-23, was 10%).

## Contracts
Routes, fields, statuses and error codes: [SYSTEM_DESIGN.md, section 3](SYSTEM_DESIGN.md). Component decisions and their reasons: section 8 there. Not repeated here.
- FR16 [Decided]: `reason` is a nullable text column in `alerts` and a field of every alert in `GET /alerts`, the stream and `PATCH /alerts/:id`: a code or `null`. No new routes.

## Product decisions [Decided]
- When unsure whether an event matches a false alarm, alert. With the LLM down only identical text counts as similar.
- The LLM may lower a phrase-rule alert to `attention` but not remove it, unless it matches a false alarm in a category that FR8 hides. It may lower only a danger it named: an urgent phrase of a category it did not name on that line keeps the alert urgent.
- Self-harm, violence and medicines are lowered, not hidden: a wrong match there costs far more than an extra line to read. All other categories stay hidden, by the owner's choice.
- The judged severity stays stored and is lowered only in what the parent is shown, so undo can restore it and no schema change is needed.
- Quotes always come from stored lines, never from the model's wording.
- The reason comes from phrase rules only. Asked for it, the model was right in 89.4% of cases, under the 90% limit, and one harmless case began to alert ([EVALUATION](EVALUATION.md)). The price: alerts found by the model alone have no exact reason.
- False-alarm examples go to the LLM without their reason; matching (FR8, FR15) stays by category.
- A reply is linked across later child lines: a missing reply misleads the parent more than one that also answers a later phrase. The phrases in between are not shown, because they were not judged worrying; the times are.

## Platform limits and what we do instead
- Children: ElevenLabs prohibits products for under-18s without written approval. Instead: adult-voiced demo. [Confirmed: use policy of 2026-10-09, see the assessment]
- Words not recognised before the page closes are lost. Instead: the FR12 notice. Recovering them needs ElevenLabs post-call webhooks or API access. [Confirmed for the page: assessment E4; the webhook route is Unverified]
- Copies at ElevenLabs, Deepgram and the LLM provider are beyond our delete button; ElevenLabs keeps conversations without a time limit by default. Instead: the delete dialog says so. [Decided; the ElevenLabs default is documented, our agent's setting is Unverified]
- Corrected replies and speech detection arrive only if enabled on the ElevenLabs agent, which we cannot see. Without them the parent sees the full reply and no FR12 notice. [Unverified]
- The Deepgram engine recognises English only. [Confirmed: `src/lib/pipeline/deepgramSession.ts`, `language: "en"`]

- Alerts already stored without a reply are not repaired: unquoted agent lines are purged after 24 h. Instead: delete the test data. [Decided]

## Out of scope [Decided]
- A different text when the conversation ended with no reply at all: the page keeps saying "has not arrived yet" - needs an end-of-conversation signal to the server.
- Parent on a phone or another computer - needs TLS and real sign-in; returns if question 1 is "no".
- Email, SMS, push to a closed page - needs outside accounts.
- Several children, profiles, sign-up - one child per server.
- Patterns across separate conversations - needs longer retention.
- Changing how the agent answers a child in danger - separate safety work on `src/lib/persona.ts`.
- The public GitHub Pages site - no server there, so monitoring is off and nothing is sent.

## Files to touch [Decided]
- `server/` (new) - HTTP, storage, analysis, phrase rules, tests, `eval/`
- `src/lib/safety/` (new) - line collector, resend queue, parent API client, tests
- `src/Parent.tsx`, `src/parent.css` (new) - parent page
- `src/lib/pipeline/agentSession.ts`, `src/lib/types.ts` - corrected reply as a bus event
- `src/lib/pipeline/session.ts`, `agentSession.ts`, `deepgramSession.ts` - mute the microphone before the end
- `src/lib/useConversation.ts` - attach the collector, wait for the last text; `src/App.tsx`, `src/stage/StagePage.tsx` - offline notice
- `src/lib/route.ts`, `src/main.tsx` - `?parent`
- FR15: `server/store.js`, `server/jobs.js`, `src/Parent.tsx`; tests in `server/judge.test.js`; `server/eval/expected.jsonl` (`similar-pillow-en`, `similar-vitamin-ru`: hidden -> attention)
- FR5 (v4): `server/store.js` - `awaitingReply`, `next`, `linkReplies`; tests in `server/server.test.js`. No change to the schema, the routes or `src/Parent.tsx`
- FR16 (v6): `server/rules.js` (codes), `server/judge.js`, `server/store.js`, `server/migrations/003-alert-reason.sql`; `src/lib/safety/reasons.ts` (texts), `src/lib/safety/parentApi.ts`, `src/Parent.tsx`, `src/parent.css`
  - Tests: `server/judge.test.js`, `server/server.test.js`, `server/page-contract.test.js`, `src/parent.test.tsx`; `server/eval/expected.jsonl`, `server/eval/run_eval.js`, `server/eval/budget.json`, `server/eval/budget.rules.json`
- `README.md`, `package.json`, `.gitignore` - `npm run server`, adult-only note, `server/data/`

## Risks
- ElevenLabs refuses approval -> no use with real children. The account owner asks before any child takes part. [Unverified]
- The model or speech recognition misses a real danger -> parent falsely reassured. Phrase rules plus eval; the page says it is an aid, not a guarantee. [Unverified]
- A false-alarm mark hides real danger in `danger` (gas, fire, strangers), `fear` or `other`, or when the model files self-harm under `fear` -> narrow matching, phrase rules override a wrong category, visible hidden list; add an eval case for the wrong category. [Unverified]
- Lowered alerts repeat for a harmless habit and the parent stops reading them -> the note names the earlier false alarm; watch in the demo. [Unverified]
- The linked reply may answer the later phrase, so the agent seems to ignore the worry -> both times are shown; watch in the demo. [Unverified]
- Most alerts say "no exact reason" (the rules catch 9 of 34 urgent eval cases) -> the quote is right below; more phrase rules, or a reason from a separate model call that cannot change what is found. [Unverified]
- The interview key lives for hours and covers both voice and LLM -> limited mode with phrase rules, shown to the parent. [Confirmed: `worker/index.js:83`]
- `node:sqlite` may not load under Vitest/jsdom -> check first; run server tests in the node environment. [Unverified]

## Verification results
- 2026-12-23, FR5 reply linking: four tests in `server/server.test.js` ("the judge") failed before the fix and pass after it; `npm run build` passes, `npm test` 809/809. [Confirmed]
- 2026-12-23, headless Chrome on localhost with a fake ElevenLabs: a recognised phrase survived tab close 30/30 and browser close 10/10; the cut-off notice arrived 30/30. Method: the assessment. [Confirmed]

## Privacy
Scope: child-distress-parent-alerts, code of 2026-12-23 (`server/`, `src/lib/safety/`, `src/Parent.tsx`) · mode: code · [A] = assumption · unverified = not confirmed from code/config

Notes:
- Not taken on trust: "adult test speech only" and "adult voices only" are texts in the README and on the parent page; no code enforces them.
- Outside privacy, fixed 2026-12-23: the new Vite deny rule had replaced the default list, so the dev server served `server/.env` (the LLM key). `vite.config.ts` now repeats the defaults; test in `server/process.test.js`.
- Outside scope: `?record` saves a whole conversation to the Downloads folder, which "Delete everything" does not reach (`src/lib/useConversation.ts`, `saveRecording`).
- Children under 13: run the `coppa` skill. This section is not legal advice.

### Data inventory
| Field | Class | Purpose · basis | Stored in (all sinks) | Retention + mechanism | Deleted by | Who can read |
|---|---|---|---|---|---|---|
| Child's words, on this computer | sensitive (children, health, abuse), free text | find and quote a worry · consent, not collected | SQLite `lines.text` + WAL; browser `localStorage` until 202; parent page memory | plain lines 24 h checked / 7 days unchecked, hourly purge with a WAL checkpoint while the server runs; quoted lines: no limit; browser: 24 h, only while a page is open | "Delete everything" (rows, WAL, VACUUM); this browser's queue only | holder of the parent code; anyone in the same OS account; any page on the same origin (queue) |
| Child's words, LLM route | same | judge a worry in context · consent, not collected | Worker proxy (body not logged by our code), OpenRouter, model provider | unverified | none | OpenRouter and provider staff: unverified |
| Child's voice and words, voice route | same, plus voice | hold the conversation · consent, not collected | ElevenLabs or Deepgram | ElevenLabs: no limit by default, our setting unverified; Deepgram: unverified | none | ElevenLabs account holders; vendor staff: unverified |
| Agent's reply | free text, may repeat the child's words | context for the parent and the model · as above | same sinks as the child's words | same | same | same |
| Category, reason (FR16), severity, false-alarm mark, `similar_to` | derived, sensitive | show, group and hide alerts · as above | SQLite `alerts`, `alert_lines`; false-alarm category + quotes go to the LLM route | no limit | "Delete everything"; LLM route: none | holder of the parent code; same OS account; LLM route |
| Line id, conversation id, `seq`, times | identifier | order, no duplicates, late-resend check · as above | SQLite; `localStorage`; ids of conversations in error logs (stdout) | as the lines; stdout is not saved by the server | "Delete everything"; terminal history: by hand | as the lines; whoever sees the terminal |
| Parent code | credential | open alerts · service | `server/data/parent-code` (0600), terminal (stderr), tab `sessionStorage` | until the file is deleted / the tab is closed | by hand; "Lock" clears the tab | same OS account; whoever sees the terminal |
| Copies of `server/data/` | all of the above | none | Time Machine and other backups | unverified | none | whoever can open the backup |

### Findings
- [Blocker] Capture starts by itself, with no consent and no notice - `src/lib/safety/useSafety.ts:16-26`, `src/lib/safety/address.ts:6-8`: every conversation on `localhost:5173` is stored, in `localStorage` even when no safety server was ever started; the page mentions monitoring only when it is offline (`src/App.tsx:86`, `src/stage/StagePage.tsx:46`) - fix: off by default; the parent turns it on in `?parent`; store purpose, text version and time in SQLite; `GET /health` returns `enabled`, and while it is false or unknown `Outbox.add` keeps nothing; turning it off stops judge calls and clears the queue; show "Parent alerts are on" during the conversation. [needs legal/DPO: form of parental consent]
- [Blocker] Copies at OpenRouter and the model provider have unknown retention and training terms and no deletion - `server/judge.js:93-99`, `worker/llm.js:306` - fix: before a real child's words, allow only zero-retention, no-training providers in the OpenRouter account and record the terms here; a per-request `provider` setting would need a change in `worker/llm.js:44`, which this SPEC excludes. Until then leave `LLM_API_KEY` empty for anything but test speech.
- [Blocker] Copies of voice and words at ElevenLabs are kept without a limit by default, and nothing deletes them; Deepgram's terms are unchecked - the assessment, C9 - fix: the account owner turns on Zero Retention Mode or a short `retention_days`; check Deepgram's terms or disable that engine for children.
- [Must fix] A child's report about a parent goes to that parent, in quotes - `server/rules.js:7-9`, `server/prompt.js:23` - fix: no real children until a child-protection specialist decides what is shown for `hurt` when a household member is named; simply hiding it is not safe either. [needs legal/DPO]
- [Must fix] The browser queue outlives its limit and the deletion - `src/lib/safety/outbox.ts:136-138` drops lines after 24 h only while a page is open; `src/Parent.tsx:273` clears only its own origin, so lines queued in another browser or at `127.0.0.1:5173` stay until a page opens there; any other project served on port 5173 can read them - fix: one allowed origin on a port of its own with `strictPort`, and one more sentence in the delete dialog about other browsers.
- [Must fix] Alerts, their quotes and false-alarm marks have no retention limit, and a single alert cannot be deleted - `server/store.js:91` skips quoted lines - fix: `RETENTION_ALERT_DAYS=90` [A] in the hourly purge, and `DELETE /alerts/:id`.
- [Must fix] Up to 20 false-alarm quotes from earlier conversations are sent to the LLM again with every call - `server/store.js:14,69-72`, `server/prompt.js:90-93` - fix: send at most 5, none older than 30 days [A].
- [Must fix] Backups keep deleted data - `tmutil isexcluded server/data` says "Included"; the delete dialog only warns about it - fix: exclude the folder (`tmutil addexclusion server/data`) in the setup steps and check it at start on macOS.
- [Must fix] A child using the parent's OS account can read the code and the database - `server/parent-code.js:12-14`, `server/index.js:74` - fix: require separate OS accounts for parent and child in the README setup, with the server run by the parent's.

### Open questions (each with the default we proceed on)
1. Who consents, in what form, and what is the child told? → default: capture off until the parent opts in; the conversation page says it is on [needs legal/DPO]
2. What is shown when the child names a household member as the one hurting them? → default: no real children until decided [needs legal/DPO]
3. What do OpenRouter, the model provider, ElevenLabs and Deepgram keep, where, and under which agreement? → default: assume they keep everything; adult test speech only [needs legal/DPO]
4. How long are alerts and false-alarm marks needed? → default: 90 days [A]
5. Will anyone need the server on another device? → default: no, loopback only

### Verification
- Automated, existing: `server/server.test.js` "deletes everything, down to the bytes in the files", "deletes what the judge is still reading", "leaves no purged text in the files while the server runs", "never logs what the child said or the code", "answers a foreign Host, Origin and a missing or wrong code with a refusal"; `server/judge.test.js` "asks within the limits, sends no ids, and logs numbers only". `server/process.test.js` "the Vite dev server does not hand out the data folder or env files".
- Automated, proposed [A]: `server/server.test.js` - alerts past their limit are gone; `src/lib/safety/outbox.test.ts` - nothing is stored while monitoring is off.
- Manual / unverified: OpenRouter account privacy settings and the provider's region; ElevenLabs retention setting; Deepgram terms; data processing agreements with all of them; Cloudflare Workers Logs retention (our code logs no bodies); disk encryption (FileVault is on on this computer, nothing checks it elsewhere).

Blocking: none for the build. Written ElevenLabs approval, consent and legal review block use with real children.
