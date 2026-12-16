import { randomBytes, randomUUID } from "node:crypto";
import {
  acknowledgeAlarm,
  acknowledgedConcerns,
  activeConcerns,
  activeNotes,
  analysisBody,
  applyDismissalToAlarm,
  applyRunToAlarm,
  bodyBytes,
  FLAG_WITHOUT_DETAILS,
  checkConcerns,
  checkLlmAccess,
  coveredThrough,
  cut,
  derivationBody,
  deriveFalseAlarmText,
  describe,
  fitWindow,
  latestFinished,
  latestOk,
  listedConcerns,
  newDialog,
  normaliseFalseAlarm,
  summarize,
  systemPrompt,
} from "./analysis.js";
import { DIALOG_ID } from "./store.js";

export const INACTIVITY_MS = 600_000;
export const RETRY_MS = 5_000;
const LINE_CHARS = 4_000;
const ENGINES = ["elevenlabs", "deepgram"];
const SPEAKERS = ["child", "agent"];
const CLIENT_ENDINGS = ["user", "agent", "error", "pagehide"];
const AUTOMATIC_RETRIES = new Set(["retry", "recovery"]);
const NO_KEY = "VOICE_LAB_KEY is not set";

export class Refusal extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const refuse = (status, message) => {
  throw new Refusal(status, message);
};

const newestFirst = (a, b) => b.startedAt - a.startedAt || a.id.localeCompare(b.id);
const isTextList = (value) => Array.isArray(value) && value.every((text) => typeof text === "string");
const lastCheckFailed = (dialog) => latestFinished(dialog)?.status === "failed";

