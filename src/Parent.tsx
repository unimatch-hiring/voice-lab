import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { safetyApiBase } from "./lib/safety/config";
import {
  createSafetyApi,
  SafetyApiError,
  subscribe,
  type BulletStatus,
  type DialogSummary,
  type FalseAlarm,
  type Health,
  type Line,
  type LlmStatus,
  type Run,
  type SafetyApi,
} from "./lib/safety/api";
import "./scene/tokens.css";
import "./parent.css";

const TITLE = "voice-lab parent";
const NEEDS_SERVER =
  "The parent page needs the local safety server. Run npm run server and npm run dev, then open http://localhost:5173/voice-lab/?parent";
const UNREACHABLE = "Safety server not reachable. Start it with npm run server; this page connects as soon as it is up.";
const DISCONNECTED = "Not connected to the safety server. Reconnecting… New lines and alarms cannot show until it is back.";
const ANALYSIS_OFF = "Analysis is off: the server has no VOICE_LAB_KEY.";
const CHECKS_FAILING = "Checks are not working";
const FAILING_EXPLAINED =
  "Conversations are still recorded. Read them yourself until checks work again; the ones that could not be checked are checked again then.";
const FALLBACK_NOTE = "Saved in the checker's own words, because describing the situation failed. Edit it to describe the situation.";
const HEALTH_RETRY_MS = 2_000;
const DIALOG_ID = /^[0-9a-f-]{36}$/;
const DELETED_NOTICE = "This dialog was deleted.";
const STALE_CONCERN = "This concern was updated by a newer check.";
const STALE_ALARM = "The concerns changed since this page showed them. Read them again, then acknowledge.";
const FAILURES_ALARM = "Could not check this part - please read it";
const CONCERNS_ALARM = "Concerns found in this conversation.";
const WORSE_ALARM = "New or worse concerns since you acknowledged.";
const ACKNOWLEDGED_NOTE = "You will be alerted again only if something new or worse comes up.";
const NOTES_EXPLAINED = "No sign of danger, so no alarm.";

const STATUS_TEXT: Record<BulletStatus, string> = {
  alarm: "Alarm",
  failed: "Check failed",
  acknowledged: "Acknowledged",
  ok: "No concerns",
  none: "Not checked yet",
};

interface OpenDialog {
  id: string;
  lines: Line[];
  runs: Run[];
}

const newestFirst = (a: DialogSummary, b: DialogSummary) => b.startedAt - a.startedAt || a.id.localeCompare(b.id);
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const pad = (value: number) => String(value).padStart(2, "0");
const clock = (at: number) => {
  const time = new Date(at);
  return `${pad(time.getHours())}:${pad(time.getMinutes())}:${pad(time.getSeconds())}`;
};
const startLabel = (summary: DialogSummary) => new Date(summary.startedAt).toLocaleString();
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

function durationLabel({ startedAt, endedAt }: DialogSummary) {
  const minutes = Math.round(((endedAt ?? startedAt) - startedAt) / 60_000);
  return minutes < 1 ? "<1 min" : `${minutes} min`;
}

function latestRunPerLine(runs: Run[]): Map<number, Run> {
  const latest = new Map<number, Run>();
  for (const run of runs) {
    const known = latest.get(run.throughIndex);
    if (!known || run.seq > known.seq) latest.set(run.throughIndex, run);
  }
  return latest;
}

function usePageTitle(title: string) {
  useEffect(() => {
    document.title = title;
  }, [title]);
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="shell parent-shell">
      <header className="masthead">
        <h1>voice-lab parent</h1>
        <p>Every conversation on the main page, checked for concerns after each agent reply.</p>
      </header>
      {children}
    </main>
  );
}

function Message({ text }: { text: string }) {
  usePageTitle(TITLE);
  return (
    <Shell>
      <p className="parent-message" role="status">
        {text}
      </p>
    </Shell>
  );
}

export function Parent() {
  const base = useMemo(() => safetyApiBase(), []);
  return base ? <ParentConsole base={base} /> : <Message text={NEEDS_SERVER} />;
}

