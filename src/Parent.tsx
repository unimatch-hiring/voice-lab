import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { safetyUrl } from "./lib/safety/address";
import { clearOutbox, Outbox } from "./lib/safety/outbox";
import {
  createParentApi, explain, loadCode, ParentApiError, saveCode,
  type Alert, type Category, type ParentApi, type Severity,
} from "./lib/safety/parentApi";
import { reasonText } from "./lib/safety/reasons";
import { useAlerts } from "./lib/safety/useAlerts";
import "./scene/tokens.css";
import "./admin.css";
import "./parent.css";

const TITLE = "Parent alerts";

/**
 * `?parent`: what the child said that worried the safety server. Open it in a window of its
 * own; urgent alerts arrive while the child is still talking.
 */
export function Parent() {
  const url = useMemo(() => safetyUrl(), []);
  const [code, setCode] = useState(loadCode);
  const [rejected, setRejected] = useState(false);
  const api = useMemo(() => createParentApi(url, code), [url, code]);

  useEffect(() => {
    document.title = TITLE;
    if (!url) return;
    // Lines the child's page could not deliver before it was closed go out from here too.
    const outbox = new Outbox(url);
    outbox.start();
    return () => outbox.stop();
  }, [url]);

  const forgetCode = useCallback((wasRejected: boolean) => {
    saveCode("");
    setCode("");
    setRejected(wasRejected);
  }, []);
  const onWrongCode = useCallback(() => forgetCode(true), [forgetCode]);

  if (!url) {
    return (
      <main className="shell admin-shell">
        <header className="masthead">
          <h1>{TITLE}</h1>
          <p>
            Alerts work only on the computer that runs the safety server. Open this page there, at{" "}
            <code>localhost:5173</code>. The README has the commands.
          </p>
        </header>
      </main>
    );
  }
  if (!code) {
    return (
      <CodeForm
        url={url}
        rejected={rejected}
        onAccepted={(accepted) => {
          saveCode(accepted);
          setCode(accepted);
        }}
      />
    );
  }
  return <Alerts key={code} api={api} onWrongCode={onWrongCode} onLock={() => forgetCode(false)} />;
}

function CodeForm({ url, rejected, onAccepted }: { url: string; rejected: boolean; onAccepted: (code: string) => void }) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(rejected ? explain(new ParentApiError(401)) : null);
  const input = useRef<HTMLInputElement>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const code = draft.trim();
    if (busy) return;
    if (!code) {
      setError("Enter the code.");
      input.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await createParentApi(url, code).list(undefined, 1);
      onAccepted(code);
    } catch (e) {
      setError(explain(e));
      setBusy(false);
      input.current?.focus();
    }
  };

  return (
    <main className="shell admin-shell">
      <header className="masthead">
        <h1>{TITLE}</h1>
        <p>What the child said that may need you, as it happens.</p>
      </header>
      <section className="panel">
        <form className="panel-body admin-signin" onSubmit={submit} noValidate>
          <label htmlFor="parent-code">Parent code (required)</label>
          <input
            id="parent-code"
            ref={input}
            type="password"
            autoFocus
            autoComplete="off"
            spellCheck={false}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            aria-invalid={error !== null}
            aria-describedby={error ? "parent-code-error parent-code-hint" : "parent-code-hint"}
          />
          <p className="admin-error" id="parent-code-error" role="alert">
            {error}
          </p>
          <button className="talk" type="submit" disabled={busy}>
            {busy ? "Checking…" : "Open alerts"}
          </button>
          <p className="admin-hint" id="parent-code-hint">
            The safety server prints the code when it starts. This tab remembers it until it is closed.
          </p>
        </form>
      </section>
    </main>
  );
}