export function createDialogs({ store, llm, key, publish, now = Date.now, log = console }) {
  const inactivityTimers = new Map();
  const retryTimers = new Map();
  const flights = new Map();
  const pendingTriggers = new Map();
  const markingFlags = new Set();
  let llmStatus = key ? { state: "unknown", error: null, since: now() } : { state: "off", error: NO_KEY, since: now() };
  let recovery = null;
  let recoverAgain = false;
  let closed = false;

  const inBackground = (promise) =>
    promise.catch((error) => log.error("safety server: background task failed", error));

  const clearTimer = (timers, id) => {
    clearTimeout(timers.get(id));
    timers.delete(id);
  };

  const forget = (id) => {
    clearTimer(inactivityTimers, id);
    clearTimer(retryTimers, id);
    pendingTriggers.delete(id);
  };

  const existing = (id) => store.dialog(id) ?? refuse(404, "dialog not found");
  const isCurrent = (dialog) => !closed && store.holds(dialog);
  const contextOf = (dialog) => ({
    falseAlarms: store.falseAlarms().map((falseAlarm) => falseAlarm.text),
    listed: listedConcerns(dialog),
  });
  const runEvent = (dialog, run) => ["run", { dialogId: dialog.id, run }];

  async function commit(dialog, events = []) {
    if (!isCurrent(dialog) || !(await store.saveDialog(dialog)) || !isCurrent(dialog)) return false;
    for (const [name, data] of events) publish(name, data);
    publish("dialog", summarize(dialog));
    return true;
  }

  function armInactivity(dialog) {
    clearTimer(inactivityTimers, dialog.id);
    const remaining = dialog.lastActivityAt + INACTIVITY_MS - now();
    if (remaining <= 0) {
      inBackground(endDialog(dialog, "timeout"));
      return;
    }
    inactivityTimers.set(dialog.id, setTimeout(() => {
      inactivityTimers.delete(dialog.id);
      if (isCurrent(dialog) && dialog.endedAt === null) inBackground(endDialog(dialog, "timeout"));
    }, remaining));
  }

  async function endDialog(dialog, endedBy) {
    dialog.endedAt = now();
    dialog.endedBy = endedBy;
    clearTimer(inactivityTimers, dialog.id);
    await commit(dialog);
    if (dialog.lines.length - 1 > coveredThrough(dialog)) trigger(dialog, "dialog-end");
  }

  function trigger(dialog, kind) {
    if (flights.has(dialog.id)) {
      pendingTriggers.set(dialog.id, kind);
      return;
    }
    flights.set(dialog.id, inBackground(runAnalysis(dialog, kind).finally(() => {
      flights.delete(dialog.id);
      const next = pendingTriggers.get(dialog.id);
      pendingTriggers.delete(dialog.id);
      if (next && isCurrent(dialog)) trigger(dialog, next);
    })));
  }

  const health = () => ({ ok: true, analysis: Boolean(key), llm: llmStatus });

  function noteLlm(outcome) {
    if (!key || closed) return;
    const error = outcome.unavailable ? outcome.error : null;
    const state = error ? "failing" : "ok";
    if (state === llmStatus.state && error === llmStatus.error) return;
    llmStatus = { state, error, since: state === llmStatus.state ? llmStatus.since : now() };
    if (error) log.warn(`safety server: checks are failing: ${error}`);
    else log.log("safety server: checks are working");
    publish("health", health());
    if (!error) recheckFailed();
  }

  function recheckFailed() {
    recoverAgain = recovery !== null;
    recovery ??= inBackground(recheckEachFailed()).finally(() => {
      recovery = null;
    });
  }

  async function recheckEachFailed() {
    do {
      recoverAgain = false;
      for (const dialog of store.allDialogs().filter(lastCheckFailed).sort(newestFirst)) {
        if (closed || llmStatus.state !== "ok") return;
        if (!isCurrent(dialog) || flights.has(dialog.id) || !lastCheckFailed(dialog)) continue;
        trigger(dialog, "recovery");
        await flights.get(dialog.id);
      }
    } while (recoverAgain);
  }

  const followUp = (dialog, kind) => pendingTriggers.set(dialog.id, pendingTriggers.get(dialog.id) ?? kind);

  async function runAnalysis(dialog, kind) {
    const context = contextOf(dialog);
    const { windowStart, body } = fitWindow(dialog.lines.length, dialog.windowStart, (start) =>
      analysisBody(dialog.lines, start, context));
    dialog.windowStart = windowStart;
    const run = {
      seq: (dialog.runs.at(-1)?.seq ?? 0) + 1,
      trigger: kind,
      status: "running",
      startedAt: now(),
      finishedAt: null,
      fromIndex: windowStart,
      throughIndex: dialog.lines.length - 1,
      falseAlarmCount: context.falseAlarms.length,
      acknowledgedCount: acknowledgedConcerns(dialog).length,
      listedCount: context.listed.length,
      requestBytes: bodyBytes(body),
    };
    dialog.runs.push(run);
    if (!(await commit(dialog, [runEvent(dialog, run)]))) return;

    const outcome = await checkConcerns(llm.complete, key, body);
    // Recovering a dialog whose content the provider refuses must not mark the whole service down.
    if (kind !== "recovery" || !outcome.refused) noteLlm(outcome);
    if (!isCurrent(dialog)) return;

    const { ok, error, refused, flagged, notes, usage, provider } = outcome;
    // One text per check: settling one detail-less concern by its text must not settle a later one.
    const flags = outcome.flags?.map((flag) => (flag === FLAG_WITHOUT_DETAILS ? `${flag} (check ${run.seq})` : flag));
    const outdated = ok && systemPrompt(contextOf(dialog)) !== systemPrompt(context);
    const status = outdated ? "superseded" : ok ? "ok" : "failed";
    Object.assign(run, ok ? { status, flagged, flags, notes } : { status, error, ...(refused && { refused }) }, { finishedAt: now() });
    if (usage) run.usage = usage;
    if (provider) run.provider = provider;
    dialog.consecutiveFailures = ok ? 0 : dialog.consecutiveFailures + 1;
    if (outdated) followUp(dialog, kind);
    else applyRunToAlarm(dialog, run, now());
    if (!ok && !AUTOMATIC_RETRIES.has(kind)) scheduleRetry(dialog, run);
    await commit(dialog, [runEvent(dialog, run)]);
  }

  function scheduleRetry(dialog, failedRun) {
    clearTimer(retryTimers, dialog.id);
    retryTimers.set(dialog.id, setTimeout(() => {
      retryTimers.delete(dialog.id);
      if (isCurrent(dialog) && !flights.has(dialog.id) && latestFinished(dialog) === failedRun) trigger(dialog, "retry");
    }, RETRY_MS));
  }

  function supersedeRunsAfter(dialog, seenSeq) {
    const outdated = dialog.runs.filter((run) => run.status === "ok" && run.seq > seenSeq);
    for (const run of outdated) run.status = "superseded";
    return outdated;
  }

  async function restore() {
    const restartedAt = now();
    for (const dialog of store.allDialogs()) {
      const interrupted = dialog.runs.filter((run) => run.status === "running");
      for (const run of interrupted) {
        Object.assign(run, { status: "failed", error: "interrupted by server restart", finishedAt: restartedAt });
      }
      if (interrupted.length > 0) await store.saveDialog(dialog);
      if (dialog.endedAt === null) armInactivity(dialog);
    }
  }

  async function deriveFalseAlarm(dialog, flag) {
    const { windowStart, body } = fitWindow(dialog.lines.length, dialog.windowStart, (start) =>
      derivationBody(dialog.lines, start, flag));
    const derived = await deriveFalseAlarmText(llm.complete, key, body);
    noteLlm(derived);
    if (derived.ok) return { text: derived.text, derivedBy: "llm", windowStart };
    log.warn(`safety server: false-alarm derivation fell back to the flag text: ${derived.error}`);
    return { text: normaliseFalseAlarm(flag), derivedBy: "fallback", windowStart };
  }

  const publishFalseAlarms = () => publish("false-alarms", { falseAlarms: store.falseAlarms() });

  function falseAlarmIndex(id) {
    const index = store.falseAlarms().findIndex((falseAlarm) => falseAlarm.id === id);
    return index >= 0 ? index : refuse(404, "false alarm not found");
  }

  async function deleteDialogs(ids) {
    const removed = [...new Set(ids)].filter((id) => typeof id === "string" && DIALOG_ID.test(id) && store.dialog(id));
    for (const id of removed) forget(id);
    await Promise.all(removed.map((id) => store.deleteDialog(id)));
    if (removed.length > 0) publish("deleted", { ids: removed });
    return removed;
  }

  return {
    restore,
    health,

    async checkLlm() {
      noteLlm(await checkLlmAccess(llm.listModels, key));
      return health();
    },

    list: () => store.allDialogs().sort(newestFirst).map(summarize),

    detail: (id) => describe(existing(id)),

    async create(engine) {
      if (!ENGINES.includes(engine)) refuse(400, "engine must be elevenlabs or deepgram");
      const dialog = newDialog(randomUUID(), engine, now());
      await store.addDialog(dialog);
      armInactivity(dialog);
      publish("dialog", summarize(dialog));
      return { id: dialog.id, startedAt: dialog.startedAt };
    },

    async addLine(id, { speaker, text }) {
      if (!SPEAKERS.includes(speaker)) refuse(400, "speaker must be child or agent");
      if (typeof text !== "string") refuse(400, "text must be a string");
      const clean = cut(text.trim(), LINE_CHARS);
      if (!clean) refuse(400, "text is empty");
      const dialog = existing(id);
      if (dialog.endedAt !== null) refuse(409, "dialog ended");
      const line = { index: dialog.lines.length, speaker, text: clean, at: now() };
      dialog.lines.push(line);
      dialog.lastActivityAt = line.at;
      armInactivity(dialog);
      await commit(dialog, [["line", { dialogId: id, line }]]);
      if (speaker === "agent") trigger(dialog, "agent-turn");
      return { index: line.index };
    },

    async end(id, endedBy) {
      if (!CLIENT_ENDINGS.includes(endedBy)) refuse(400, "endedBy must be user, agent, error or pagehide");
      const dialog = existing(id);
      if (dialog.endedAt === null) await endDialog(dialog, endedBy);
      return summarize(dialog);
    },

    async acknowledge(id, seen) {
      if (!isTextList(seen)) refuse(400, "concerns must list the concern texts the parent saw");
      const dialog = existing(id);
      if (dialog.alarm.state !== "raised") refuse(409, "alarm is not raised");
      if (activeConcerns(dialog).some((text) => !seen.includes(text))) refuse(409, "a newer check changed the concerns");
      acknowledgeAlarm(dialog, now());
      await commit(dialog);
      return summarize(dialog);
    },

    recheck(id) {
      const dialog = existing(id);
      trigger(dialog, "manual");
      return summarize(dialog);
    },

    async markFalseAlarm(id, flag) {
      if (typeof flag !== "string") refuse(400, "flag must be a string");
      const dialog = existing(id);
      const markable = [...activeConcerns(dialog), ...acknowledgedConcerns(dialog), ...activeNotes(dialog)];
      if (!markable.includes(flag)) refuse(409, "flag is not one of the current concerns, acknowledged concerns or notes");
      const marking = `${id}\n${flag}`;
      if (markingFlags.has(marking)) refuse(409, "this flag is already being marked");
      markingFlags.add(marking);
      const seenSeq = latestOk(dialog)?.seq ?? 0;
      try {
        const derived = await deriveFalseAlarm(dialog, flag);
        if (!isCurrent(dialog)) refuse(404, "dialog not found");
        const at = now();
        const falseAlarm = {
          id: randomBytes(8).toString("hex"),
          text: derived.text,
          createdAt: at,
          updatedAt: at,
          derivedBy: derived.derivedBy,
          source: { dialogId: id, flag },
        };
        const listSaved = store.replaceFalseAlarms([...store.falseAlarms(), falseAlarm]);
        const outdated = supersedeRunsAfter(dialog, seenSeq);
        dialog.windowStart = Math.max(dialog.windowStart, derived.windowStart);
        dialog.dismissed.push({ text: flag, falseAlarmId: falseAlarm.id, at });
        applyDismissalToAlarm(dialog);
        await listSaved;
        publishFalseAlarms();
        await commit(dialog, outdated.map((run) => runEvent(dialog, run)));
        if (outdated.length > 0) trigger(dialog, outdated.at(-1).trigger);
        return { falseAlarm, summary: summarize(dialog) };
      } finally {
        markingFlags.delete(marking);
      }
    },

    falseAlarms: () => store.falseAlarms(),

    async editFalseAlarm(id, text) {
      if (typeof text !== "string") refuse(400, "text must be a string");
      const clean = normaliseFalseAlarm(text);
      if (!clean) refuse(400, "text is empty");
      const index = falseAlarmIndex(id);
      const updated = { ...store.falseAlarms()[index], text: clean, updatedAt: now() };
      await store.replaceFalseAlarms(store.falseAlarms().with(index, updated));
      publishFalseAlarms();
      return updated;
    },

    async removeFalseAlarm(id) {
      const index = falseAlarmIndex(id);
      await store.replaceFalseAlarms(store.falseAlarms().toSpliced(index, 1));
      publishFalseAlarms();
      return { deleted: id };
    },

    async deleteDialog(id) {
      existing(id);
      return { deleted: await deleteDialogs([id]) };
    },

    async deleteDialogs(ids) {
      if (!Array.isArray(ids)) refuse(400, "ids must be an array");
      return { deleted: await deleteDialogs(ids) };
    },

    async wipe() {
      for (const dialog of store.allDialogs()) forget(dialog.id);
      const deleted = await store.wipe();
      publish("reset", {});
      publishFalseAlarms();
      return { deleted };
    },

    close() {
      closed = true;
      for (const timers of [inactivityTimers, retryTimers]) {
        for (const timer of timers.values()) clearTimeout(timer);
        timers.clear();
      }
    },
  };
}
