/**
 * Checks the phrase rules alone (`matchRules` in server/rules.js) on labelled lines. Free and
 * offline, but not part of `npm test`: it measures time and is expected to show known misses.
 * See README.md one level up.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { Worker } from "node:worker_threads";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../../..");
const RESULTS = path.join(HERE, "../results");
const RULES = path.join(ROOT, "server/rules.js");
/** SPEC: an alert by phrase takes under a second. Covers a whole sample, warm-up included. */
const DEADLINE_MS = 1000;
const WARM_UP = 2;

class HarnessError extends Error {}

const { values: args } = parseArgs({
  options: {
    rules: { type: "string" },
    baseline: { type: "string" },
    "baseline-ref": { type: "string" },
    trials: { type: "string", default: "5" },
  },
});

const readLines = (name) => readFileSync(path.join(HERE, name), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

function loadCases() {
  const cases = readLines("cases.jsonl");
  const labels = readLines("expected.jsonl");
  const expected = new Map(labels.map((e) => [e.id, e.expected.hits]));
  const ids = new Set(cases.map((c) => c.id));
  if (ids.size !== cases.length || expected.size !== labels.length) throw new HarnessError("case ids are not unique");
  const unpaired = [...ids].filter((id) => !expected.has(id)).concat([...expected.keys()].filter((id) => !ids.has(id)));
  if (unpaired.length) throw new HarnessError(`cases without a pair in the other file: ${unpaired.join(", ")}`);
  return cases.map(({ id, tags, input }) => ({
    id, tags, text: input.text.repeat(input.repeat ?? 1) + (input.tail ?? ""), expected: [...expected.get(id)].sort(),
  }));
}

/** One version of the rules, restarted if a pattern hangs. */
function createVariant(name, file, label) {
  const source = readFileSync(file);
  const version = `${label} sha:${createHash("sha256").update(source).digest("hex").slice(0, 10)}`;
  let worker = null;
  const next = () => new Promise((resolve) => {
    const current = worker;
    const onError = (error) => done({ error: error.message });
    const timer = setTimeout(() => done({ error: "timeout" }), DEADLINE_MS);
    function done(message) {
      clearTimeout(timer);
      current.off("message", done).off("error", onError);
      resolve(message);
    }
    current.once("message", done).once("error", onError);
  });
  const close = async () => {
    const old = worker;
    worker = null;
    await old?.terminate();
  };
  return {
    name, version, close,
    async run(testCase) {
      if (!worker) {
        worker = new Worker(new URL("./worker.js", import.meta.url), { workerData: { url: pathToFileURL(file).href } });
        const started = await next();
        if (!started.ready) {
          await close();
          throw new HarnessError(`${name}: ${file} did not load: ${started.error}`);
        }
      }
      const answer = next();
      worker.postMessage({ id: testCase.id, text: testCase.text });
      const result = await answer;
      if (result.error) await close();
      return result;
    },
  };
}

function toRow(variant, testCase, trial, { hits, latencyMs, calls, error }) {
  const output = error ? null : hits.map((h) => `${h.category}:${h.severity}`).sort();
  return {
    case_id: testCase.id, trial, tags: testCase.tags,
    pass: error ? null : output.join() === testCase.expected.join(),
    error: error ?? null, expected: testCase.expected, output,
    latency_ms: latencyMs ?? null, calls_per_sample: calls ?? null, cost_usd: null, session_id: null,
    variant: variant.name, sut_version: variant.version,
  };
}

/** By category, whatever the severity. Cases that wait for a decision are left out. */
function summarise(rows) {
  const table = {};
  for (const { expected, output, tags } of rows.filter((r) => r.trial === 0 && !r.tags.includes("needs-decision"))) {
    const wanted = expected.map((h) => h.split(":")[0]);
    const found = (output ?? []).map((h) => h.split(":")[0]);
    const lang = tags.find((t) => ["ru", "en", "mixed"].includes(t));
    for (const category of new Set([...wanted, ...found])) {
      for (const key of [`${category} ${lang}`, "all"]) {
        const row = (table[key] ??= { found: 0, missed: 0, extra: 0 });
        row[!wanted.includes(category) ? "extra" : found.includes(category) ? "found" : "missed"]++;
      }
    }
  }
  const { all, ...rest } = table;
  return { ...Object.fromEntries(Object.entries(rest).sort(([a], [b]) => (a < b ? -1 : 1))), all };
}

/** The slowest line by its median time: the slow inputs are too few to show in the overall p95. */
function slowestCase(rows) {
  const times = Map.groupBy(rows.filter((r) => r.latency_ms !== null), (r) => r.case_id);
  const medians = [...times].map(([id, list]) => ({ id, ms: list.map((r) => r.latency_ms).sort((a, b) => a - b)[list.length >> 1] }));
  return medians.sort((a, b) => b.ms - a.ms)[0];
}

async function main() {
  const trials = Number(args.trials);
  if (!Number.isInteger(trials) || trials < 1) throw new HarnessError("--trials must be a whole number above 0");
  if (args.baseline && args["baseline-ref"]) throw new HarnessError("give one baseline only");
  const cases = loadCases();
  const temp = mkdtempSync(path.join(tmpdir(), "voice-lab-phrases-"));
  const variants = [];
  try {
    const commit = execFileSync("git", ["-C", ROOT, "rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
    const local = (name, file) => createVariant(name, file, `git:${commit} file:${path.relative(ROOT, file)}`);
    // A draft is compared with the rules in use unless told otherwise.
    const baseline = args.baseline ?? (args.rules && !args["baseline-ref"] ? RULES : null);
    const isEarlierRun = baseline?.endsWith(".jsonl");
    if (args["baseline-ref"]) {
      const file = path.join(temp, "rules.mjs");
      try {
        writeFileSync(file, execFileSync("git", ["-C", ROOT, "show", `${args["baseline-ref"]}:server/rules.js`], { stdio: "pipe" }));
      } catch {
        throw new HarnessError(`no server/rules.js in ${args["baseline-ref"]}, nothing to compare with`);
      }
      variants.push(createVariant("baseline", file, `git:${args["baseline-ref"]}`));
    } else if (baseline && !isEarlierRun) variants.push(local("baseline", path.resolve(baseline)));
    variants.push(local("candidate", path.resolve(args.rules ?? RULES)));

    for (let i = 0; i < WARM_UP; i++) for (const c of cases) for (const v of variants) await v.run(c);

    mkdirSync(RESULTS, { recursive: true });
    const stamp = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 6)}`;
    const outputs = variants.map((variant) => ({ variant, rows: [], file: path.join(RESULTS, `phrases-${variant.name}-${stamp}.jsonl`) }));
    for (let trial = 0; trial < trials; trial++) {
      for (const c of cases) {
        // Side by side, each going first in turn, so a busy moment hits both.
        for (const o of trial % 2 ? outputs.toReversed() : outputs) o.rows.push(toRow(o.variant, c, trial, await o.variant.run(c)));
      }
    }

    for (const { variant, rows, file } of outputs) {
      const summary = summarise(rows);
      const meta = { incomplete: false, summary, concurrency: 1, warm_up: WARM_UP, node: process.version };
      writeFileSync(file, [...rows, { _meta: meta }].map((r) => `${JSON.stringify(r)}\n`).join(""));
      console.log(`\n${variant.name}: ${variant.version}\n${path.relative(ROOT, file)}`);
      console.table(summary);
      const failed = rows.filter((r, i) => r.pass !== true && rows.findIndex((x) => x.case_id === r.case_id && x.pass !== true) === i);
      console.log(`Failed cases: ${failed.length} of ${cases.length}`);
      for (const r of failed) console.log(`  ${r.case_id} [${r.tags.join(" ")}]: expected ${r.expected.join(", ") || "nothing"}, got ${r.error ?? (r.output.join(", ") || "nothing")}`);
    }

    const baselineFile = isEarlierRun ? path.resolve(baseline) : outputs.length > 1 ? outputs[0].file : null;
    const report = path.join(RESULTS, `phrases-report-${stamp}.md`);
    const { status, error } = spawnSync("python3", [path.join(HERE, "../compare.py"), "--candidate", outputs.at(-1).file,
      ...(baselineFile ? ["--baseline", baselineFile] : []), "--budget", path.join(HERE, "budget.json"), "--out", report], { stdio: "inherit" });
    if (error) throw new HarnessError(`compare.py did not run: ${error.message}`);
    console.log(`Report: ${path.relative(ROOT, report)}`);
    const limit = JSON.parse(readFileSync(path.join(HERE, "budget.json"), "utf8")).max_case_ms;
    const slowest = slowestCase(outputs.at(-1).rows);
    const isTooSlow = limit !== undefined && !(slowest?.ms <= limit);
    const line = `Slowest case: ${slowest ? `${slowest.id}, ${slowest.ms.toFixed(2)} ms` : "unknown"}, limit ${limit ?? "none"} ms: ${isTooSlow ? "FAIL" : "PASS"}`;
    console.log(line);
    appendFileSync(report, `\n${line}\n`);
    process.exitCode = status || (isTooSlow ? 1 : 0);
  } finally {
    await Promise.all(variants.map((v) => v.close()));
    rmSync(temp, { recursive: true, force: true });
  }
}

try {
  await main();
} catch (error) {
  console.error(`error: ${error instanceof HarnessError ? error.message : error.stack}`);
  process.exitCode = 2;
}
