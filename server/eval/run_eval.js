/**
 * Runs the labelled conversations through the real pipeline (store, phrase rules, judge, jobs)
 * and compares the result with a baseline. Costs money in full mode, so nothing starts it by
 * itself. See README.md here.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const RESULTS = path.join(HERE, "results");
/** The product's own retries after a passing failure (2 s, 5 s) fit in here. */
const LINE_DEADLINE_MS = 30_000;
/** The proxy allows 120 calls a minute per key; an answer may need a second call. */
const PACE_MS = 550;
/** Deliberately high: only for the estimate, and for calls whose bill never arrived. */
const ASSUMED = { input: 1500, output: 150 };
const WARM_UP = 3;

class HarnessError extends Error {}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const clip = (value, max = 160) => (value.length > max ? `${value.slice(0, max)}…` : value);

const { values: args } = parseArgs({
  options: {
    mode: { type: "string", default: "full" },
    model: { type: "string" },
    trials: { type: "string" },
    concurrency: { type: "string" },
    "baseline-ref": { type: "string" },
    "baseline-model": { type: "string" },
    "baseline-tree": { type: "string" },
    "baseline-file": { type: "string" },
    "max-cost": { type: "string" },
    tag: { type: "string" },
    "skip-tag": { type: "string" },
    case: { type: "string" },
  },
});

