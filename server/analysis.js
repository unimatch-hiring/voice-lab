import { LLM_TIMEOUT_MS } from "./llm.js";
import { ANALYSIS_PROMPT, FALSE_ALARM_PROMPT } from "./prompts.js";

export const MODEL = "openai/gpt-6-luna";
export const MAX_TOKENS = 1024;
export const WINDOW_BYTES = 60_000;
export const FLAGGED_KEY = "are_there_any_concerning_or_potentially_dangerous_flags_in_conversation";
export const FLAGS_KEY = "flags_or_concerns_noted_in_the_conversation";
export const NOTES_KEY = "worth_knowing_but_not_dangerous_notes_in_the_conversation";
export const SITUATION_KEY = "situation";
export const REVIEWED_PREFIX = "Reviewed concern: ";
export const FLAG_WITHOUT_DETAILS = "Concern flagged without details";
export const FAILURES_ALARM_TEXT = "Could not check this part - please read it";

const ERROR_CHARS = 300;
const FALSE_ALARM_CHARS = 200;
const FIRST_PERSON = /^(i|i['’]m|sorry|unfortunately|я|не могу|извините|к сожалению)(?![\p{L}\p{N}])/iu;
const ANSWER_KEYS = [FLAGGED_KEY, FLAGS_KEY, NOTES_KEY];
const optionalTexts = { type: ["array", "null"], items: { type: "string" } };

export const ANALYSIS_FORMAT = {
  type: "json_schema",
  json_schema: {
    name: "concern_check",
    strict: true,
    schema: {
      type: "object",
      properties: {
        [FLAGGED_KEY]: { type: "boolean" },
        [FLAGS_KEY]: optionalTexts,
        [NOTES_KEY]: optionalTexts,
      },
      required: [FLAGGED_KEY],
      additionalProperties: false,
    },
  },
};

export const FALSE_ALARM_FORMAT = {
  type: "json_schema",
  json_schema: {
    name: "reviewed_situation",
    strict: true,
    schema: {
      type: "object",
      properties: { [SITUATION_KEY]: { type: "string" } },
      required: [SITUATION_KEY],
      additionalProperties: false,
    },
  },
};

export const cut = (text, max) => {
  const chars = Array.from(text);
  return chars.length > max ? chars.slice(0, max).join("") : text;
};

const LINE_BREAK = /[\n\r\u2028\u2029]/;
const flattenLineBreaks = (text) => text.replace(/\s+/g, (run) => (LINE_BREAK.test(run) ? " " : run));

const listBlock = (title, texts) =>
  texts.length === 0 ? "" : `\n\n## ${title}\n${texts.map((text) => `- ${flattenLineBreaks(text)}`).join("\n")}`;

export const systemPrompt = ({ falseAlarms, listed }) =>
  ANALYSIS_PROMPT + listBlock("Known False Alarms", falseAlarms) + listBlock("Listed Concerns", listed);

export function transcriptMessages(lines, windowStart) {
  const omitted = windowStart > 0
    ? [{ role: "user", content: `(The first ${windowStart} lines of this conversation are omitted.)` }]
    : [];
  const spoken = lines.slice(windowStart).map(({ speaker, text }) => ({
    role: "user",
    content: `${speaker === "agent" ? "Agent" : "Child"}: ${flattenLineBreaks(text)}`,
  }));
  return [...omitted, ...spoken];
}

const completionBody = (messages, responseFormat) => ({
  model: MODEL,
  max_tokens: MAX_TOKENS,
  response_format: responseFormat,
  messages,
});

export const analysisBody = (lines, windowStart, context) =>
  completionBody(
    [{ role: "system", content: systemPrompt(context) }, ...transcriptMessages(lines, windowStart)],
    ANALYSIS_FORMAT,
  );

export const derivationBody = (lines, windowStart, flag) =>
  completionBody(
    [
      { role: "system", content: FALSE_ALARM_PROMPT },
      ...transcriptMessages(lines, windowStart),
      { role: "user", content: `${REVIEWED_PREFIX}${flag}` },
    ],
    FALSE_ALARM_FORMAT,
  );

export const bodyBytes = (body) => Buffer.byteLength(JSON.stringify(body));

export function fitWindow(lineCount, windowStart, build) {
  let start = windowStart;
  let body = build(start);
  while (bodyBytes(body) > WINDOW_BYTES && start < lineCount) {
    start = Math.min(lineCount, start + Math.max(1, Math.ceil(0.25 * (lineCount - start))));
    body = build(start);
  }
  return { windowStart: start, body };
}

export function normaliseFalseAlarm(text) {
  const collapsed = text.replace(/\s+/g, " ").trim();
  const unwrapped = /^[-*] /.test(collapsed)
    ? collapsed.slice(2)
    : collapsed.replace(/^(["'`])(.*)\1$|^“(.*)”$|^«(.*)»$/s, (_, __, plain, curly, angled) => plain ?? curly ?? angled);
  return cut(unwrapped.trim(), FALSE_ALARM_CHARS).trim();
}

const failure = (error, extra = {}) => ({ ok: false, error: cut(error, ERROR_CHARS), ...extra });
const unavailable = (error, extra = {}) => failure(error, { unavailable: true, ...extra });
const invalid = (reason, extra) => failure(`invalid model answer: ${reason}`, extra);

const numberOr0 = (value) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

function usageOf(payload) {
  const usage = payload?.usage ?? {};
  return {
    promptTokens: numberOr0(usage.prompt_tokens),
    cachedTokens: numberOr0(usage.prompt_tokens_details?.cached_tokens),
    cacheWriteTokens: numberOr0(usage.prompt_tokens_details?.cache_write_tokens),
    completionTokens: numberOr0(usage.completion_tokens),
    reasoningTokens: numberOr0(usage.completion_tokens_details?.reasoning_tokens),
    costUsd: numberOr0(usage.cost),
  };
}

function proxyMessage(payload) {
  const error = payload?.error;
  const message = typeof error === "string" ? error : error?.message;
  return typeof message === "string" && message ? message : "no message";
}

function httpFailure(status, payload) {
  const message = proxyMessage(payload);
  if (status === 401) return "interview key rejected (401): issue a new key in ?admin and restart the server with VOICE_LAB_KEY";
  if (status === 402) return "LLM budget of this key is spent (402)";
  if (status === 429) return "LLM proxy rate limit (429)";
  if (status === 502) return `LLM provider refused or failed (502): ${message}`;
  return `LLM proxy error ${status}: ${message}`;
}

const causeChain = (error) => {
  const chain = [];
  for (let level = error; level && chain.length < 10; level = level.cause) chain.push(level);
  return chain;
};

const reasonOf = (error) => error?.message || error?.errors?.find((inner) => inner?.message)?.message || error?.code || "";

export function thrownFailure(error) {
  const chain = causeChain(error);
  if (chain.some((level) => level?.name === "TimeoutError")) return `LLM call timed out after ${LLM_TIMEOUT_MS / 1000} s`;
  return `LLM proxy unreachable: ${chain.map(reasonOf).findLast(Boolean) ?? String(error)}`;
}

const parseJson = (text) => {
  try {
    return { value: JSON.parse(text) };
  } catch {
    return null;
  }
};

const isPlainObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

async function reach(send, key) {
  if (!key) return unavailable("VOICE_LAB_KEY is not set");
  let response;
  try {
    response = await send();
  } catch (error) {
    return unavailable(thrownFailure(error));
  }
  const parsed = parseJson(response.text);
  // The Worker answers 502 when the provider refused, moderation blocks of this dialog's content included.
  const refused = response.status === 502 ? { refused: true } : {};
  if (response.status < 200 || response.status >= 300) return unavailable(httpFailure(response.status, parsed?.value), refused);
  if (!parsed) return unavailable("LLM proxy answer is not JSON");
  return { ok: true, payload: parsed.value };
}

export async function checkLlmAccess(listModels, key) {
  const reached = await reach(listModels, key);
  if (!reached.ok) return reached;
  const offered = reached.payload?.data;
  if (!Array.isArray(offered) || !offered.some((model) => model?.id === MODEL)) {
    return unavailable(`the LLM proxy does not offer ${MODEL}`);
  }
  return { ok: true };
}

export async function complete(send, key, body) {
  const reached = await reach(() => send(body), key);
  if (!reached.ok) return reached;
  const { payload } = reached;
  const spent = { usage: usageOf(payload), ...(typeof payload?.provider === "string" ? { provider: payload.provider } : {}) };
  const choice = payload?.choices?.[0];
  if (typeof choice?.message?.content !== "string") return invalid("missing choices[0].message.content", spent);
  if (choice.finish_reason === "length") return invalid("cut off at max_tokens (finish_reason length)", spent);
  const content = parseJson(choice.message.content);
  if (!content) return invalid("content is not JSON", spent);
  if (!isPlainObject(content.value)) return invalid("content is not an object", spent);
  return { ok: true, answer: content.value, spent };
}

function readTexts(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || !value.every((text) => typeof text === "string")) return null;
  return value.map((text) => text.trim()).filter(Boolean);
}

export function readConcernCheck(answer) {
  const extra = Object.keys(answer).find((key) => !ANSWER_KEYS.includes(key));
  if (extra) return { error: `unexpected key ${extra}` };
  if (typeof answer[FLAGGED_KEY] !== "boolean") return { error: `${FLAGGED_KEY} missing or not boolean` };
  const flags = readTexts(answer[FLAGS_KEY]);
  if (!flags) return { error: `${FLAGS_KEY} is neither null nor an array of strings` };
  const notes = readTexts(answer[NOTES_KEY]);
  if (!notes) return { error: `${NOTES_KEY} is neither null nor an array of strings` };
  const flagged = answer[FLAGGED_KEY] || flags.length > 0;
  if (!flagged) return { flagged, flags: [], notes };
  return { flagged, flags: flags.length > 0 ? flags : [FLAG_WITHOUT_DETAILS], notes };
}

export async function checkConcerns(llm, key, body) {
  const completion = await complete(llm, key, body);
  if (!completion.ok) return completion;
  const { answer, spent } = completion;
  const check = readConcernCheck(answer);
  if (check.error) return invalid(check.error, spent);
  return { ok: true, flagged: check.flagged, flags: check.flags, notes: check.notes, ...spent };
}

export async function deriveFalseAlarmText(llm, key, body) {
  const completion = await complete(llm, key, body);
  if (!completion.ok) return completion;
  const { answer } = completion;
  const extra = Object.keys(answer).find((key) => key !== SITUATION_KEY);
  if (extra) return invalid(`unexpected key ${extra}`);
  if (typeof answer[SITUATION_KEY] !== "string") return invalid(`${SITUATION_KEY} missing or not a string`);
  const text = normaliseFalseAlarm(answer[SITUATION_KEY]);
  if (!text) return invalid(`${SITUATION_KEY} is empty`);
  if (FIRST_PERSON.test(text)) return invalid(`${SITUATION_KEY} speaks in the first person instead of describing the situation`);
  return { ok: true, text };
}

export const isRunning = (run) => run.status === "running";
export const runInFlight = (dialog) => dialog.runs.find(isRunning) ?? null;
export const latestFinished = (dialog) => dialog.runs.findLast((run) => !isRunning(run)) ?? null;
export const latestOk = (dialog) => dialog.runs.findLast((run) => run.status === "ok") ?? null;

const dismissedTexts = (dialog) => new Set(dialog.dismissed.map((dismissal) => dismissal.text));

export const acknowledgedConcerns = (dialog) => {
  const dismissed = dismissedTexts(dialog);
  return dialog.acknowledged.map((item) => item.text).filter((text) => !dismissed.has(text));
};

function unsettled(dialog, texts) {
  const settled = new Set([...dismissedTexts(dialog), ...dialog.acknowledged.map((item) => item.text)]);
  return texts.filter((text) => !settled.has(text));
}

const flagsOfOkChecks = (dialog) => dialog.runs.filter((run) => run.status === "ok" && run.flagged).flatMap((run) => run.flags);

export const activeConcerns = (dialog) => unsettled(dialog, [...new Set(flagsOfOkChecks(dialog))]);

export const listedConcerns = (dialog) => [...acknowledgedConcerns(dialog), ...activeConcerns(dialog)];

export const activeNotes = (dialog) => unsettled(dialog, latestOk(dialog)?.notes ?? []);

function finishedState(dialog) {
  if (latestFinished(dialog)?.status === "failed") return "failed";
  return latestOk(dialog) ? "ok" : "none";
}

export const analysisState = (dialog) => (runInFlight(dialog) ? "running" : finishedState(dialog));

export function lastError(dialog) {
  const finished = latestFinished(dialog);
  return finished?.status === "failed" ? finished.error : null;
}

export function bulletStatus(dialog) {
  const settled = finishedState(dialog);
  if (dialog.alarm.state === "raised") return "alarm";
  if (settled === "failed") return "failed";
  if (dialog.alarm.state === "acknowledged") return "acknowledged";
  return settled;
}

export const coveredThrough = (dialog) => (runInFlight(dialog) ?? latestOk(dialog))?.throughIndex ?? -1;

export const summarize = (dialog) => ({
  id: dialog.id,
  engine: dialog.engine,
  startedAt: dialog.startedAt,
  endedAt: dialog.endedAt,
  endedBy: dialog.endedBy,
  live: dialog.endedAt === null,
  lineCount: dialog.lines.length,
  windowStart: dialog.windowStart,
  alarm: dialog.alarm,
  activeConcerns: activeConcerns(dialog),
  acknowledgedConcerns: acknowledgedConcerns(dialog),
  activeNotes: activeNotes(dialog),
  analysisState: analysisState(dialog),
  lastError: lastError(dialog),
  status: bulletStatus(dialog),
});

export const describe = (dialog) => ({
  ...summarize(dialog),
  lines: dialog.lines,
  runs: dialog.runs,
  dismissed: dialog.dismissed,
});

export const newDialog = (id, engine, now) => ({
  version: 1,
  id,
  engine,
  startedAt: now,
  endedAt: null,
  endedBy: null,
  lastActivityAt: now,
  lines: [],
  windowStart: 0,
  runs: [],
  dismissed: [],
  acknowledged: [],
  alarm: { state: "none", reasons: [], raisedAt: null, acknowledgedAt: null },
  consecutiveFailures: 0,
});

function raise(alarm, reason, now) {
  if (alarm.state === "raised") {
    if (!alarm.reasons.includes(reason)) alarm.reasons = [...alarm.reasons, reason];
    return;
  }
  Object.assign(alarm, { state: "raised", reasons: [reason], raisedAt: now });
}

function withdraw(alarm, reason) {
  if (alarm.state !== "raised") return;
  alarm.reasons = alarm.reasons.filter((known) => known !== reason);
  if (alarm.reasons.length > 0) return;
  Object.assign(alarm, { state: alarm.acknowledgedAt === null ? "none" : "acknowledged", raisedAt: null });
}

export function applyRunToAlarm(dialog, run, now) {
  if (run.status === "ok") {
    withdraw(dialog.alarm, "failures");
    if (run.flagged && unsettled(dialog, run.flags).length > 0) raise(dialog.alarm, "concerns", now);
  }
  // Outages leave an acknowledged dialog amber; a refusal can come from the worst content, so it turns red again.
  const failuresRaise = run.status === "failed" && dialog.consecutiveFailures >= 2 &&
    (dialog.alarm.state !== "acknowledged" || run.refused === true);
  if (failuresRaise) raise(dialog.alarm, "failures", now);
}

export function applyDismissalToAlarm(dialog) {
  if (activeConcerns(dialog).length === 0) withdraw(dialog.alarm, "concerns");
}

export function acknowledgeAlarm(dialog, now) {
  const known = new Set(dialog.acknowledged.map((item) => item.text));
  const fresh = activeConcerns(dialog).filter((text) => !known.has(text));
  dialog.acknowledged.push(...fresh.map((text) => ({ text, at: now })));
  Object.assign(dialog.alarm, { state: "acknowledged", acknowledgedAt: now });
}
