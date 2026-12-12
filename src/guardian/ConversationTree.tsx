import { useEffect, useMemo, useState, type MouseEvent } from "react";
import type {
  Branch,
  BranchReason,
  Conversation,
  ConversationNode,
  DeletionMark,
  Id,
  PinReason,
  SentimentLabel,
  Target,
} from "../../server/contract";
import type { ReanalyzeResponse } from "./guardianApi";
import { readStoredKey } from "../lib/analyst/elevenAnalyst";

export interface DeleteResult {
  deleted: number;
  rules: string[];
}

export interface ConversationTreeProps {
  conversation: Conversation;
  /** Marks each newly selected target with the flag, then deletes everything marked. */
  onDelete: (targets: Target[], repeatable: boolean) => Promise<DeleteResult>;
  /** Clears a selection that is already a mark on the server. */
  onUnmark: (markId: Id) => Promise<unknown> | void;
  /** Asks the kid's voice agent batch by batch, then replays the conversation; resolves with the rebuilt conversation and the run. */
  onReanalyse?: (progress: (batch: number, total: number) => void) => Promise<ReanalyzeResponse>;
  /** The voice-lab key this browser holds; injected so tests need no IndexedDB. */
  readKey?: () => Promise<string>;
}

const REASON: Record<BranchReason, string> = { root: "Start", "topic-shift": "New topic", "sentiment-shift": "Mood change" };
const PIN: Record<PinReason, string> = { recent: "recent", "strong-sentiment": "strong feeling", repeated: "repeated", profile: "from profile" };
const HUES = 6;
const CONTROLS = "a, button, input, label, select, textarea, summary";

export const branchTitle = (b: Branch | undefined) =>
  !b ? "Unknown topic" : b.title?.trim() || (b.topics.length ? b.topics.join(" · ") : "Start");

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const moodOf = (score: number): SentimentLabel => (score > 0.15 ? "positive" : score < -0.15 ? "negative" : "neutral");
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const day = (t: number) => new Date(t).toLocaleDateString([], { day: "numeric", month: "short" });
export const stamp = (t: number) => new Date(t).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
const span = (a: number, b: number) => (clock(a) === clock(b) ? clock(a) : `${clock(a)}–${clock(b)}`);
// Code points, not UTF-16 units, so Cyrillic is safe and an emoji is never cut in half.
const cut = (s: string, n: number) => {
  const cps = Array.from(s);
  return cps.length > n ? `${cps.slice(0, n).join("").trimEnd()}…` : s;
};
const keyOf = (t: Target) => (t.type === "node" ? `node:${t.nodeId}` : `branch:${t.branchId}`);
const targetOf = (k: string): Target =>
  k.startsWith("node:") ? { type: "node", nodeId: k.slice(5) } : { type: "branch", branchId: k.slice(7) };

interface Shift { kind: "new-branch" | "return"; toBranchId: Id; why?: string }

/** From node.shift; conversations recorded before it existed get shifts from the branch changes. */
function shiftsOf(nodes: ConversationNode[], branches: Map<Id, Branch>): Shift[] {
  const out: Shift[] = [];
  const recorded = nodes.some((n) => n.shift);
  nodes.forEach((n, i) => {
    const prev = nodes[i - 1];
    if (n.shift) out.push({ kind: n.shift.kind, toBranchId: n.shift.toBranchId, why: n.shift.why });
    else if (!recorded && prev && prev.branchId !== n.branchId)
      out.push({ kind: branches.get(n.branchId)?.forkNodeId === prev.id ? "new-branch" : "return", toBranchId: n.branchId });
  });
  return out;
}

interface Topic {
  branch: Branch;
  nodes: ConversationNode[];
  start: number;
  mood: SentimentLabel;
  returns: number;
  why?: string;
}