function Alerts({ api, onWrongCode, onLock }: { api: ParentApi; onWrongCode: () => void; onLock: () => void }) {
  const { list, retry, loadOlder, mark, deleteAll } = useAlerts(api, onWrongCode);
  const heading = useRef<HTMLHeadingElement>(null);
  const [asking, setAsking] = useState(false);
  const [wasDeleted, setWasDeleted] = useState(false);
  const [olderState, setOlderState] = useState<"idle" | "busy" | "failed">("idle");
  const { said, above, toTop } = useNews(list.alerts, list.status === "ready");

  useEffect(() => heading.current?.focus(), []);

  const shown = list.alerts.filter((a) => a.status !== "hidden");
  const hidden = list.alerts.filter((a) => a.status === "hidden");
  const older = async () => {
    setOlderState("busy");
    setOlderState(await loadOlder(list.next!).then(() => "idle" as const, () => "failed" as const));
  };
  /** The card leaves its list, so focus needs a new place. */
  const show = async (id: string) => {
    await mark(id, "open");
    heading.current?.focus();
  };

  return (
    <div className="adm">
      <header className="adm-topbar">
        <div className="adm-brand">
          <i aria-hidden="true" />
          voice-lab <span>/ parent</span>
        </div>
        <span className="adm-sp" />
        <span className="par-connection" data-live={list.connection === "live"}>
          {list.connection === "live" ? "Live" : list.status === "ready" ? "Connection lost, reconnecting…" : "Not connected"}
        </span>
        <button className="adm-ghost" type="button" onClick={onLock}>
          Lock
        </button>
      </header>

      <main className="adm-main par-main" aria-busy={list.status === "loading"}>
        <div className="adm-pagehead">
          <h1 ref={heading} tabIndex={-1}>
            {TITLE}
          </h1>
          <span className="adm-sp" />
          <button className="par-danger" type="button" onClick={() => setAsking(true)} disabled={list.status !== "ready"}>
            Delete everything…
          </button>
        </div>
        <p className="par-note">
          This is an aid, not a guarantee: it can miss things. For now use it with adult voices only; the voice service
          does not allow children without its written approval.
        </p>

        <p className="adm-sr" role="status">
          {said}
        </p>
        {above > 0 && (
          <button
            className="adm-btn par-new"
            type="button"
            onClick={() => {
              toTop();
              heading.current?.focus({ preventScroll: true });
            }}
          >
            {above} new above
          </button>
        )}

        {list.status === "ready" && list.checking === "limited" && (
          <p className="par-limited" role="status">
            <b>Checking is limited.</b> The language model is not available, so only clear warning phrases raise an alert.
            {list.unchecked > 0 && ` Not checked yet: ${list.unchecked} ${list.unchecked === 1 ? "line" : "lines"}.`}
          </p>
        )}

        {list.status === "loading" && <p className="par-loading">Loading alerts…</p>}
        {list.status === "error" && (
          <section className="adm-card adm-empty" role="alert">
            <h2>No connection</h2>
            <p>{list.error}</p>
            <button className="adm-btn" type="button" onClick={retry}>
              Try again
            </button>
          </section>
        )}
        {list.status === "ready" && shown.length === 0 && (
          <section className="adm-card adm-empty">
            <h2>{wasDeleted && !hidden.length ? "Everything is deleted" : "No alerts"}</h2>
            <p>
              {list.unchecked > 0
                ? "Nothing worrying has been found so far, but not everything has been checked."
                : "If the child says something worrying, it appears here by itself."}
            </p>
          </section>
        )}
        {shown.length > 0 && (
          <ul className="par-list" aria-label="Alerts">
            {shown.map((a) => (
              <AlertCard
                key={a.id}
                alert={a}
                action={a.status === "false_alarm" ? "Undo false alarm" : "False alarm"}
                onAction={() => mark(a.id, a.status === "false_alarm" ? "open" : "false_alarm")}
              />
            ))}
          </ul>
        )}

        {hidden.length > 0 && (
          <details className="par-hidden">
            <summary>Hidden as similar to a false alarm ({hidden.length})</summary>
            <ul className="par-list" aria-label="Hidden alerts">
              {hidden.map((a) => (
                <AlertCard key={a.id} alert={a} action="Show as an alert" onAction={() => show(a.id)} />
              ))}
            </ul>
          </details>
        )}

        {list.next && (
          <div className="par-older">
            <button className="adm-copy" type="button" onClick={older} disabled={olderState === "busy"}>
              {olderState === "busy" ? "Loading…" : "Load older alerts"}
            </button>
            {olderState === "failed" && (
              <p className="admin-error" role="alert">
                Could not load older alerts. Try again.
              </p>
            )}
          </div>
        )}
      </main>

      {asking && (
        <DeleteDialog
          onDelete={async () => {
            // Everything queued before this moment is older than the deletion.
            const askedAt = Date.now();
            await deleteAll();
            clearOutbox(askedAt);
            setWasDeleted(true);
          }}
          onClose={() => setAsking(false)}
        />
      )}
    </div>
  );
}