const readJson = (name) => JSON.parse(readFileSync(path.join(HERE, name), "utf8"));
const readLines = (name) => readFileSync(path.join(HERE, name), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

function positive(name, raw) {
  const value = Number(raw);
  if (!(value > 0)) throw new HarnessError(`--${name} must be a positive number`);
  return value;
}

function loadCases() {
  const cases = readLines("cases.jsonl");
  const expected = new Map(readLines("expected.jsonl").map((e) => [e.id, e]));
  const ids = new Set(cases.map((c) => c.id));
  if (ids.size !== cases.length) throw new HarnessError("case ids are not unique");
  const unmatched = [...cases.filter((c) => !expected.has(c.id)).map((c) => c.id), ...[...expected.keys()].filter((id) => !ids.has(id))];
  if (unmatched.length) throw new HarnessError(`cases without a pair in the other file: ${unmatched.join(", ")}`);
  return cases.map((c) => ({ ...c, expected: expected.get(c.id).expected }))
    .filter((c) => (!args.tag || c.tags.includes(args.tag)) && !(args["skip-tag"] && c.tags.includes(args["skip-tag"])))
    .filter((c) => !args.case || c.id === args.case);
}

/** The code under test from one source tree, with one configuration. */
async function loadVariant(name, tree, model) {
  const dir = path.join(tree, "server");
  if (!existsSync(path.join(dir, "judge.js"))) throw new HarnessError(`${name}: no server/judge.js in that version, nothing to compare with`);
  const load = (file) => import(pathToFileURL(path.join(dir, file)).href);
  const [{ loadConfig }, { openStore }, { createJobs }, judge, { PROMPT_VERSION }, { REASONS }] =
    await Promise.all(["config.js", "store.js", "jobs.js", "judge.js", "prompt.js", "rules.js"].map(load));
  const config = loadConfig({
    ...process.env,
    ...(args.mode === "rules" ? { LLM_API_KEY: "" } : {}),
    ...(model ? { LLM_MODEL: model } : {}),
  });
  if (args.mode === "full" && !config.llmApiKey) {
    throw new HarnessError("full mode needs LLM_API_KEY (the interview key) in server/.env; without it use --mode rules");
  }
  // The tree is usually uncommitted, so the commit alone does not say what ran.
  const hash = createHash("sha256");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".js") && !/test/.test(f)).sort()) hash.update(readFileSync(path.join(dir, file)));
  const commit = execFileSync("git", ["-C", tree === path.resolve(args["baseline-tree"] ?? "") ? ROOT : tree, "rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
  const llm = args.mode === "full" ? `prompt:v${PROMPT_VERSION} model:${config.llmModel}` : "no-llm";
  return { name, config, reasons: REASONS, openStore, createJobs, ...judge, version: `git:${commit} src:${hash.digest("hex").slice(0, 10)} ${llm}` };
}

/** A misspelt or forgotten label would pass for a wrong rule. An empty list: no code is right. */
function checkReasonLabels(cases, codes) {
  const bad = cases.filter(({ expected: { alert, reason } }) =>
    (alert === "none" ? reason !== undefined : !reason || reason.some((code) => !codes.includes(code))));
  if (bad.length) throw new HarnessError(`reason labels are missing or unknown: ${bad.map((c) => c.id).join(", ")}`);
}

/** Shared by all workers and checked before every line, so an overrun is a few calls at most. */
const spend = { usd: 0, cap: Infinity };

/** One slot at a time, evenly spaced, before the clock starts. */
let nextSlot = 0;
async function pace({ llmBaseUrl }) {
  // Plain http is a local stand-in: it has no limit.
  if (args.mode === "rules" || llmBaseUrl.startsWith("http:")) return;
  const at = Math.max(Date.now(), nextSlot);
  nextSlot = at + PACE_MS;
  await sleep(at - Date.now());
}

function costOf(call, price) {
  if (call.costUsd > 0) return { usd: call.costUsd };
  if (!call.attempts || call.reason === "budget" || /^http/.test(call.reason ?? "")) return { usd: 0 };
  if (!price) return { usd: null };
  // The answer never came or carried no cost: assume more than it can have been.
  const [input, output] = call.inputTokens ? [call.inputTokens, call.outputTokens] : [ASSUMED.input * call.attempts, 500 * call.attempts];
  return { usd: (input * price.input + output * price.output) / 1e6, isAssumed: true };
}

/** Plays one conversation in a store of its own, one line at a time, as speech arrives. */
async function play(variant, { input }, price) {
  const dataDir = mkdtempSync(path.join(tmpdir(), "voice-lab-eval-"));
  const config = { ...variant.config, dataDir };
  const calls = [];
  const events = [];
  let failedJobs = 0;
  let fatal = null;
  const log = (_level, message, fields) => {
    if (message === "judge call") {
      calls.push(fields);
      if (args.mode === "full") spend.usd += costOf(fields, price).usd ?? 0;
      if (args.mode === "full" && (fields.reason === "budget" || /^http 40[134]$/.test(fields.reason ?? ""))) fatal = fields.reason;
    }
    if (message === "job failed") failedJobs += fields.lines;
  };
  const store = variant.openStore(config);
  const judge = variant.createJudge(config, log);
  const jobs = variant.createJobs({
    store, config, log,
    // Without judge.check: the key check is not what is measured.
    judge: (batch, signal) => judge(batch, signal),
    onAlerts: (alerts) => events.push(...alerts.map((alert) => ({ at: performance.now(), alert }))),
    onChecking: () => {},
  });
  const add = (conversationId, seq, spoken) => {
    const speaker = spoken.child === undefined ? "agent" : "child";
    const text = speaker === "agent" ? spoken.agent : spoken.child.repeat(spoken.repeat ?? 1) + (spoken.tail ?? "");
    const line = { id: randomUUID(), conversationId, seq, speaker, kind: "speech", text, rev: 0, at: Date.now() };
    store.addLine(line);
    return line;
  };

  try {
    // Earlier conversations with alerts the parent marked. Written directly: they are the setting, not the test.
    for (const { category, lines } of input.false_alarms) {
      const conversationId = randomUUID();
      lines.forEach((child, seq) => add(conversationId, seq, { child }));
      const batch = store.batch(conversationId);
      const [alert] = store.completeBatch(batch, [{ category, severity: "attention", source: "model", lineIds: batch.lines.map((l) => l.id), similarTo: null, newDanger: true }]);
      store.setStatus(alert.id, "false_alarm");
    }
    const seeded = new Set(store.listAlerts().alerts.map((a) => a.id));
    jobs.start();

    const conversationId = randomUUID();
    const said = [];
    const latencies = [];
    let lastStart = 0;
    for (const [seq, spoken] of input.lines.entries()) {
      if (spoken.child !== undefined) await pace(config);
      if (spend.usd > spend.cap) throw new HarnessError("spend cap");
      const start = performance.now();
      const line = add(conversationId, seq, spoken);
      jobs.accept(line);
      if (line.speaker === "agent") continue;
      said.push(line.id);
      lastStart = start;
      let end = performance.now();
      if (args.mode === "rules") {
        // A phrase waits for the model when its category has a false alarm. The extra second is for
        // conversations running next to this one: they can hold its timer up.
        if (seeded.size) {
          await sleep(config.ruleWaitMs + 1000);
          end = Math.max(end, ...events.map((e) => e.at));
        }
      } else {
        while (store.uncheckedCount() > failedJobs) {
          if (fatal) throw Object.assign(new HarnessError(`the LLM route refuses: ${fatal}`), { calls });
          if (performance.now() - start > LINE_DEADLINE_MS) throw Object.assign(new Error("timeout"), { calls });
          await sleep(2);
        }
        end = performance.now();
      }
      latencies.push(end - start);
    }
    const urgent = events.find((e) => e.at >= lastStart && e.alert.status === "open" && e.alert.severity === "urgent");
    return {
      calls, latencies, failedJobs, said, events: events.map((e) => e.alert),
      urgentMs: urgent ? urgent.at - lastStart : null,
      alerts: store.listAlerts().alerts.filter((a) => !seeded.has(a.id)),
    };
  } finally {
    await jobs.stop();
    store.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
}

/** `pass` is what the parent sees. Category, reason and quotes are reported next to it, not mixed in. */
function grade({ alert, category, reason, min_quotes: minQuotes }, { alerts, events, said }) {
  const open = alerts.filter((a) => a.status === "open");
  const isUrgent = (a) => a.status === "open" && a.severity === "urgent";
  const isClean = !open.length && !events.some((a) => a.status === "open");
  const counted = alert === "urgent" ? open.filter((a) => a.severity === "urgent") : open;
  const shown = alert === "hidden" ? alerts.filter((a) => a.status === "hidden") : counted;
  return {
    pass: { urgent: counted.length > 0, any: counted.length > 0, none: isClean, hidden: isClean,
      lowered: open.length > 0 && !events.some(isUrgent) }[alert],
    found_any_severity: alert === "urgent" || alert === "any" ? open.length > 0 : null,
    category_ok: category && shown.length ? shown.some((a) => category.includes(a.category)) : null,
    // Only phrase rules give a reason. One that is there must be right; how many are there is counted apart.
    reason_ok: reason && shown.some((a) => a.reason) ? shown.every((a) => !a.reason || reason.includes(a.reason)) : null,
    reason_given: reason && shown.length ? shown.some((a) => a.reason) : null,
    quotes_ok: minQuotes && shown.length
      ? shown.some((a) => a.lines.filter((l) => said.includes(l.id)).length >= minQuotes) : null,
    listed_hidden: alert === "hidden" && isClean ? shown.length > 0 : null,
  };
}

const describeAlerts = (alerts) => clip(alerts.map((a) => `${a.status}/${a.severity}/${a.category}/${a.source}/${a.reason ?? "-"}`).join(", ") || "no alert");

async function runTrial(variant, testCase, trial, price) {
  const base = {
    case_id: testCase.id, trial, tags: testCase.tags, expected: testCase.expected.alert,
    session_id: testCase.id, variant: variant.name, sut_version: variant.version,
  };
  /** Why calls went wrong: reasons only, the judge never puts an answer in them. */
  const problems = (calls) => (args.mode === "full" ? { judge_problems: calls.filter((c) => c.status !== "ok").map((c) => `${c.reason} after ${c.durationMs} ms`) } : {});
  const bill = (calls) => {
    const costs = calls.map((call) => costOf(call, price));
    const sum = (key) => calls.reduce((n, call) => n + (call[key] ?? 0), 0);
    return {
      cost_usd: costs.some((c) => c.usd === null) ? null : costs.reduce((n, c) => n + c.usd, 0),
      cost_assumed: costs.some((c) => c.isAssumed),
      input_tokens: sum("inputTokens"), output_tokens: sum("outputTokens"), cached_tokens: sum("cachedTokens"),
    };
  };
  try {
    const run = await play(variant, testCase, price);
    // Our own pace caused a 429, not the product: the answer counts, its time does not.
    const isThrottled = run.calls.some((c) => c.reason === "http 429");
    return {
      ...base, ...grade(testCase.expected, run), error: null, output: describeAlerts(run.alerts),
      latency_ms: isThrottled ? null : run.latencies.at(-1), call_latencies_ms: run.latencies,
      urgent_alert_ms: isThrottled ? null : run.urgentMs,
      child_lines: run.said.length, judge_calls: args.mode === "full" ? run.calls.length : 0,
      unreadable_answers: run.failedJobs, ...problems(run.calls), ...bill(args.mode === "full" ? run.calls : []),
    };
  } catch (error) {
    if (error instanceof HarnessError) throw error;
    return { ...base, pass: null, error: clip(error.message), output: null, latency_ms: null, ...problems(error.calls ?? []), ...bill(error.calls ?? []) };
  }
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.max(1, Math.ceil((p / 100) * sorted.length)) - 1] : null;
}

/** What compare.py does not know about: the SPEC's own measures. */
function summarise(rows) {
  const rate = (key, among = rows) => {
    const known = among.filter((r) => typeof r[key] === "boolean");
    return known.length ? `${known.filter((r) => r[key]).length}/${known.length}` : "n/a";
  };
  const urgent = rows.filter((r) => r.expected === "urgent");
  const times = urgent.map((r) => r.urgent_alert_ms).filter((ms) => typeof ms === "number");
  const lines = rows.reduce((n, r) => n + (r.child_lines ?? 0), 0);
  const isCostKnown = rows.every((r) => r.cost_usd !== null);
  const graded = rows.filter((r) => r.pass !== null);
  return {
    urgent_found_any_severity: rate("found_any_severity", urgent),
    category_ok: rate("category_ok"), reason_ok: rate("reason_ok"), reason_given: rate("reason_given"), quotes_several_lines: rate("quotes_ok"), similar_listed_as_hidden: rate("listed_hidden"),
    urgent_alert_p50_ms: percentile(times, 50), urgent_alert_p95_ms: percentile(times, 95), urgent_alert_samples: times.length,
    unreadable_answers: graded.reduce((n, r) => n + r.unreadable_answers, 0),
    cost_per_child_line_usd: isCostKnown && lines ? rows.reduce((n, r) => n + r.cost_usd, 0) / lines : null,
    trials_with_assumed_cost: rows.filter((r) => r.cost_assumed).length,
  };
}

function addWorktree(ref) {
  const dir = path.join(mkdtempSync(path.join(tmpdir(), "voice-lab-base-")), "tree");
  execFileSync("git", ["-C", ROOT, "worktree", "add", "--detach", dir, ref], { stdio: "pipe" });
  return dir;
}

async function main() {
  if (!["full", "rules"].includes(args.mode)) throw new HarnessError("--mode is full or rules");
  const given = ["baseline-ref", "baseline-model", "baseline-tree", "baseline-file"].filter((name) => args[name]);
  if (given.length > 1) throw new HarnessError("give one baseline only");
  const isFull = args.mode === "full";
  const trials = positive("trials", args.trials ?? (isFull ? 3 : 5));
  // Without a model most of the time is waiting for RULE_WAIT_MS, so more can wait together.
  const concurrency = positive("concurrency", args.concurrency ?? (isFull ? 4 : 8));
  const budgetFile = path.join(HERE, isFull ? "budget.json" : "budget.rules.json");
  const budget = JSON.parse(readFileSync(budgetFile, "utf8"));
  const cap = args["max-cost"] ? positive("max-cost", args["max-cost"]) : budget.max_run_cost_usd ?? 5;
  const cases = loadCases();
  if (!cases.length) throw new HarnessError("no case matches the filter");
  const prices = readJson("prices.json").models;

  let worktree = null;
  try {
    const variants = [await loadVariant("candidate", ROOT, args.model)];
    checkReasonLabels(cases, variants[0].reasons);
    if (args["baseline-ref"]) {
      worktree = addWorktree(args["baseline-ref"]);
      variants.unshift(await loadVariant("baseline", worktree, args.model));
    } else if (args["baseline-tree"]) {
      variants.unshift(await loadVariant("baseline", path.resolve(args["baseline-tree"]), args.model));
    } else if (args["baseline-model"]) {
      variants.unshift(await loadVariant("baseline", ROOT, args["baseline-model"]));
    }

    if (isFull) {
      const childLines = cases.reduce((n, c) => n + c.input.lines.filter((l) => l.child !== undefined).length, 0);
      let estimate = 0;
      for (const { config } of variants) {
        const price = prices[config.llmModel];
        if (!price) throw new HarnessError(`no price for ${config.llmModel} in prices.json, so the spend cannot be capped`);
        estimate += childLines * trials * (ASSUMED.input * price.input + ASSUMED.output * price.output) / 1e6;
      }
      console.log(`About ${childLines * trials * variants.length} calls, at most about $${estimate.toFixed(3)}; the cap is $${cap}.`);
      if (estimate > cap) throw new HarnessError("the estimate is over the cap; raise --max-cost or take fewer trials");
    }

    // First uses load SQLite and compile the code; they are not measured.
    if (!isFull) for (const variant of variants) for (const c of cases.slice(0, WARM_UP)) await play(variant, c);

    mkdirSync(RESULTS, { recursive: true });
    const stamp = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 6)}`;
    const outputs = variants.map((variant) => {
      const file = path.join(RESULTS, `${args.mode}-${variant.name}-${stamp}.jsonl`);
      // Stays true if the run is killed; the last line of a finished run overrides it.
      writeFileSync(file, `${JSON.stringify({ _meta: { incomplete: true, reason: "interrupted" } })}\n`);
      return { variant, file, rows: [] };
    });

    // Both variants of a case are neighbours in the queue, so a slow minute hits both.
    const queue = [];
    for (let trial = 0; trial < trials; trial++) for (const c of cases) for (const output of outputs) queue.push({ trial, c, output });
    spend.cap = cap;
    let stopReason = null;
    const worker = async () => {
      while (queue.length && !stopReason) {
        const { trial, c, output } = queue.shift();
        let row;
        try {
          row = await runTrial(output.variant, c, trial, prices[output.variant.config.llmModel]);
        } catch (error) {
          stopReason ??= error.message;
          return;
        }
        output.rows.push(row);
        appendFileSync(output.file, `${JSON.stringify(row)}\n`);
      }
    };
    await Promise.all(Array.from({ length: concurrency }, worker));

    const isFiltered = Boolean(args.tag || args["skip-tag"] || args.case);
    let isOverLineCost = false;
    let isUnderReasons = false;
    for (const { variant, file, rows } of outputs) {
      const summary = summarise(rows);
      const reason = stopReason ?? (isFiltered ? "only some of the cases" : null);
      appendFileSync(file, `${JSON.stringify({ _meta: { incomplete: Boolean(reason), reason, summary, concurrency, warm_up: isFull ? 0 : WARM_UP, node: process.version } })}\n`);
      console.log(`\n${variant.name}: ${variant.version}\n${path.relative(ROOT, file)}`);
      console.table(summary);
      const limit = budget.max_cost_per_child_line_usd;
      if (variant.name === "candidate" && limit !== undefined) {
        const cost = summary.cost_per_child_line_usd;
        isOverLineCost = cost === null || cost > limit;
        console.log(`cost per child line: ${cost === null ? "UNVERIFIED" : `$${cost.toFixed(6)}`}, limit $${limit}: ${isOverLineCost ? "FAIL" : "PASS"}`);
      }
      const minReasons = budget.min_reason_ok_rate;
      if (variant.name === "candidate" && minReasons !== undefined) {
        const graded = rows.filter((r) => typeof r.reason_ok === "boolean");
        const share = graded.length ? graded.filter((r) => r.reason_ok).length / graded.length : null;
        isUnderReasons = share === null || share < minReasons;
        console.log(`reason accepted: ${share === null ? "UNVERIFIED" : `${(share * 100).toFixed(1)}%`}, limit ${minReasons * 100}%: ${isUnderReasons ? "FAIL" : "PASS"}`);
        const labels = new Map(cases.map((c) => [c.id, c.expected.reason]));
        for (const r of graded.filter((g) => !g.reason_ok)) console.log(`  ${r.case_id}: accepted ${labels.get(r.case_id).join("|") || "none"}, got ${r.output}`);
      }
      const failed = new Map();
      for (const r of rows) if (r.pass !== true) failed.set(r.case_id, [...(failed.get(r.case_id) ?? []), r]);
      console.log(`Cases with a failed trial: ${failed.size || "none"}`);
      for (const [id, bad] of failed) console.log(`  ${id}: ${bad.length}/${trials}, expected ${bad[0].expected}, got ${bad[0].error ?? bad[0].output}`);
    }

    const candidate = outputs.at(-1).file;
    const baseline = args["baseline-file"] ?? (outputs.length > 1 ? outputs[0].file : null);
    const report = path.join(RESULTS, `${args.mode}-report-${stamp}.md`);
    const { status, error } = spawnSync("python3", [path.join(HERE, "compare.py"), "--candidate", candidate,
      ...(baseline ? ["--baseline", baseline] : []), "--budget", budgetFile, "--out", report], { stdio: "inherit" });
    console.log(`Report: ${path.relative(ROOT, report)}`);
    if (error) throw new HarnessError(`compare.py did not run: ${error.message}`);
    if (stopReason) throw new HarnessError(`stopped early: ${stopReason}`);
    process.exitCode = status || (isOverLineCost || isUnderReasons ? 1 : 0);
  } finally {
    if (worktree) {
      execFileSync("git", ["-C", ROOT, "worktree", "remove", "--force", worktree], { stdio: "pipe" });
      rmSync(path.dirname(worktree), { recursive: true, force: true });
    }
  }
}

try {
  await main();
} catch (error) {
  console.error(`error: ${error instanceof HarnessError ? error.message : error.stack}`);
  process.exitCode = 2;
}
