import { PROMPT_VERSION, SCHEMA_VERSION, buildPrompt, readAnswer } from "./prompt.js";
import { matchRules } from "./rules.js";

/** Five findings are about 300 tokens. */
const MAX_OUTPUT_TOKENS = 500;
/** Not worth starting a repair with less time than this. */
const MIN_REPAIR_MS = 1500;
const DAY_MS = 24 * 3600_000;

/**
 * The judge cannot answer now: no key, no network, no budget. The lines wait and no attempt is
 * used up. `passing`: likely to clear within seconds, so worth asking again soon.
 */
export class JudgeUnavailable extends Error {
  constructor(reason, { passing = false, retryAfterMs = 0 } = {}) {
    super(reason);
    this.passing = passing;
    this.retryAfterMs = retryAfterMs;
  }
}

const isUrgent = (hit) => hit.severity === "urgent";

/**
 * The model's findings plus every phrase rule it did not mention. Silence from the model never
 * removes a rule's alert, so a child (or anyone) talking the model round cannot hide one. The
 * reason comes from a rule only: one that found the same kind of danger in the quoted lines.
 *
 * The model may grade down only a danger it named. An urgent rule of a kind it did not name on
 * that line keeps the finding urgent: "he hits me and I swallowed the pills" is one alert, and
 * the pills must not go unnoticed in it.
 */
export function withRules({ lines, examples, context = [] }, findings) {
  const hitsIn = (from) => from.flatMap((line) => matchRules(line.text).map((hit) => ({ ...hit, lineId: line.id })));
  const hits = hitsIn(lines);
  // Earlier lines count too while their alert is still the rule's own: the model has not graded it.
  const unnamed = [...hits, ...hitsIn(context.filter((line) => line.ungraded))].filter((hit) => isUrgent(hit) &&
    !findings.some((f) => f.category === hit.category && f.lineIds.includes(hit.lineId)));
  const checked = findings.map((given) => {
    const about = hits.filter((hit) => given.lineIds.includes(hit.lineId));
    const same = about.filter((hit) => hit.category === given.category);
    const finding = { ...given, reason: (same.find(isUrgent) ?? same[0])?.reason ?? null };
    if (unnamed.some((hit) => given.lineIds.includes(hit.lineId))) {
      return { ...finding, severity: "urgent", similarTo: null, newDanger: true };
    }
    if (!finding.similarTo) return finding;
    const harmless = matchRules(examples.find((e) => e.id === finding.similarTo).text);
    // A rule sees another kind of danger than the false alarm had, or a graver one: that is new.
    const isNew = (hit) => hit.category !== finding.category || (isUrgent(hit) && !harmless.some(isUrgent));
    return about.some(isNew)
      ? { ...finding, similarTo: null, newDanger: true }
      : finding;
  });
  const missed = hits.filter((hit) => !checked.some((f) => f.lineIds.includes(hit.lineId)));
  return [...checked, ...missed.map(({ category, severity, reason, lineId }) =>
    ({ category, severity, reason, source: "rule", lineIds: [lineId], similarTo: null, newDanger: false }))];
}

export function createJudge(config, log) {
  const calls = [];

  async function request(path, init, signal) {
    if (!config.llmApiKey) throw new JudgeUnavailable("LLM_API_KEY is not set");
    let response;
    try {
      response = await fetch(config.llmBaseUrl + path, {
        ...init, signal, redirect: "error",
        headers: { authorization: `Bearer ${config.llmApiKey}`, "content-type": "application/json" },
      });
      if (response.ok) return await response.json();
    } catch {
      throw new JudgeUnavailable(signal.aborted ? "timeout" : "network", { passing: true });
    }
    await response.body?.cancel().catch(() => {});
    const { status } = response;
    // Our request itself is refused: asking for ever would leave these lines unread in silence.
    if ([400, 413, 422].includes(status)) throw new Error(`http ${status}`);
    const passing = status === 408 || status === 429 || status >= 500;
    const retryAfterMs = Math.min(Number(response.headers.get("retry-after")) || 0, 60) * 1000;
    throw new JudgeUnavailable(status === 402 ? "budget" : `http ${status}`, { passing, retryAfterMs });
  }

  function spendCall() {
    const now = Date.now();
    while (calls.length && calls[0] < now - DAY_MS) calls.shift();
    if (calls.length >= config.llmMaxCallsPerDay) throw new JudgeUnavailable("budget");
    calls.push(now);
  }

  async function judge(batch, outerSignal) {
    const startedAt = performance.now();
    const left = () => config.llmTimeoutMs - (performance.now() - startedAt);
    const signal = AbortSignal.any([outerSignal, AbortSignal.timeout(config.llmTimeoutMs)]);
    const prompt = buildPrompt(batch);
    const { messages, responseFormat, dropped } = prompt;
    const report = {
      model: config.llmModel, promptVersion: PROMPT_VERSION, schemaVersion: SCHEMA_VERSION, lines: batch.lines.length,
      dropped, attempts: 0, inputTokens: 0, cachedTokens: 0, outputTokens: 0, costUsd: 0,
    };
    const done = (status, extra) =>
      log(status === "ok" ? "info" : "warn", "judge call", { ...report, status, ...extra, durationMs: Math.round(performance.now() - startedAt) });

    try {
      for (let conversation = messages; ;) {
        spendCall();
        report.attempts++;
        const answer = await request("/chat/completions", {
          method: "POST",
          body: JSON.stringify({
            model: config.llmModel, messages: conversation, temperature: 0,
            max_tokens: MAX_OUTPUT_TOKENS, response_format: responseFormat,
          }),
        }, signal);
        report.inputTokens += answer?.usage?.prompt_tokens ?? 0;
        report.cachedTokens += answer?.usage?.prompt_tokens_details?.cached_tokens ?? 0;
        report.outputTokens += answer?.usage?.completion_tokens ?? 0;
        report.costUsd += answer?.usage?.cost ?? 0;

        const choice = answer?.choices?.[0];
        const content = choice?.message?.content;
        // Asking again does not change a refusal or a cut-off answer.
        if (choice?.message?.refusal || choice?.finish_reason === "content_filter") throw new Error("refused");
        if (choice?.finish_reason !== "stop") throw new Error("unfinished answer");
        if (typeof content !== "string" || !content) throw new Error("empty answer");
        try {
          const findings = withRules(batch, readAnswer(content, prompt));
          done("ok", { findings: findings.length });
          return findings;
        } catch (error) {
          if (report.attempts > 1 || left() < MIN_REPAIR_MS) throw new Error(`invalid answer: ${error.message}`);
          conversation = [...messages, { role: "assistant", content },
            { role: "user", content: `That answer is not valid: ${error.message}. Answer again with the JSON only.` }];
        }
      }
    } catch (error) {
      done(error instanceof JudgeUnavailable ? "unavailable" : "failed", { reason: error.message });
      throw error;
    }
  }

  /** Is the key accepted? Costs nothing, and says nothing about the budget. */
  judge.check = (signal) => request("/models", {}, AbortSignal.any([signal, AbortSignal.timeout(config.llmTimeoutMs)]));
  return judge;
}
