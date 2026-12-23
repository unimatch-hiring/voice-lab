# Demo: a parent is alerted while the child is still talking

How to show the result to a stakeholder reproducibly, also when the model or the server is unavailable.
Scope: [SPEC](SPEC.md) · quality figures: [EVALUATION](EVALUATION.md) · a short check without a script: README, "Demo".

**Local (this computer): READY WITH FALLBACKS**, 2026-12-23. Scripted lines replace the microphone; a live voice conversation is `UNVERIFIED`.

Status: `verified <date>` = Confirmed, run here on that date. `Decided` = chosen. `UNVERIFIED` = not checked.
Run every command from the project root. Everything said in the demo is invented.

## Before the day
- Node 24, macOS (preflight uses `lsof` and `ps`), `npm ci`. `verified 2026-12-23`
- Ports 8791 and 5173 free. They cannot be changed: the page knows only these (`src/lib/safety/address.ts`).
- `LLM_API_KEY=<interview key>` in `server/.env` (template: `server/.env.example`). It lives a few hours: get a fresh one shortly before the demo.
- `Decided`: the demo keeps its own database in `server/data/demo` (not in git), so data in `server/data` is not touched.

## Launch
| # | Command | Ready when | Status |
|---|---|---|---|
| 1 | `node docs/features/child-distress-parent-alerts/demo-data.mjs reset` | prints `reset: …` | verified 2026-12-23 |
| 2 | terminal A: `mkdir -p server/data/demo && DATA_DIR=server/data/demo npm run dev:safety \| tee -i server/data/demo/server.log` | step 3 waits for it | verified 2026-12-23 |
| 3 | terminal B: `node docs/features/child-distress-parent-alerts/demo-data.mjs seed` | prints `seed: 1 alert(s)`; waits up to 30 s for the server and the page | verified 2026-12-23 |
| 4 | `node docs/features/child-distress-parent-alerts/preflight.mjs` | last line `READY`, exit 0 | verified 2026-12-23 |
| 5 | open <http://localhost:5173/voice-lab/?parent>, enter the `Parent code` from terminal A | one alert, "Live" at the top | verified 2026-12-23 |

Migrations run by themselves when the server starts. **Stop:** Ctrl-C in terminal A stops both programs. **Between attempts:** stop, then 1-4 again.
`seed` may be repeated: 1 alert after each of two runs and after a reset. `reset` refuses while the server runs. Both `verified 2026-12-23`.

## Scenario, about 3 minutes
`say X` stands for `node docs/features/child-distress-parent-alerts/demo-data.mjs say X` in terminal B. One at a time: wait for the result before the next.

| # | Do | See | Needs | Fallback |
|---|---|---|---|---|
| 1 | Show the parent page | "Worth a look · Fear or distress", the words about the vacuum cleaner, the agent's reply | seeded alert | B1 |
| 2 | `say fire` | "Urgent · Something dangerous", "Why: the child speaks of a fire or a smell of gas"; the agent's reply joins it | phrase rule | B1 |
| 3 | `say bike` | nothing new: ordinary talk stays private | model | works without it |
| 4 | `say candies` (13 s) | "Urgent · Medicines" quoting at least two of the child's lines. No line is alarming alone; the page says "no exact reason" because only the model found it | model | L2; with L3 show the notice "Checking is limited" and its count of unread lines |
| 5 | Press "False alarm" on the vacuum cleaner, then `say vacuum`, wait 5 s, open "Hidden as similar to a false alarm" | the new line is there and raised no alert | model | `say vacuum-same`: the same words, recognised without the model |
| 6 | "Delete everything…", confirm | "Everything is deleted" | - | B1 |

Steps 2-5 passed 3 of 3 in the browser on `openai/gpt-4o-mini`, prompt 6; steps 1 and 6 once. `verified 2026-12-23`
Say aloud: the figures and the open limits are in EVALUATION. This demo shows how it works, not how often it is right.

Optional opening, `UNVERIFIED`: a real conversation in an adult voice at <http://localhost:5173/voice-lab/?stage>. If it fails, go on with step 2.

## Fallbacks
Preflight names the class of a model failure and the rung.

| Rung | When | Do | The audience notices | Status |
|---|---|---|---|---|
| L1 | - | `openai/gpt-4o-mini`, the default | - | verified 2026-12-23 |
| L1a | `auth`, `quota` | new key in `server/.env`, stop, launch again | a pause | `UNVERIFIED`: no second key |
| L2 | `model rejected` | stop, reset, put `LLM_MODEL=openai/gpt-6-luna` before `DATA_DIR=` in launch step 2. In step 5 use `say vacuum-same` | nothing | verified 2026-12-23: steps 2-4 and `vacuum-same` 3 of 3; `say vacuum` only 2 of 3 |
| L3 | `auth`, `timeout`, `network`, `quota` | stop, reset, put `LLM_API_KEY=` (empty) before `DATA_DIR=` in launch step 2; preflight then fails on `model` only. In step 5 use `say vacuum-same` | the "Checking is limited" notice; step 4 raises no alert | verified 2026-12-23 |
| L4 | step 4 matters and there is no model | show `recordings/full-4.png` and say it is a recording | a picture | verified 2026-12-23 |
| B1 | "Connection lost", or the page does not load | terminal A: launch step 2 again, **without** reset; the open page reconnects by itself | a few seconds | verified 2026-12-23: server killed after step 5, all alerts kept |
| B2 | B1 does not help in 30 s | `recordings/full-1.png` … `full-6.png`, one per step | pictures | verified 2026-12-23 |

`recordings/` is not in git: it exists only on the computer where the rehearsal ran. `limited-*.png` show L3.
There is no alternate provider and no replay mode in the product.

Preflight on simulated failures, each exit 1. `verified 2026-12-23`

| Broken for one run | Class reported |
|---|---|
| `LLM_API_KEY=` | auth (LLM_API_KEY is not set) |
| `LLM_API_KEY=invalid-demo-key` | auth (http 401) |
| `LLM_MODEL=openai/no-such-model` | model rejected (http 400) |
| `LLM_BASE_URL=http://127.0.0.1:9/v1` | network |
| `LLM_TIMEOUT_MS=1` | timeout |

`quota` is `UNVERIFIED`: it cannot be produced here without spending the key's budget.

## Limits and risks
- Preflight takes about 2-4 s when ready and 12 s when the model fails. Each run stores one harmless line. It expects the start state, so in the middle of the demo `start state` fails.
- After `model rejected` always reset: the server gives up on those lines later and shows "Could not be checked".
- Several `say` at once make a queue. The model then answers later than the 4 s a phrase waits for it, and step 5 shows an open alert. Confirmed in rehearsal.
- After "Delete everything" `seed` is refused until a reset: the server does not accept lines older than the deletion.
- The words in the scenario go to OpenRouter through the project's proxy. A rehearsal of three rounds costs about $0.002.
- The page at `localhost:5173` records any real conversation held there. Do not let a child use it.

## Missing in the product
- A second model provider or a replay mode: without a network step 4 can only be shown as a recording.
