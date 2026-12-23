import { JudgeUnavailable } from "./judge.js";
import { matchRules } from "./rules.js";

const POLL_MS = 1000;
const PURGE_MS = 3600_000;
const MAX_BACKOFF_MS = 60_000;
/** While the judge is away for a passing reason; then every JUDGE_RETRY_MS. */
const PASSING_MS = [2_000, 5_000, 15_000];

/**
 * Runs the judge over unchecked lines, one call at a time per conversation. The queue is the
 * database itself, so a restart picks up where the last process stopped.
 */
export function createJobs({ store, judge, config, log, onAlerts, onChecking }) {
  const running = new Map();
  let deletion = new AbortController();
  let checking = "limited";
  let timers = [];
  let stopped = true;
  let outages = 0;
  const waiting = new Map();

  function setChecking(next) {
    if (next === checking) return;
    checking = next;
    onChecking(next);
  }

  /**
   * Phrase rules answer before the model does. Where the parent has called something in the same
   * category harmless, the model gets a moment to recognise it, or the alert would flash up and vanish.
   */
  function screen(conversationId, line) {
    const publish = (hit) => {
      const alert = store.addRuleAlert(conversationId, line.id, hit);
      if (alert) onAlerts([alert]);
    };
    const later = [];
    for (const hit of matchRules(line.text)) {
      if (store.hasFalseAlarms(hit.category)) later.push(hit);
      else publish(hit);
    }
    if (!later.length || waiting.has(line.id)) return;
    waiting.set(line.id, setTimeout(() => {
      waiting.delete(line.id);
      try {
        later.forEach(publish);
      } catch (error) {
        log("error", "rule alert failed", { conversationId, error: error.message });
      }
    }, config.ruleWaitMs));
  }

  function stopWaiting() {
    waiting.forEach(clearTimeout);
    waiting.clear();
  }

  async function check() {
    // After a failed call only a successful one proves that judging works: the budget may be gone.
    const isIdle = () => !stopped && !outages && !running.size;
    if (!isIdle() || !judge.check) return;
    let next = "full";
    try {
      await judge.check(deletion.signal);
    } catch {
      next = "limited";
    }
    if (isIdle()) setChecking(next);
  }

  async function run(conversationId) {
    const batch = store.batch(conversationId);
    if (!batch) return;
    // Again for lines left from before a restart; harmless for the rest.
    for (const line of batch.lines) screen(conversationId, line);
    const signal = AbortSignal.any([deletion.signal, AbortSignal.timeout(config.jobTimeoutMs)]);
    const deleted = deletion.signal;
    try {
      // Raced, so a judge that ignores the signal cannot hold a worker.
      const aborted = new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(new Error("the judge was stopped")), { once: true }));
      const found = await Promise.race([judge(batch, signal), aborted]);
      const alerts = store.completeBatch(batch, found);
      outages = 0;
      setChecking("full");
      if (alerts?.length) onAlerts(alerts);
    } catch (error) {
      if (deleted.aborted) return;
      if (error instanceof JudgeUnavailable) {
        const pause = Math.min(config.judgeRetryMs, (error.passing && PASSING_MS[outages]) || Infinity);
        outages++;
        store.retryBatch(batch.lines, Date.now() + Math.max(pause, error.retryAfterMs ?? 0), false);
        setChecking("limited");
        return;
      }
      const attempt = Math.max(...batch.lines.map((l) => l.attempts)) + 1;
      const fields = { conversationId, lines: batch.lines.length, attempt, error: error.message };
      if (attempt >= config.jobMaxAttempts) {
        const alerts = store.failBatch(batch);
        if (alerts.length) onAlerts(alerts);
        log("error", "job failed", fields);
      } else {
        const backoff = Math.min(MAX_BACKOFF_MS, config.jobBackoffMs * 2 ** (attempt - 1));
        store.retryBatch(batch.lines, Date.now() + Math.round(backoff * (0.5 + Math.random() / 2)), true);
        log("warn", "job will be retried", fields);
      }
    }
  }

  function wake() {
    if (stopped) return;
    try {
      for (const id of store.dueConversations()) {
        if (running.size >= config.jobConcurrency) return;
        if (running.has(id)) continue;
        const job = run(id)
          .catch((error) => log("error", "job runner error", { conversationId: id, error: error.message }))
          .finally(() => {
            running.delete(id);
            setImmediate(wake);
          });
        running.set(id, job);
      }
    } catch (error) {
      log("error", "job queue error", { error: error.message });
    }
  }

  function purge() {
    try {
      const lines = store.purge({ checkedMs: config.retentionCheckedMs, uncheckedMs: config.retentionUncheckedMs });
      if (lines) log("info", "old lines purged", { lines });
    } catch (error) {
      log("error", "purge failed", { error: error.message });
    }
  }

  return {
    get checking() {
      return checking;
    },
    /** A new child line is on disk. Rules look at it now, even while the model is busy with earlier ones. */
    accept(line) {
      try {
        if (line.speaker === "child" && line.kind === "speech") screen(line.conversationId, line);
      } catch (error) {
        log("error", "rule check failed", { conversationId: line.conversationId, error: error.message });
      }
      wake();
    },
    start() {
      stopped = false;
      store.resume();
      purge();
      timers = [setInterval(wake, POLL_MS), setInterval(purge, PURGE_MS), setInterval(check, config.judgeRetryMs)];
      wake();
      void check();
    },
    /** Before a deletion: what the judge is reading now must not come back as an alert. */
    abortAll() {
      stopWaiting();
      deletion.abort();
      deletion = new AbortController();
    },
    /** Unfinished lines simply stay unchecked in the database. */
    async stop() {
      stopped = true;
      timers.forEach(clearInterval);
      stopWaiting();
      await Promise.allSettled(running.values());
    },
  };
}