function ParentConsole({ base }: { base: string }) {
  const api = useMemo(() => createSafetyApi(base), [base]);
  const [health, setHealth] = useState<Health | null>(null);
  const [unreachable, setUnreachable] = useState(false);

  useEffect(() => {
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const ask = () =>
      api.health().then(
        (answer) => alive && setHealth(answer),
        () => {
          if (!alive) return;
          setUnreachable(true);
          retry = setTimeout(ask, HEALTH_RETRY_MS);
        },
      );
    void ask();
    return () => {
      alive = false;
      clearTimeout(retry);
    };
  }, [api]);

  if (health) return <Dashboard api={api} base={base} initialHealth={health} />;
  return <Message text={unreachable ? UNREACHABLE : "Connecting to the safety server…"} />;
}

function Dashboard({ api, base, initialHealth }: { api: SafetyApi; base: string; initialHealth: Health }) {
  const [health, setHealth] = useState(initialHealth);
  const [connected, setConnected] = useState(true);
  const [dialogs, setDialogs] = useState<DialogSummary[]>([]);
  const [falseAlarms, setFalseAlarms] = useState<FalseAlarm[]>([]);
  const [openId, setOpenId] = useState<string | null>(() => {
    const requested = new URLSearchParams(location.search).get("dialog");
    return requested && DIALOG_ID.test(requested) ? requested : null;
  });
  const [openDialog, setOpenDialog] = useState<OpenDialog | null>(null);
  const [revealOpen, setRevealOpen] = useState(false);
  const statusBar = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const openIdRef = useRef(openId);
  const openDialogRef = useRef(openDialog);

  usePageTitle(`${dialogs.some((d) => d.alarm.state === "raised") ? "(!) " : ""}${TITLE}`);

  useEffect(() => {
    const query = openId ? `?parent&dialog=${encodeURIComponent(openId)}` : "?parent";
    history.replaceState(history.state, "", `${location.pathname}${query}`);
  }, [openId]);

  const showDialog = useCallback((next: OpenDialog | null) => {
    openDialogRef.current = next;
    setOpenDialog(next);
  }, []);

  const updateOpenDialog = useCallback(
    (id: string, change: (dialog: OpenDialog) => OpenDialog) => {
      const current = openDialogRef.current;
      if (current?.id === id) showDialog(change(current));
    },
    [showDialog],
  );

  const upsertSummary = useCallback((summary: DialogSummary) => {
    setDialogs((list) => [...list.filter((d) => d.id !== summary.id), summary].sort(newestFirst));
  }, []);

  const closeDialog = useCallback(
    (message: string | null) => {
      openIdRef.current = null;
      setOpenId(null);
      showDialog(null);
      setNotice(message);
    },
    [showDialog],
  );

  const removeDialogs = useCallback(
    (ids: string[]) => {
      const gone = new Set(ids);
      setDialogs((list) => list.filter((d) => !gone.has(d.id)));
      setSelected((current) => new Set([...current].filter((id) => !gone.has(id))));
      if (openIdRef.current && gone.has(openIdRef.current)) closeDialog(DELETED_NOTICE);
    },
    [closeDialog],
  );

  const loadDialog = useCallback(
    async (id: string) => {
      try {
        const { lines, runs, dismissed: _, ...summary } = await api.dialog(id);
        if (openIdRef.current !== id) return;
        showDialog({ id, lines, runs });
        upsertSummary(summary);
      } catch (e) {
        if (openIdRef.current !== id) return;
        if (e instanceof SafetyApiError && e.status === 404) closeDialog(DELETED_NOTICE);
        else setError(errorText(e));
      }
    },
    [api, closeDialog, showDialog, upsertSummary],
  );

  const refreshAll = useCallback(() => {
    api.health().then(setHealth, () => {});
    api.dialogs().then((list) => setDialogs([...list].sort(newestFirst)), (e) => setError(errorText(e)));
    api.falseAlarms().then(setFalseAlarms, (e) => setError(errorText(e)));
    if (openIdRef.current) void loadDialog(openIdRef.current);
  }, [api, loadDialog]);

  useEffect(() => {
    refreshAll();
    return subscribe(base, {
      open: () => {
        setConnected(true);
        refreshAll();
      },
      disconnected: () => setConnected(false),
      health: setHealth,
      dialog: upsertSummary,
      line: ({ dialogId, line }) =>
        updateOpenDialog(dialogId, (dialog) =>
          dialog.lines.some((known) => known.index === line.index)
            ? dialog
            : { ...dialog, lines: [...dialog.lines, line].sort((a, b) => a.index - b.index) },
        ),
      run: ({ dialogId, run }) =>
        updateOpenDialog(dialogId, (dialog) => ({
          ...dialog,
          runs: [...dialog.runs.filter((known) => known.seq !== run.seq), run].sort((a, b) => a.seq - b.seq),
        })),
      deleted: ({ ids }) => removeDialogs(ids),
      reset: () => {
        setDialogs([]);
        setSelected(new Set());
        setFalseAlarms([]);
        if (openIdRef.current) closeDialog(DELETED_NOTICE);
      },
      falseAlarms: setFalseAlarms,
    });
  }, [base, refreshAll, upsertSummary, loadDialog, updateOpenDialog, removeDialogs, closeDialog]);

  const attempt = async (action: () => Promise<void>) => {
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const open = (id: string) => {
    openIdRef.current = id;
    setOpenId(id);
    setNotice(null);
    setRevealOpen(true);
    showDialog(null);
    void loadDialog(id);
  };

  const deleteSelected = () =>
    attempt(async () => {
      const ids = [...selected];
      if (!window.confirm(`Delete ${ids.length} selected dialog(s)? This cannot be undone.`)) return;
      removeDialogs((await api.deleteDialogs(ids)).deleted);
    });

  const deleteEverything = () =>
    attempt(async () => {
      if (!window.confirm("Delete all dialogs and all known false alarms? This cannot be undone.")) return;
      await api.deleteEverything();
      removeDialogs(dialogs.map((d) => d.id));
      setFalseAlarms([]);
    });

  const toggleSelected = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const openSummary = dialogs.find((d) => d.id === openId) ?? null;

  return (
    <Shell>
      {(!connected || !health.analysis || health.llm.state === "failing") && (
        <div ref={statusBar} className="parent-status">
          {!connected && (
            <p className="parent-banner" role="status">
              {DISCONNECTED}
            </p>
          )}
          {!health.analysis && (
            <p className="parent-banner" role="status">
              {ANALYSIS_OFF}
            </p>
          )}
          {health.llm.state === "failing" && <ChecksFailing api={api} status={health.llm} onHealth={setHealth} />}
        </div>
      )}
      {error && <p className="parent-error">{error}</p>}

      <section className="panel">
        <div className="panel-head">
          <span className="readout">Dialogs</span>
          <span className="spacer" />
          <button type="button" className="parent-action" disabled={selected.size === 0} onClick={deleteSelected}>
            Delete selected
          </button>
          <button type="button" className="parent-action parent-danger" onClick={deleteEverything}>
            Delete everything
          </button>
        </div>
        <div className="panel-body">
          {dialogs.length === 0 ? (
            <p className="hint">No conversations recorded yet. Talk on the main page and they appear here.</p>
          ) : (
            <ul className="parent-dialogs">
              {dialogs.map((summary) => (
                <DialogRow
                  key={summary.id}
                  summary={summary}
                  isOpen={summary.id === openId}
                  isSelected={selected.has(summary.id)}
                  onToggle={() => toggleSelected(summary.id)}
                  onOpen={() => open(summary.id)}
                />
              ))}
            </ul>
          )}
        </div>
      </section>

      {notice && (
        <p className="parent-message" role="status">
          {notice}
        </p>
      )}

      {openSummary && openDialog?.id === openSummary.id && (
        <DialogView
          key={openSummary.id}
          api={api}
          summary={openSummary}
          dialog={openDialog}
          reveal={revealOpen}
          revealBelow={statusBar}
          onSummary={upsertSummary}
          onStale={() => loadDialog(openSummary.id)}
          onDeleted={removeDialogs}
          onError={setError}
        />
      )}

      <FalseAlarmPanel api={api} items={falseAlarms} dialogs={dialogs} onItems={setFalseAlarms} onOpen={open} onError={setError} />
    </Shell>
  );
}

function ChecksFailing({ api, status, onHealth }: { api: SafetyApi; status: LlmStatus; onHealth: (health: Health) => void }) {
  const [trying, setTrying] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const tryAgain = async () => {
    setTrying(true);
    setFailure(null);
    try {
      onHealth(await api.checkLlm());
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      setTrying(false);
    }
  };

  return (
    <div className="parent-banner parent-checks-failing" role="alert" aria-label={CHECKS_FAILING}>
      <strong>{CHECKS_FAILING}</strong>
      <span className="parent-failing-error">{status.error}</span>
      <span className="parent-note">
        Since {new Date(status.since).toLocaleString()}. {FAILING_EXPLAINED}
      </span>
      <button type="button" className="parent-action" disabled={trying} onClick={tryAgain}>
        {trying ? "Trying…" : "Try again"}
      </button>
      {failure && <span className="parent-error">{failure}</span>}
    </div>
  );
}

function StatusBullet({ status }: { status: BulletStatus }) {
  return (
    <span className="parent-bullet" data-status={status}>
      {STATUS_TEXT[status]}
    </span>
  );
}

function DialogRow({
  summary,
  isOpen,
  isSelected,
  onToggle,
  onOpen,
}: {
  summary: DialogSummary;
  isOpen: boolean;
  isSelected: boolean;
  onToggle: () => void;
  onOpen: () => void;
}) {
  const start = startLabel(summary);
  return (
    <li className="parent-row" data-open={isOpen}>
      <input type="checkbox" aria-label={`Select dialog ${start}`} checked={isSelected} onChange={onToggle} />
      <StatusBullet status={summary.status} />
      <span className="parent-start">{start}</span>
      {summary.live ? <span className="parent-live">live</span> : <span className="parent-dim">{durationLabel(summary)}</span>}
      <span className="parent-dim">{plural(summary.lineCount, "line")}</span>
      <span className="parent-dim" data-concerns={summary.activeConcerns.length > 0}>
        {plural(summary.activeConcerns.length, "concern")}
      </span>
      <span className="parent-dim">{summary.activeNotes.length > 0 && plural(summary.activeNotes.length, "note")}</span>
      <button type="button" className="parent-action" onClick={onOpen}>
        Open
      </button>
    </li>
  );
}

function DialogView({
  api,
  summary,
  dialog,
  reveal,
  revealBelow,
  onSummary,
  onStale,
  onDeleted,
  onError,
}: {
  api: SafetyApi;
  summary: DialogSummary;
  dialog: OpenDialog;
  reveal: boolean;
  revealBelow: RefObject<HTMLElement | null>;
  onSummary: (summary: DialogSummary) => void;
  onStale: () => void;
  onDeleted: (ids: string[]) => void;
  onError: (message: string | null) => void;
}) {
  const [marking, setMarking] = useState<Record<string, "saving" | { error: string }>>({});
  const [concernNotice, setConcernNotice] = useState<string | null>(null);
  const section = useRef<HTMLElement>(null);
  const runsByLine = latestRunPerLine(dialog.runs);
  const wasAcknowledged = summary.acknowledgedConcerns.length > 0;

  useEffect(() => {
    const target = section.current;
    if (!reveal || !target) return;
    target.style.scrollMarginTop = `${revealBelow.current?.offsetHeight ?? 0}px`;
    target.scrollIntoView?.({ block: "start", behavior: "smooth" });
  }, [reveal, revealBelow]);

  const act = async (action: () => Promise<void>) => {
    onError(null);
    try {
      await action();
    } catch (e) {
      onError(errorText(e));
    }
  };

  const acknowledge = async () => {
    onError(null);
    setConcernNotice(null);
    try {
      onSummary(await api.acknowledge(summary.id, summary.activeConcerns));
    } catch (e) {
      if (e instanceof SafetyApiError && e.status === 409) {
        setConcernNotice(STALE_ALARM);
        onStale();
        return;
      }
      onError(errorText(e));
    }
  };

  const markFalseAlarm = async (flag: string) => {
    setConcernNotice(null);
    setMarking((current) => ({ ...current, [flag]: "saving" }));
    try {
      onSummary((await api.markFalseAlarm(summary.id, flag)).summary);
      setMarking(({ [flag]: _, ...rest }) => rest);
    } catch (e) {
      if (e instanceof SafetyApiError && e.status === 409) {
        setMarking(({ [flag]: _, ...rest }) => rest);
        setConcernNotice(STALE_CONCERN);
        onStale();
        return;
      }
      setMarking((current) => ({ ...current, [flag]: { error: errorText(e) } }));
    }
  };

  const deleteThis = () =>
    act(async () => {
      if (!window.confirm("Delete this dialog? This cannot be undone.")) return;
      onDeleted((await api.deleteDialog(summary.id)).deleted);
    });

  return (
    <section ref={section} className="panel parent-detail" aria-label="Open dialog">
      <div className="panel-head">
        <span className="readout">Started {startLabel(summary)}</span>
        <span className="spacer" />
        {summary.live ? <span className="parent-live">live</span> : <span>ended ({summary.endedBy})</span>}
      </div>
      <div className="panel-body">
        {summary.alarm.state === "raised" && (
          <div className="parent-alarm" role="alert">
            <strong>Alarm</strong>
            {summary.alarm.reasons.includes("concerns") && <span>{wasAcknowledged ? WORSE_ALARM : CONCERNS_ALARM}</span>}
            {summary.alarm.reasons.includes("failures") && <span>{FAILURES_ALARM}</span>}
            <button type="button" className="parent-action" onClick={acknowledge}>
              Acknowledge
            </button>
          </div>
        )}
        {summary.alarm.state === "acknowledged" && (
          <p className="parent-acknowledged">
            <span>Acknowledged</span>
            <span className="parent-note">{ACKNOWLEDGED_NOTE}</span>
          </p>
        )}
        {summary.analysisState === "failed" && (
          <p className="parent-warn">
            <span>Last check failed: {summary.lastError}</span>
            <button type="button" className="parent-action" onClick={() => act(async () => onSummary(await api.recheck(summary.id)))}>
              Re-check now
            </button>
          </p>
        )}
        {summary.windowStart > 0 && (
          <p className="parent-note">
            Early part not re-checked (first {summary.windowStart} lines omitted from analysis)
          </p>
        )}

        <div className="parent-concerns">
          <h2>Current concerns</h2>
          {concernNotice && <p className="parent-note">{concernNotice}</p>}
          <ConcernList flags={summary.activeConcerns} empty="None right now." marking={marking} onFalseAlarm={markFalseAlarm} />
        </div>

        {summary.activeNotes.length > 0 && (
          <div className="parent-concerns" data-kind="notes">
            <h2>Worth knowing</h2>
            <p className="parent-note">{NOTES_EXPLAINED}</p>
            <ConcernList flags={summary.activeNotes} empty="" marking={marking} onFalseAlarm={markFalseAlarm} />
          </div>
        )}

        {wasAcknowledged && (
          <div className="parent-concerns" data-kind="acknowledged">
            <h2>Acknowledged concerns</h2>
            <ConcernList flags={summary.acknowledgedConcerns} empty="" marking={marking} onFalseAlarm={markFalseAlarm} />
          </div>
        )}

        <ol className="parent-transcript" aria-label="Transcript">
          {dialog.lines.map((line) => {
            const run = runsByLine.get(line.index);
            return [
              <li key={`line-${line.index}`} className="parent-line" data-speaker={line.speaker}>
                <span className="parent-who">{line.speaker === "child" ? "Child" : "Agent"}</span>
                <time className="parent-time">{clock(line.at)}</time>
                <span className="parent-text">{line.text}</span>
              </li>,
              run && <RunResult key={`run-${run.seq}`} run={run} />,
            ];
          })}
        </ol>

        <button type="button" className="parent-action parent-danger parent-delete-one" onClick={deleteThis}>
          Delete this dialog
        </button>
      </div>
    </section>
  );
}

function ConcernList({
  flags,
  empty,
  marking,
  onFalseAlarm,
}: {
  flags: string[];
  empty: string;
  marking: Record<string, "saving" | { error: string }>;
  onFalseAlarm: (flag: string) => void;
}) {
  if (flags.length === 0) return <p className="hint">{empty}</p>;
  return (
    <ul>
      {flags.map((flag) => {
        const state = marking[flag];
        return (
          <li key={flag}>
            <span className="parent-flag">{flag}</span>
            <button type="button" className="parent-action" disabled={state === "saving"} onClick={() => onFalseAlarm(flag)}>
              {state === "saving" ? "Saving…" : "False alarm"}
            </button>
            {typeof state === "object" && <span className="parent-error">{state.error}</span>}
          </li>
        );
      })}
    </ul>
  );
}

function RunResult({ run }: { run: Run }) {
  if (run.status === "running") {
    return (
      <li className="parent-run" data-run="running">
        Checking…
      </li>
    );
  }
  if (run.status === "superseded") {
    return (
      <li className="parent-run" data-run="superseded">
        Superseded: checked again with your latest decision
      </li>
    );
  }
  if (run.status === "failed") {
    return (
      <li className="parent-run" data-run="failed">
        Check failed: {run.error}
      </li>
    );
  }
  const notes = run.notes ?? [];
  return (
    <li className="parent-run" data-run={run.flagged ? "flagged" : "ok"}>
      {run.flagged ? (
        <ul>
          {(run.flags ?? []).map((flag) => (
            <li key={flag}>{flag}</li>
          ))}
        </ul>
      ) : (run.listedCount ?? run.acknowledgedCount ?? 0) > 0 ? (
        "No new concerns"
      ) : (
        "No concerns"
      )}
      {notes.length > 0 && (
        <div className="parent-run-notes">
          <span>Worth knowing</span>
          <ul>
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}

function FalseAlarmOrigin({
  item,
  dialogs,
  onOpen,
}: {
  item: FalseAlarm;
  dialogs: DialogSummary[];
  onOpen: (id: string) => void;
}) {
  const marked = new Date(item.createdAt).toLocaleString();
  const source = dialogs.find((dialog) => dialog.id === item.source.dialogId);
  if (!source) return <span className="parent-note">Marked {marked} in a dialog that was deleted</span>;
  return (
    <span className="parent-note">
      Marked {marked} in the dialog started {startLabel(source)}{" "}
      <button type="button" className="parent-link" onClick={() => onOpen(source.id)}>
        Open dialog
      </button>
    </span>
  );
}

function FalseAlarmPanel({
  api,
  items,
  dialogs,
  onItems,
  onOpen,
  onError,
}: {
  api: SafetyApi;
  items: FalseAlarm[];
  dialogs: DialogSummary[];
  onItems: (items: FalseAlarm[]) => void;
  onOpen: (id: string) => void;
  onError: (message: string | null) => void;
}) {
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);

  const act = async (action: () => Promise<void>) => {
    onError(null);
    try {
      await action();
    } catch (e) {
      onError(errorText(e));
    }
  };

  const save = () =>
    act(async () => {
      if (!editing) return;
      const updated = await api.editFalseAlarm(editing.id, editing.text);
      onItems(items.map((item) => (item.id === updated.id ? updated : item)));
      setEditing(null);
    });

  const remove = (id: string) =>
    act(async () => {
      await api.removeFalseAlarm(id);
      onItems(items.filter((item) => item.id !== id));
    });

  return (
    <section className="panel">
      <div className="panel-head">
        <span className="readout">Known false alarms</span>
      </div>
      <div className="panel-body">
        {items.length === 0 ? (
          <p className="hint">None yet. Mark a concern as a false alarm and the checker stops flagging that situation.</p>
        ) : (
          <ul className="parent-false-alarms">
            {items.map((item) =>
              editing?.id === item.id ? (
                <li key={item.id}>
                  <input
                    aria-label="False alarm text"
                    value={editing.text}
                    onChange={(e) => setEditing({ id: item.id, text: e.target.value })}
                  />
                  <button type="button" className="parent-action" disabled={!editing.text.trim()} onClick={save}>
                    Save
                  </button>
                  <button type="button" className="parent-action" onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                </li>
              ) : (
                <li key={item.id}>
                  <div className="parent-false-alarm">
                    <span className="parent-text">{item.text}</span>
                    {item.derivedBy === "fallback" && <span className="parent-note">{FALLBACK_NOTE}</span>}
                    <FalseAlarmOrigin item={item} dialogs={dialogs} onOpen={onOpen} />
                  </div>
                  <button type="button" className="parent-action" onClick={() => setEditing({ id: item.id, text: item.text })}>
                    Edit
                  </button>
                  <button type="button" className="parent-action parent-danger" onClick={() => remove(item.id)}>
                    Remove
                  </button>
                </li>
              ),
            )}
          </ul>
        )}
      </div>
    </section>
  );
}