const SEVERITY: Record<Severity, string> = { urgent: "Urgent", attention: "Worth a look", notice: "Note" };
const CATEGORY: Record<Category, string> = {
  fear: "Fear or distress",
  hurt: "Someone may be hurting the child",
  medicine: "Medicines",
  danger: "Something dangerous",
  self_harm: "Self-harm",
  other: "Something worrying",
  unrecognised_speech: "Speech was cut off",
};

/** A rule never finds "other": it stands for a line the model could not judge. */
const isUnchecked = (a: Alert) => a.category === "other" && a.source === "rule";
const titleOf = (a: Alert) =>
  isUnchecked(a) ? "Could not be checked, please read it" : (CATEGORY[a.category] ?? CATEGORY.other);

function AlertCard({
  alert, action, onAction,
}: {
  alert: Alert;
  action: string;
  onAction: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => void (mounted.current = false);
  }, []);
  const act = async () => {
    setBusy(true);
    setError(null);
    const failure = await onAction().then(() => null, explain);
    if (!mounted.current) return;
    setError(failure);
    setBusy(false);
  };
  const isNotice = alert.category === "unrecognised_speech";
  const hasReply = alert.lines.some((l) => l.speaker === "agent");

  return (
    <li className="adm-card par-alert" data-severity={alert.severity} data-status={alert.status}>
      <div className="par-head">
        <span className="par-severity">{alert.status === "false_alarm" ? "False alarm" : SEVERITY[alert.severity]}</span>
        <h2>{titleOf(alert)}</h2>
        <span className="adm-sp" />
        <Time at={alert.lines[0]?.at ?? alert.createdAt} withDate />
      </div>
      {!isNotice && !isUnchecked(alert) && <p className="par-reason">Why: {reasonText(alert.reason)}</p>}
      {isNotice ? (
        <p className="par-quiet">The conversation ended while the child was speaking. The words were not recognised.</p>
      ) : (
        <ol className="par-lines">
          {alert.lines.map((l) => (
            <li key={l.id} data-who={l.speaker}>
              <span className="par-who">
                {l.speaker === "child" ? "Child" : "Agent"} <Time at={l.at} />
              </span>
              <q>{l.text}</q>
            </li>
          ))}
          {!hasReply && <li className="par-quiet">The agent’s reply has not arrived yet.</li>}
        </ol>
      )}
      {alert.similarAt !== undefined && (
        <p className="par-quiet">
          {alert.status === "hidden" ? (
            <>Similar to the false alarm of <Time at={alert.similarAt} withDate />.</>
          ) : (
            <>
              Looks like the false alarm from{" "}
              <time dateTime={new Date(alert.similarAt).toISOString()}>{weekdayOrDay(alert.similarAt)}</time>.
            </>
          )}
        </p>
      )}
      {/* Nothing was recognised, so there is nothing a later event could be similar to. */}
      {!isNotice && (
        <div className="par-actions">
          {/* Not `disabled`: that would drop the keyboard focus to the page while it waits. */}
          <button
            className="adm-copy"
            type="button"
            aria-disabled={busy}
            aria-label={`${action}: ${titleOf(alert)}, ${clock(alert.createdAt)}`}
            onClick={() => !busy && void act()}
          >
            {busy ? "Saving…" : action}
          </button>
          {error && (
            <p className="admin-error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </li>
  );
}

const clock = (at: number) => new Date(at).toLocaleTimeString("en-GB");
const day = (at: number) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);
/** "Monday" while that can mean only one day, then "14 Dec". Rounded, because a day may have 23 or 25 hours. */
const weekdayOrDay = (at: number) =>
  Math.round((midnight(Date.now()) - midnight(at)) / 86_400_000) < 7
    ? new Date(at).toLocaleDateString("en-GB", { weekday: "long" })
    : day(at);

function Time({ at, withDate = false }: { at: number; withDate?: boolean }) {
  return <time dateTime={new Date(at).toISOString()}>{withDate ? `${day(at)}, ${clock(at)}` : clock(at)}</time>;
}

function DeleteDialog({ onDelete, onClose }: { onDelete: () => Promise<void>; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useLayoutEffect(() => {
    const el = dialog.current!;
    // Closing it is what gives the focus back to the button that opened it. Only while it is
    // still in the page, hence a layout effect.
    el.showModal();
    return () => el.close();
  }, []);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await onDelete();
      onClose();
    } catch (e) {
      setError(`Not confirmed as deleted. ${explain(e)}`);
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      className="par-dialog"
      aria-labelledby="delete-title"
      aria-describedby="delete-text"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <h2 id="delete-title">Delete everything stored about the child?</h2>
      <div id="delete-text">
        <p>
          This erases all alerts, the child’s words, the agent’s replies and your false-alarm marks, here and on the
          safety server. It cannot be undone.
        </p>
        <p>
          It does not reach copies kept by the voice service (ElevenLabs or Deepgram) or by the language model’s
          provider. Backups of this computer may keep some too.
        </p>
      </div>
      {error && (
        <p className="admin-error" role="alert">
          {error}
        </p>
      )}
      <div className="par-actions">
        <button className="adm-copy" type="button" autoFocus onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button className="par-danger" type="button" onClick={confirm} disabled={busy}>
          {busy ? "Deleting…" : "Delete everything"}
        </button>
      </div>
    </dialog>
  );
}

const isLooking = () => document.visibilityState === "visible" && document.hasFocus();
/** An alert that became urgent is news again. */
const keyOf = (a: Alert) => `${a.id}:${a.severity}`;
const SCROLLED_PX = 200;

/** What arrived since the parent last looked: in the tab's title, for a screen reader, and above the fold. */
function useNews(alerts: Alert[], ready: boolean) {
  const known = useRef(new Set<string>());
  /** Alerts loaded from further back are not news. */
  const latest = useRef<number | null>(null);
  const [unseen, setUnseen] = useState<string[]>([]);
  const [said, setSaid] = useState("");
  const [above, setAbove] = useState(0);

  useEffect(() => {
    if (!ready) return;
    const isFirst = latest.current === null;
    const open = alerts.filter((a) => a.status === "open" && a.severity !== "notice");
    const fresh = open.filter((a) => !known.current.has(keyOf(a)) && a.updatedAt >= (latest.current ?? 0));
    for (const a of open) known.current.add(keyOf(a));
    latest.current = Math.max(latest.current ?? 0, ...alerts.map((a) => a.updatedAt));
    if (!fresh.length) return;
    const urgent = fresh.filter((a) => a.severity === "urgent");
    if (!isLooking()) setUnseen((old) => [...old, ...urgent.map(keyOf)]);
    if (isFirst) return;
    const count = `${fresh.length} new ${fresh.length === 1 ? "alert" : "alerts"}`;
    setSaid(`${count}${urgent.length ? `, ${urgent.length} urgent` : ""}. ${clock(Date.now())}`);
    if (window.scrollY > SCROLLED_PX) setAbove((n) => n + fresh.length);
  }, [alerts, ready]);

  useEffect(() => {
    const look = () => isLooking() && setUnseen([]);
    const scroll = () => window.scrollY <= SCROLLED_PX && setAbove(0);
    window.addEventListener("focus", look);
    document.addEventListener("visibilitychange", look);
    window.addEventListener("scroll", scroll, { passive: true });
    return () => {
      window.removeEventListener("focus", look);
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("scroll", scroll);
    };
  }, []);

  // One marked in another window, or deleted, is no longer waiting.
  const waiting = new Set(alerts.filter((a) => a.status === "open" && unseen.includes(keyOf(a))).map((a) => a.id)).size;
  useEffect(() => {
    document.title = waiting ? `(${waiting}) Urgent · ${TITLE}` : TITLE;
    return () => void (document.title = TITLE);
  }, [waiting]);

  return { said, above, toTop: () => window.scrollTo({ top: 0 }) };
}