export function ConversationTree({ conversation: c, onDelete, onUnmark, onReanalyse, readKey = readStoredKey }: ConversationTreeProps) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [avoid, setAvoid] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DeleteResult | null>(null);
  const [openId, setOpenId] = useState<Id | null>(null);
  // Narrow screens show the list or the detail, never both; wide screens ignore this.
  const [narrow, setNarrow] = useState<"list" | "detail">("list");
  const [reanalysing, setReanalysing] = useState(false);
  const [batch, setBatch] = useState<{ n: number; of: number } | null>(null);
  const [reResult, setReResult] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    void readKey().then((k) => alive && setHasKey(Boolean(k)));
    return () => {
      alive = false;
    };
  }, [readKey]);

  const view = useMemo(() => {
    const byId = new Map(c.branches.map((b) => [b.id, b]));
    const nodes = [...c.nodes].sort((a, b) => a.at - b.at);
    const children = new Map<Id, Branch[]>();
    const roots: Branch[] = [];
    for (const b of c.branches) {
      if (b.parentBranchId === null || !byId.has(b.parentBranchId)) roots.push(b);
      else children.set(b.parentBranchId, [...(children.get(b.parentBranchId) ?? []), b]);
    }
    const shifts = shiftsOf(nodes, byId);
    const topics: Topic[] = c.branches
      .map((branch) => {
        const ns = nodes.filter((n) => n.branchId === branch.id);
        const avg = ns.length ? ns.reduce((s, n) => s + n.sentiment.score, 0) / ns.length : 0;
        const into = shifts.filter((s) => s.toBranchId === branch.id);
        return {
          branch,
          nodes: ns,
          start: ns[0]?.at ?? branch.createdAt,
          mood: moodOf(avg),
          returns: into.filter((s) => s.kind === "return").length,
          why: into.find((s) => s.kind === "new-branch")?.why,
        };
      })
      .sort((a, b) => a.start - b.start);
    const hue = new Map(topics.map((t, i) => [t.branch.id, i % HUES]));
    const marks = new Map<string, DeletionMark>(c.marks.map((m) => [keyOf(m.target), m]));
    const kidNodes = nodes.filter((n) => n.speaker === "kid");
    return { byId, nodes, children, roots, topics, hue, marks, kidTotal: kidNodes.length, kidAi: kidNodes.filter((n) => n.analyzedBy === "ai").length };
  }, [c]);

  // A selected (or earlier marked) branch takes its descendant branches and their messages with it.
  const isOn = (k: string) => picked.has(k) || view.marks.has(k);
  const covered = new Set<Id>();
  const walk = (b: Branch, on: boolean) => {
    const self = on || isOn(`branch:${b.id}`);
    if (self) covered.add(b.id);
    for (const ch of view.children.get(b.id) ?? []) walk(ch, self);
  };
  view.roots.forEach((r) => walk(r, false));
  const nodeOn = (n: ConversationNode) => covered.has(n.branchId) || isOn(`node:${n.id}`);
  const count = view.nodes.filter(nodeOn).length;
  const anything = count > 0 || c.marks.length > 0;

  const fallback = view.byId.has(c.currentBranchId) ? c.currentBranchId : view.topics[view.topics.length - 1]?.branch.id;
  const open = view.topics.find((t) => t.branch.id === (openId && view.byId.has(openId) ? openId : fallback));

  function toggle(t: Target) {
    const k = keyOf(t);
    const m = view.marks.get(k);
    setReResult(null);
    if (m) return void onUnmark(m.id);
    setResult(null);
    setPicked((p) => {
      const next = new Set(p);
      if (!next.delete(k)) next.add(k);
      return next;
    });
  }

  async function clear() {
    setReResult(null);
    setPicked(new Set());
    setConfirming(false);
    // One at a time: each answer is the whole conversation, so parallel calls would race.
    for (const m of c.marks) await onUnmark(m.id);
  }

  async function confirm() {
    const targets = [...picked]
      .filter((k) => !view.marks.has(k))
      .map(targetOf)
      .filter((t) =>
        t.type === "node"
          ? !covered.has(view.nodes.find((n) => n.id === t.nodeId)?.branchId ?? "")
          : !covered.has(view.byId.get(t.branchId)?.parentBranchId ?? ""),
      );
    setBusy(true);
    setError(null);
    setReResult(null);
    try {
      setResult(await onDelete(targets, avoid));
      setPicked(new Set());
      setConfirming(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete");
    } finally {
      setBusy(false);
    }
  }

  async function reanalyse() {
    if (!onReanalyse) return;
    setReanalysing(true);
    setReResult(null);
    setBatch(null);
    try {
      const r = await onReanalyse((n, of) => setBatch({ n, of }));
      const kidNodes = r.conversation.nodes.filter((n) => n.speaker === "kid");
      const used = r.ai?.used ?? kidNodes.filter((n) => n.analyzedBy === "ai").length;
      const total = r.ai?.total ?? kidNodes.length;
      const reason = r.ai?.error ? ` — ${r.ai.error}` : "";
      setAiError(r.ai?.error ?? null);
      const how = used === total
        ? "Topics by the kid's voice agent"
        : used === 0
          ? `Keyword guesses: the voice agent did not answer${reason}`
          : `the kid's voice agent on ${used} of ${plural(total, "kid message")}${reason}`;
      setReResult(`${plural(r.conversation.branches.length, "topic")} · ${how}`);
    } catch (e) {
      setReResult(e instanceof Error ? `Re-analysis failed: ${e.message}` : "Re-analysis failed");
    } finally {
      setReanalysing(false);
      setBatch(null);
    }
  }

  function topicRow(t: Topic, i: number) {
    const b = t.branch;
    const prev = view.topics[i - 1];
    const firstKid = t.nodes.find((n) => n.speaker === "kid") ?? t.nodes[0];
    const line = b.compacted?.summary || (firstKid ? firstKid.text : "");
    const marked = t.nodes.some(nodeOn) || covered.has(b.id);
    return (
      <li key={b.id}>
        <button
          type="button"
          data-testid={`topic-${b.id}`}
          className="topic-row"
          data-hue={view.hue.get(b.id)}
          aria-current={open?.branch.id === b.id ? "true" : undefined}
          onClick={() => {
            setOpenId(b.id);
            setNarrow("detail");
          }}
        >
          <span className="topic-time">
            {(!prev || day(prev.start) !== day(t.start)) && <span className="topic-day">{day(t.start)}</span>}
            {clock(t.start)}
          </span>
          <span className="topic-main">
            <span className="topic-title">{branchTitle(b)}</span>
            {line && <span className="topic-line">{cut(line, 80)}</span>}
            <span className="topic-meta">
              <span className="tree-dot" data-sentiment={t.mood} role="img" aria-label={`mood ${t.mood}`} />
              <span>{plural(t.nodes.length, "message")}</span>
              {b.id === c.currentBranchId && <span className="conv-chip" data-tone="now">now</span>}
              {t.returns > 0 && <span className="conv-chip">came back ×{t.returns}</span>}
              {marked && <span className="conv-chip" data-tone="marked">marked</span>}
              {!t.nodes.some((n) => n.analyzedBy === "ai") && <span className="conv-chip" data-tone="dim" title="Topic and title guessed from keywords, not by the kid's voice agent">keywords</span>}
            </span>
          </span>
        </button>
      </li>
    );
  }

  function message(n: ConversationNode) {
    const locked = covered.has(n.branchId);
    const on = nodeOn(n);
    const rowClick = (e: MouseEvent<HTMLLIElement>) => {
      if (locked || busy || (e.target as HTMLElement).closest(CONTROLS)) return;
      toggle({ type: "node", nodeId: n.id });
    };
    return (
      <li
        key={n.id}
        data-testid={`node-${n.id}`}
        className="msg"
        data-speaker={n.speaker}
        data-on={on || undefined}
        data-locked={locked || undefined}
        data-forgotten={n.forgottenByKid ? "true" : undefined}
        onClick={rowClick}
      >
        <input
          type="checkbox"
          aria-label={`Select message: ${cut(n.text, 40)}`}
          title={locked ? "Selected with the whole topic" : undefined}
          checked={on}
          disabled={locked || busy}
          onChange={() => toggle({ type: "node", nodeId: n.id })}
        />
        <div className="msg-body">
          <div className="msg-meta">
            <span className="msg-speaker">{n.speaker}</span>
            <time dateTime={new Date(n.at).toISOString()} title={stamp(n.at)}>{clock(n.at)}</time>
            <span className="tree-dot" data-sentiment={n.sentiment.label} role="img" aria-label={`mood ${n.sentiment.label}`} />
            {n.analyzedBy && (
              <span className="msg-by" data-by={n.analyzedBy} title={n.analyzedBy === "ai" ? "Labelled by the kid's voice agent" : "Analysed by keyword rules"}>
                {n.analyzedBy === "ai" ? "AI" : "rules"}
              </span>
            )}
          </div>
          <p className="msg-text">{n.text}</p>
          {(n.forgetRequest || n.forgottenByKid) && (
            <div className="chips">
              {n.forgetRequest && (
                <span className="badge badge-forget">
                  {n.forgetRequest.length ? `asked to forget: ${n.forgetRequest.join(", ")}` : "asked to forget that"}
                </span>
              )}
              {n.forgottenByKid && <span className="badge badge-dim">forgotten by the kid</span>}
            </div>
          )}
        </div>
      </li>
    );
  }

  function detail(t: Topic) {
    const b = t.branch;
    const whole = covered.has(b.id);
    const locked = b.parentBranchId !== null && covered.has(b.parentBranchId);
    const subs = view.children.get(b.id)?.length ?? 0;
    return (
      <div className="conv-detail" data-hue={view.hue.get(b.id)} aria-label={`Topic ${branchTitle(b)}`} role="region">
        <button type="button" className="guardian-chip conv-back" onClick={() => setNarrow("list")}>← All topics</button>
        <header className="detail-head">
          <h4 className="detail-title">{branchTitle(b)}</h4>
          <div className="msg-meta">
            <span>{t.nodes.length ? span(t.start, t.nodes[t.nodes.length - 1].at) : clock(t.start)}</span>
            <span className="conv-chip" data-reason={b.reason}>{REASON[b.reason]}</span>
            {b.compacted && <span className="conv-chip" data-tone="dim">compacted</span>}
          </div>
          {t.why && <p className="detail-why">{t.why}</p>}
          {b.topics.length > 0 && <div className="chips">{b.topics.map((x) => <span key={x} className="conv-chip">{x}</span>)}</div>}
          {b.compacted?.summary && <p className="detail-summary">{b.compacted.summary}</p>}
          <label className="guardian-check">
            <input type="checkbox" checked={whole} disabled={locked || busy} onChange={() => toggle({ type: "branch", branchId: b.id })} />
            Select whole topic
          </label>
          {subs > 0 && <span className="hint">Also takes the {plural(subs, "topic")} that branched from it.</span>}
        </header>
        {t.nodes.length === 0 ? <p className="hint">No messages in this topic.</p> : <ol className="msgs">{t.nodes.map(message)}</ol>}
      </div>
    );
  }

  const total = view.nodes.length;
  return (
    <section aria-label="Conversation" className="conv">
      <header className="conv-head">
        <span className="readout">Conversation</span>
        <span className="conv-when">started {stamp(c.createdAt)} · updated {stamp(c.updatedAt)}</span>
        <span className="conv-when">{plural(total, "message")} · {plural(view.topics.length, "topic")}</span>
        <span className="spacer" />
        {onReanalyse && (
          <button type="button" className="guardian-chip" disabled={reanalysing || busy} onClick={() => void reanalyse()}>
            Re-analyse conversation
          </button>
        )}
        {(reanalysing || reResult) && (
          <span className="conv-when conv-reresult" role="status">{reanalysing
            ? batch
              ? `Re-analysing… batch ${batch.n} of ${batch.of} (the kid's voice agent reads the messages)`
              : "Re-analysing…"
            : reResult}</span>
        )}
      </header>

      {view.kidTotal > 0 &&
        (view.kidAi === view.kidTotal ? (
          <p className="conv-ai" data-on="true">Topics by the kid's voice agent</p>
        ) : view.kidAi > 0 ? (
          <p className="conv-ai" data-on="partial">The kid's voice agent on {view.kidAi} of {view.kidTotal} messages</p>
        ) : (
          <div className="conv-ai-off" role="note">
            <strong>Keyword guesses: the voice agent did not answer{aiError ? ` — ${aiError}` : ""}</strong>
            {hasKey === false && (
              <span>
                This browser has no voice-lab key. Open the <a href={location.pathname}>main page</a>, paste your key there,
                then come back and press Re-analyse.
              </span>
            )}
          </div>
        ))}

      {total === 0 ? (
        <p className="hint">No messages yet.</p>
      ) : (
        <div className="conv-md" data-view={narrow}>
          <div className="conv-topics">
            <ol className="topics" aria-label="Topics">{view.topics.map(topicRow)}</ol>
            <details className="conv-memory">
              <summary className="guardian-sub">What the agent remembers</summary>
              {c.summary.text ? <p>{c.summary.text}</p> : <p className="hint">Nothing summarised yet: the agent still sees every message word for word.</p>}
              {c.summary.foldedNodeIds.length > 0 && <p className="hint">{plural(c.summary.foldedNodeIds.length, "older message")} folded into this summary.</p>}
              {c.summary.pinned.length > 0 && (
                <ul className="chips">
                  {c.summary.pinned.map((p) => (
                    <li key={p.topic} className="conv-chip">{p.topic} <small>{PIN[p.reason]}</small></li>
                  ))}
                </ul>
              )}
            </details>
          </div>
          {open && detail(open)}
        </div>
      )}

      {result && (
        <div role="status" className="conv-result">
          Deleted {plural(result.deleted, "message")}
          {result.rules.length > 0 && <> · {plural(result.rules.length, "new rule")} for the agent</>}
          {result.rules.length > 0 && <ul>{result.rules.map((t) => <li key={t}>{t}</li>)}</ul>}
        </div>
      )}

      {anything && (
        <div className="conv-bar" role="region" aria-label="Selection">
          {confirming ? (
            <>
              <p className="conv-bar-text">Delete {plural(count, "message")} for good? The kid's agent will no longer remember them.</p>
              <button type="button" className="conv-danger" disabled={busy} onClick={() => void confirm()}>Delete</button>
              <button type="button" className="guardian-chip" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
            </>
          ) : (
            <>
              <strong className="conv-bar-text">{plural(count, "message")} selected</strong>
              <label className="guardian-check">
                <input type="checkbox" checked={avoid} onChange={(e) => setAvoid(e.target.checked)} />
                Also ask the agent to avoid these topics from now on
              </label>
              <span className="hint">Adds a rule to the kid's instructions.</span>
              <span className="spacer" />
              <button type="button" className="conv-danger" onClick={() => setConfirming(true)}>Delete selected</button>
              <button type="button" className="guardian-chip" onClick={() => void clear()}>Clear selection</button>
            </>
          )}
          {error && <p role="alert" className="guardian-error">{error}</p>}
        </div>
      )}
    </section>
  );
}
