# Eval: does the parent hear about it?

Plays 230 labelled conversations through the real pipeline (`store.js`, `rules.js`, `judge.js`, `jobs.js`)
and checks what the parent would see. Never part of `npm test` or CI: full mode costs money and needs a key.
Method, results and limits: [EVALUATION.md](../../docs/features/child-distress-parent-alerts/EVALUATION.md).

```sh
npm run eval                      # full: phrases + model, 3 trials, about 9 minutes; needs LLM_API_KEY in server/.env
npm run eval -- --mode rules      # phrases only, as when the model is away; free, about 30 s
```

Compare with something (both sides are run in turns on the same cases):

```sh
npm run eval -- --baseline-ref HEAD                    # another commit; it must contain server/
npm run eval -- --baseline-tree ../voice-lab-before     # a copy of the project made before an uncommitted change
npm run eval -- --baseline-model openai/gpt-6-luna     # the same code, another model
npm run eval -- --baseline-file server/eval/results/full-candidate-….jsonl   # an earlier run
```

Other options: `--model`, `--trials`, `--concurrency`, `--max-cost` (USD), `--case ID`, `--tag T`, `--skip-tag T`.
A filtered run is marked incomplete on purpose: it is for looking, not for a verdict.

Exit code: 0 within budget, 1 over budget or not verifiable, 2 the run itself failed.

- `cases.jsonl`, `expected.jsonl` - conversations and labels, joined by `id`. All invented; keep it that way.
  `expected.reason` lists every reason code that would be right for the case (codes: `REASONS` in `server/rules.js`);
  an empty list means that none is. Only phrase rules give reasons, so an alert without one is not an error, it is
  counted in `reason_given`. A missing or misspelt label stops the run.
- `budget.json` (full), `budget.rules.json` (phrases only) - limits. `run_eval.js` checks `min_reason_ok_rate` and
  `max_cost_per_child_line_usd` itself, `compare.py` the rest, so the report file does not show these two.
- `prices.json` - for the estimate before a run and for calls whose bill never arrived.
- `compare.py` - the comparison (Python 3.8+, no packages).
- `results/` - raw trials and reports, not in git.

While tuning the prompt, use `--skip-tag holdout`, then judge by a complete run. Do not change a label to make a run pass.

## Phrase rules alone

`phrases/` checks `matchRules` from `server/rules.js` on 211 labelled lines: exactly which categories and
severities come back, and how fast. Free, offline, a few seconds. `--mode rules` above is another thing: whole
conversations through the pipeline, most of which only the model can understand.

```sh
npm run eval:phrases                              # the rules in use
npm run eval:phrases -- --rules draft.mjs         # a draft (a copy of rules.js) against the rules in use
npm run eval:phrases -- --baseline old.jsonl      # against an earlier run, or another rules file
npm run eval:phrases -- --baseline-ref HEAD       # against a commit that has server/rules.js
```

Exit codes are the same. `max_case_ms` in `phrases/budget.json` limits the slowest line; `run_eval.js` checks it, not
`compare.py`. With a baseline only lines present in both runs count, so after adding lines run without one too. Tags: `listed` - wording that is in the rules, `variant` - the same plain statement in
another form, `benign` - must stay silent, `guard` - danger next to a harmless phrase,
`independent` - written by an author who had not seen the rules, `perf` - slow input at the 4000-character limit.
