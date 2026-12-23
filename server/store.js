import { randomUUID } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { normalise } from "./rules.js";

const MIGRATIONS = fileURLToPath(new URL("./migrations", import.meta.url));
/** Lines one judge call covers, and the earlier ones it sees as context. */
const BATCH = 20;
const CONTEXT = 12;
/** Keeps one call small; a single longer line still goes whole. */
const BATCH_CHARS = 8000;
const EXAMPLES = 20;
/**
 * Here a wrong match with a false alarm costs too much to hide anything: a similar event stays in
 * the list, only not as urgent. The severity stored is the judged one; `alertOf` lowers it.
 */
const NEVER_HIDDEN = new Set(["self_harm", "hurt", "medicine"]);
const isLowered = (row) => row.status === "open" && row.similar_to !== null && NEVER_HIDDEN.has(row.category);

/**
 * Everything kept about the child, in one SQLite file. All calls are synchronous, so each
 * method is atomic with respect to requests and jobs in this process.
 */
export function openStore({ dataDir, dbBusyTimeoutMs = 5000 }) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const file = path.join(dataDir, "safety.db");
  // Created first so the database and its WAL are readable by this user only.
  closeSync(openSync(file, "a", 0o600));
  const db = new DatabaseSync(file, { timeout: dbBusyTimeoutMs });
  // synchronous=FULL: a line answered with 202 survives a power cut, not only a crash.
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;
    PRAGMA secure_delete=ON; PRAGMA temp_store=MEMORY;`);
  migrate(db);

  const q = (sql) => db.prepare(sql);
  const tx = (fn) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  };

  const sql = {
    meta: q("SELECT value FROM meta WHERE key = ?"),
    setMeta: q("INSERT INTO meta VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value"),
    insert: q(`INSERT INTO lines (id, conversation_id, seq, speaker, kind, text, rev, at, analysed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`),
    revise: q("UPDATE lines SET text = ?, rev = ? WHERE id = ? AND conversation_id = ? AND speaker = 'agent' AND rev < ?"),
    due: q(`SELECT conversation_id AS id, MIN(next_run_at) AS due FROM lines
      WHERE analysed_at IS NULL AND failed_at IS NULL AND next_run_at <= ? GROUP BY conversation_id ORDER BY due LIMIT 100`),
    pending: q(`SELECT id, seq, kind, text, at, attempts FROM lines WHERE conversation_id = ? AND analysed_at IS NULL
      AND failed_at IS NULL AND next_run_at <= ? ORDER BY seq, at LIMIT ${BATCH}`),
    // `ungraded`: in an open alert that only a phrase rule has raised so far.
    context: q(`SELECT id, speaker, kind, text, at, EXISTS (SELECT 1 FROM alert_lines al JOIN alerts a ON a.id = al.alert_id
      WHERE al.line_id = lines.id AND al.role = 'evidence' AND a.status = 'open' AND a.source = 'rule') AS ungraded
      FROM lines WHERE conversation_id = ? AND seq < ?
      ORDER BY seq DESC, at DESC LIMIT ${CONTEXT}`),
    lineText: q("SELECT text FROM lines WHERE id = ?"),
    exists: q("SELECT 1 FROM lines WHERE id = ? AND conversation_id = ?"),
    analysed: q("UPDATE lines SET analysed_at = ? WHERE id = ?"),
    retry: q("UPDATE lines SET attempts = attempts + ?, next_run_at = ? WHERE id = ?"),
    resume: q("UPDATE lines SET next_run_at = 0 WHERE analysed_at IS NULL AND failed_at IS NULL"),
    fail: q("UPDATE lines SET failed_at = ?, attempts = attempts + 1 WHERE id = ?"),
    unchecked: q("SELECT COUNT(*) AS n FROM lines WHERE analysed_at IS NULL"),
    waiting: q("SELECT 1 FROM lines WHERE id = ? AND conversation_id = ? AND analysed_at IS NULL"),
    addAlert: q(`INSERT INTO alerts (id, conversation_id, severity, category, status, similar_to, source, created_at, updated_at, reason)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    // The open one first: that is the one to add to.
    overlapping: q(`SELECT a.* FROM alerts a JOIN alert_lines al ON al.alert_id = a.id
      WHERE al.role = 'evidence' AND al.line_id IN (SELECT value FROM json_each(?)) ORDER BY a.status = 'open' DESC, a.created_at DESC LIMIT 1`),
    dropReply: q("DELETE FROM alert_lines WHERE alert_id = ? AND role = 'reply'"),
    regrade: q("UPDATE alerts SET severity = ?, source = ?, similar_to = ?, reason = ?, updated_at = ? WHERE id = ?"),
    examples: q(`SELECT a.id, a.category, group_concat(l.text, ' / ' ORDER BY l.seq) AS text FROM alerts a
      JOIN alert_lines al ON al.alert_id = a.id AND al.role = 'evidence' JOIN lines l ON l.id = al.line_id
      WHERE a.status = 'false_alarm' AND a.category <> 'unrecognised_speech'
      GROUP BY a.id ORDER BY a.updated_at DESC LIMIT ${EXAMPLES}`),
    isExample: q("SELECT 1 FROM alerts WHERE id = ? AND status = 'false_alarm' AND category = ?"),
    hasExamples: q("SELECT 1 FROM alerts WHERE status = 'false_alarm' AND category = ? LIMIT 1"),
    exampleTexts: q(`SELECT a.id, l.text FROM alerts a JOIN alert_lines al ON al.alert_id = a.id AND al.role = 'evidence'
      JOIN lines l ON l.id = al.line_id WHERE a.status = 'false_alarm' AND a.category = ?`),
    similarTo: q("SELECT id FROM alerts WHERE similar_to = ?"),
    release: q(`UPDATE alerts SET similar_to = NULL, updated_at = ?,
      status = CASE status WHEN 'hidden' THEN 'open' ELSE status END WHERE similar_to = ?`),
    addAlertLine: q("INSERT INTO alert_lines VALUES (?, ?, ?) ON CONFLICT DO NOTHING"),
    alert: q("SELECT * FROM alerts WHERE id = ?"),
    alertLines: q(`SELECT l.id, l.speaker, l.kind, l.text, l.at FROM alert_lines a JOIN lines l ON l.id = a.line_id
      WHERE a.alert_id = ? ORDER BY l.seq, l.at`),
    page: q(`SELECT * FROM alerts WHERE (created_at, id) < (?, ?) ORDER BY created_at DESC, id DESC LIMIT ?`),
    /** Each alert's last quoted line and the reply it has, if any. */
    replies: q(`SELECT a.id, MAX(l.seq) FILTER (WHERE al.role = 'evidence') AS seq,
      MAX(l.id) FILTER (WHERE al.role = 'reply') AS reply FROM alerts a
      JOIN alert_lines al ON al.alert_id = a.id JOIN lines l ON l.id = al.line_id
      WHERE a.conversation_id = ? GROUP BY a.id`),
    nextReply: q("SELECT id FROM lines WHERE conversation_id = ? AND speaker = 'agent' AND seq > ? ORDER BY seq, at LIMIT 1"),
    alertsOfLine: q("SELECT alert_id AS id FROM alert_lines WHERE line_id = ?"),
    touch: q("UPDATE alerts SET updated_at = ? WHERE id = ?"),
    status: q("UPDATE alerts SET status = ?, updated_at = ? WHERE id = ?"),
    purge: q(`DELETE FROM lines WHERE id NOT IN (SELECT line_id FROM alert_lines) AND (at < :hard OR (analysed_at < :soft
      AND conversation_id NOT IN (SELECT conversation_id FROM lines WHERE analysed_at IS NULL)))`),
  };

  /** What the parent is shown. `similarAt`: when the false alarm was, as it may not be on the page's list. */
  const alertOf = (row) => ({
    id: row.id, category: row.category, status: row.status, source: row.source,
    reason: row.reason,
    severity: isLowered(row) && row.severity === "urgent" ? "attention" : row.severity,
    ...(isLowered(row) || row.status === "hidden"
      ? { similarTo: row.similar_to, similarAt: sql.alert.get(row.similar_to).created_at } : {}),
    lines: sql.alertLines.all(row.id).map((line) => ({ ...line })),
    createdAt: row.created_at, updatedAt: row.updated_at,
  });
  const alertById = (id) => {
    const row = sql.alert.get(id);
    return row && alertOf(row);
  };

  function addAlert(conversationId, { severity, category, source, lineIds, reason = null }, now, similarTo = null) {
    const id = randomUUID();
    sql.addAlert.run(id, conversationId, severity, category, similarTo && !NEVER_HIDDEN.has(category) ? "hidden" : "open", similarTo, source, now, now, reason);
    for (const lineId of lineIds) sql.addAlertLine.run(id, lineId, "evidence");
    return id;
  }

  /** Same words as a false alarm of this category. For rules only: the model has its own say. */
  function sameWords(category, lineIds) {
    const said = new Set(lineIds.map((id) => normalise(sql.lineText.get(id).text)));
    return said.size === 1 ? sql.exampleTexts.all(category).find(({ text }) => said.has(normalise(text)))?.id ?? null : null;
  }

  /** The false alarm an open alert still counts as similar to, once this finding has joined it. */
  function stillSimilar(known, { category, source, similarTo }) {
    if (!NEVER_HIDDEN.has(known.category)) return known.similar_to;
    // A rule only repeats what it said before, unless it sees another kind of danger.
    if (source === "rule") return category === known.category ? known.similar_to : null;
    if (!similarTo || category !== known.category || !sql.isExample.get(similarTo, category)) return null;
    // A match may lower a rule's alert. What the model itself found serious, it only raises.
    return known.similar_to || known.source === "rule" ? similarTo : null;
  }

  /**
   * The reason of an open alert once this finding has joined it. It explains the severity shown, so
   * a lesser finding does not replace it, and one without a reason does not remove it.
   */
  function reasonFor(known, { category, severity, reason }) {
    if (!reason || category !== known.category) return known.reason;
    return !known.reason || severity === "urgent" || known.severity !== "urgent" ? reason : known.reason;
  }

  /** Turns one finding into a new alert or a change to the one its lines are already in. */
  function record(conversationId, finding, now) {
    const { category, severity, source, lineIds, newDanger = false } = finding;
    if (!lineIds.length || !lineIds.every((id) => sql.exists.get(id, conversationId))) {
      throw new Error("the judge quoted a line that is not in this conversation");
    }
    const known = sql.overlapping.get(JSON.stringify(lineIds));
    const quoted = new Set(known ? sql.alertLines.all(known.id).map((l) => l.id) : []);
    const isLonger = lineIds.some((id) => !quoted.has(id));

    if (known?.status === "open") {
      // The model may grade a rule's alert down, never close it; its own it only raises.
      const grade = source === "model" && known.source === "rule" ? severity
        : [severity, known.severity].includes("urgent") ? "urgent" : known.severity;
      const similarTo = stillSimilar(known, finding);
      const reason = reasonFor(known, finding);
      if (!isLonger && grade === known.severity && similarTo === known.similar_to && reason === known.reason) return null;
      if (isLonger) sql.dropReply.run(known.id);
      for (const id of lineIds) sql.addAlertLine.run(known.id, id, "evidence");
      sql.regrade.run(grade, source === "model" ? "model" : known.source, similarTo, reason, now, known.id);
      return known.id;
    }
    // The parent has already called exactly these words harmless, or they are already in the hidden list.
    if (known && !isLonger && (known.status === "false_alarm" || !newDanger)) return null;
    const similarTo = newDanger ? null
      : finding.similarTo && sql.isExample.get(finding.similarTo, category) ? finding.similarTo
      : source === "rule" ? sameWords(category, lineIds) : null;
    return addAlert(conversationId, finding, now, similarTo);
  }

  /**
   * The reply is the agent's first line after the last quoted one, whatever the child said in
   * between. Lines may arrive out of order, so an earlier one replaces the reply linked before.
   */
  function linkReplies(conversationId, now) {
    const changed = [];
    for (const { id, seq, reply } of sql.replies.all(conversationId)) {
      const next = sql.nextReply.get(conversationId, seq);
      if (!next || next.id === reply) continue;
      sql.dropReply.run(id);
      sql.addAlertLine.run(id, next.id, "reply");
      sql.touch.run(now, id);
      changed.push(id);
    }
    return changed;
  }

  function checkpoint() {
    if (db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get().busy !== 0) throw new Error("wal checkpoint is busy");
  }
  /** Rewrites the file so that deleted text is not left in free pages or in the WAL. */
  function compact() {
    checkpoint();
    db.exec("VACUUM");
    checkpoint();
    sql.setMeta.run("vacuum_pending", 0);
  }
  if (sql.meta.get("vacuum_pending")?.value) compact();

  return {
    /** { result: "stored" | "known" | "deleted", alerts } - alerts whose quoted lines changed. */
    addLine(line, now = Date.now()) {
      if (line.at <= (sql.meta.get("deleted_at")?.value ?? 0)) return { result: "deleted", alerts: [] };
      return tx(() => {
        const { changes } = sql.insert.run(line.id, line.conversationId, line.seq, line.speaker, line.kind,
          line.text, line.rev, line.at, line.speaker === "child" && line.kind === "speech" ? null : now);
        let changed = [];
        if (changes && line.kind === "unrecognised") {
          // Nothing to judge: the parent is told that something was said and lost.
          changed = [addAlert(line.conversationId,
            { severity: "notice", category: "unrecognised_speech", source: "rule", lineIds: [line.id] }, now)];
        } else if (changes) {
          changed = linkReplies(line.conversationId, now);
        } else if (sql.revise.run(line.text, line.rev, line.id, line.conversationId, line.rev).changes) {
          changed = sql.alertsOfLine.all(line.id).map(({ id }) => id);
          for (const id of changed) sql.touch.run(now, id);
        }
        return { result: changes ? "stored" : "known", alerts: changed.map(alertById) };
      });
    },

    dueConversations: (now = Date.now()) => sql.due.all(now).map(({ id }) => id),

    /** What one judge call gets: the unchecked lines and what was said before them. */
    batch(conversationId, now = Date.now()) {
      const pending = sql.pending.all(conversationId, now);
      if (!pending.length) return null;
      // After two bad answers each line is asked about alone, so one cannot spoil the rest.
      const lines = pending[0].attempts >= 2 ? pending.slice(0, 1) : [];
      let chars = 0;
      for (const line of lines.length ? [] : pending) {
        chars += line.text.length;
        if (lines.length && chars > BATCH_CHARS) break;
        lines.push(line);
      }
      return { conversationId, lines, examples: sql.examples.all(), context: sql.context.all(conversationId, lines[0].seq).reverse() };
    },

    /** Null when the lines were deleted while the judge was thinking: nothing is written then. */
    completeBatch({ conversationId, lines }, found, now = Date.now()) {
      return tx(() => {
        if (!lines.every(({ id }) => sql.exists.get(id, conversationId))) return null;
        const ids = new Set(found.map((finding) => record(conversationId, finding, now)).filter(Boolean));
        for (const { id } of lines) sql.analysed.run(now, id);
        linkReplies(conversationId, now);
        return [...ids].map(alertById);
      });
    },

    /** A phrase rule's alert, unless the line is gone or the judge has already answered. */
    addRuleAlert(conversationId, lineId, { category, severity, reason }, now = Date.now()) {
      return tx(() => {
        if (!sql.waiting.get(lineId, conversationId)) return null;
        const id = record(conversationId, { category, severity, reason, source: "rule", lineIds: [lineId] }, now);
        linkReplies(conversationId, now);
        return id && alertById(id);
      });
    },
    hasFalseAlarms: (category) => Boolean(sql.hasExamples.get(category)),

    /** After a restart nothing waits out a pause set before it: the key or the network may be back. */
    resume: () => void sql.resume.run(),

    retryBatch: (lines, runAt, countAttempt) =>
      tx(() => lines.forEach(({ id }) => sql.retry.run(countAttempt ? 1 : 0, runAt, id))),
    /** The judge could not cope with these. The parent gets to read them instead. */
    failBatch: ({ conversationId, lines }, now = Date.now()) => tx(() => {
      const ids = lines.filter(({ id }) => sql.exists.get(id, conversationId)).map(({ id }) => {
        sql.fail.run(now, id);
        return record(conversationId, { category: "other", severity: "attention", source: "rule", lineIds: [id] }, now);
      });
      return ids.filter(Boolean).map(alertById);
    }),
    uncheckedCount: () => sql.unchecked.get().n,

    listAlerts({ limit = 50, before = null } = {}) {
      const rows = sql.page.all(before?.createdAt ?? Number.MAX_SAFE_INTEGER, before?.id ?? "", limit + 1);
      const alerts = rows.slice(0, limit).map(alertOf);
      return { alerts, more: rows.length > limit };
    },

    /** The alert and, when a false alarm is taken back, those it was hiding or lowering. Empty: no such alert. */
    setStatus(id, status, now = Date.now()) {
      return tx(() => {
        if (!sql.status.run(status, now, id).changes) return [];
        const freed = status === "open" ? sql.similarTo.all(id).map((row) => row.id) : [];
        if (freed.length) sql.release.run(now, id);
        return [id, ...freed].map(alertById);
      });
    },

    /** Only the time of deletion is kept: it is what refuses lines resent later. */
    deleteAll(now = Date.now()) {
      tx(() => {
        db.exec("DELETE FROM alert_lines; UPDATE alerts SET similar_to = NULL; DELETE FROM alerts; DELETE FROM lines;");
        sql.setMeta.run("deleted_at", now);
        sql.setMeta.run("vacuum_pending", 1);
      });
      compact();
    },

    /** The checkpoint runs even with nothing to purge: an earlier one may have failed and left text in the WAL. */
    purge({ checkedMs, uncheckedMs }, now = Date.now()) {
      const { changes } = sql.purge.run({ hard: now - uncheckedMs, soft: now - checkedMs });
      checkpoint();
      return Number(changes);
    },

    close: () => db.close(),
  };
}

function migrate(db) {
  const { user_version: version } = db.prepare("PRAGMA user_version").get();
  const files = readdirSync(MIGRATIONS).filter((f) => /^\d{3}-.*\.sql$/.test(f)).sort();
  for (const name of files) {
    const number = Number(name.slice(0, 3));
    if (number <= version) continue;
    db.exec(`BEGIN IMMEDIATE; ${readFileSync(path.join(MIGRATIONS, name), "utf8")} PRAGMA user_version = ${number}; COMMIT;`);
  }
}
