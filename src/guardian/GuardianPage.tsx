import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Conversation, Id, KidLanguage, KidView, Target } from "../../server/contract";
import { AboutKid, LanguageSelect, list } from "./AboutKid";
import { ConversationTree, stamp, type DeleteResult } from "./ConversationTree";
import { createGuardianApi, type GuardianApi } from "./guardianApi";
import { agentFromStoredKey, createElevenAnalyst, type ElevenAnalyst } from "../lib/analyst/elevenAnalyst";
import "../scene/tokens.css";
import "./guardian.css";

const TOKEN_KEY = "guardian.token";
const QUICK = { user: "test", password: "test" };

type Run = <T>(fn: () => Promise<T>) => Promise<T | undefined>;

export function GuardianPage({ api: injected }: { api?: GuardianApi } = {}) {
  const [token, setToken] = useState(() => sessionStorage.getItem(TOKEN_KEY));
  const api = useMemo(
    () => injected ?? createGuardianApi({ getToken: () => sessionStorage.getItem(TOKEN_KEY) }),
    [injected],
  );
  const [kids, setKids] = useState<KidView[]>([]);
  const [error, setError] = useState<string | null>(null);
  // One text-only session of the kid's voice agent reads the batches of a re-analysis, in order.
  const analyst = useMemo(() => createElevenAnalyst({ getAgent: agentFromStoredKey, voiceFallback: true }), []);
  useEffect(() => () => void analyst.close(), [analyst]);

  const run: Run = useCallback(async (fn) => {
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
      return undefined;
    }
  }, []);

  const [quickError, setQuickError] = useState<string | null>(null);
  const quickTried = useRef(false);
  useEffect(() => {
    // The ref keeps StrictMode's second mount from signing in twice.
    if (token || quickTried.current || !new URLSearchParams(location.search).has("quick")) return;
    quickTried.current = true;
    api.signin(QUICK.user, QUICK.password).then(
      (r) => signedIn(r.token),
      (e) => setQuickError(e instanceof Error ? e.message : "Quick login failed"),
    );
  }, [token, api]);

  useEffect(() => {
    if (!token) return;
    void run(async () => setKids((await api.listKids()).kids));
  }, [token, api, run]);

  function signedIn(t: string) {
    sessionStorage.setItem(TOKEN_KEY, t);
    setToken(t);
  }
  function signOut() {
    sessionStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setKids([]);
  }

  if (!token) return <SignIn api={api} onToken={signedIn} initialError={quickError} />;
  return (
    <main className="shell guardian-shell">
      <header className="masthead">
        <h1>Guardian</h1>
        <button type="button" className="guardian-chip" onClick={signOut}>Sign out</button>
      </header>
      {error && <p role="alert" className="guardian-error">{error}</p>}
      {kids.length === 0 && <p className="hint">No kids yet. Add one below.</p>}
      {kids.map((k) => (
        <KidCard
          key={k.id}
          kid={k}
          api={api}
          analyst={analyst}
          run={run}
          onChange={(nk) => setKids((ks) => ks.map((x) => (x.id === nk.id ? nk : x)))}
        />
      ))}
      <CreateKid api={api} run={run} onCreated={(k) => setKids((ks) => [...ks, k])} />
    </main>
  );
}

function SignIn({ api, onToken, initialError }: { api: GuardianApi; onToken: (t: string) => void; initialError: string | null }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(() => new URLSearchParams(location.search).has("signup"));
  async function go(mode: "signin" | "signup", user = email, pass = password) {
    setError(null);
    try {
      const r = await (mode === "signin" ? api.signin : api.signup)(user, pass);
      onToken(r.token);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    }
  }
  const shown = error ?? initialError;
  return (
    <main className="shell guardian-shell">
      <header className="masthead">
        <h1>{creating ? "Create a parent account" : "Guardian sign in"}</h1>
      </header>
      <section className="panel">
        <div className="panel-head"><span className="readout">Sign in</span></div>
        <div className="panel-body guardian-form">
      <label>
        Email or username
        <input aria-label="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      {shown && <p role="alert" className="guardian-error">{shown}</p>}
      <div className="guardian-actions">
      <button type="button" className={creating ? "guardian-chip" : "talk"} onClick={() => void go("signin")}>Sign in</button>
      <button type="button" className={creating ? "talk" : "guardian-chip"} onClick={() => void go("signup")}>Sign up</button>
      <button type="button" className="guardian-chip" onClick={() => setCreating(!creating)}>{creating ? "Log in" : "Create account"}</button>
      <button type="button" className="guardian-chip" onClick={() => void go("signin", QUICK.user, QUICK.password)}>
        Quick login (test / test)
      </button>
      </div>
        </div>
      </section>
    </main>
  );
}

const EMPTY = { name: "", age: "", language: "" as "" | KidLanguage, notes: "", likes: "", dislikes: "", sensitive: "", mood: "", pw: "" };

function CreateKid({ api, run, onCreated }: { api: GuardianApi; run: Run; onCreated: (k: KidView) => void }) {
  const [f, setF] = useState(EMPTY);
  const [formError, setFormError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  async function submit() {
    const age = Number(f.age);
    if (!f.name.trim()) return setFormError("Name is required");
    if (!Number.isInteger(age) || age < 6 || age > 12) return setFormError("Age must be between 6 and 12");
    setFormError(null);
    const r = await run(() =>
      api.createKid({
        profile: {
          name: f.name.trim(),
          age,
          ...(f.language ? { language: f.language } : {}),
          notes: f.notes || undefined,
          sentiment: {
            likes: list(f.likes),
            dislikes: list(f.dislikes),
            sensitiveTopics: list(f.sensitive),
            moodNotes: f.mood || undefined,
          },
        },
        linkPassword: f.pw || undefined,
      }),
    );
    if (r) {
      onCreated(r.kid);
      setF(EMPTY);
    }
  }
  return (
    <section aria-label="Create kid" className="panel">
      <div className="panel-head"><h2 className="readout">Add a child</h2></div>
      <div className="panel-body guardian-form guardian-create-grid">
        <label>Name<input value={f.name} onChange={set("name")} /></label>
        <label>Age (6-12)<input type="number" min={6} max={12} value={f.age} onChange={set("age")} /></label>
        <LanguageSelect value={f.language} onChange={(v) => setF({ ...f, language: v })} />
        <label>Link password<input type="password" value={f.pw} onChange={set("pw")} /></label>
        <label>Likes (comma separated)<input value={f.likes} onChange={set("likes")} /></label>
        <label>Dislikes (comma separated)<input value={f.dislikes} onChange={set("dislikes")} /></label>
        <label>Sensitive topics (comma separated)<input value={f.sensitive} onChange={set("sensitive")} /></label>
        <label>Mood notes<input value={f.mood} onChange={set("mood")} /></label>
        <label className="guardian-wide">Notes<textarea value={f.notes} onChange={set("notes")} /></label>
        {formError && <p role="alert" className="guardian-error guardian-wide">{formError}</p>}
        <div className="guardian-actions guardian-wide"><button type="button" className="talk" onClick={() => void submit()}>Create kid</button></div>
      </div>
    </section>
  );
}

const byNewest = (a: Conversation, b: Conversation) => b.updatedAt - a.updatedAt;

function KidCard({ kid, api, analyst, run, onChange }: { kid: KidView; api: GuardianApi; analyst: ElevenAnalyst; run: Run; onChange: (k: KidView) => void }) {
  const link = `${location.origin}${location.pathname}?kid=${kid.linkToken}`;
  const [pw, setPw] = useState("");
  const [instructions, setInstructions] = useState<string | null>(null);
  const [convs, setConvs] = useState<Conversation[] | null>(null);
  const [convError, setConvError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setConvError(null);
    try {
      setConvs((await api.conversations(kid.id)).conversations);
    } catch (e) {
      setConvError(e instanceof Error ? e.message : "Could not load the conversations");
    }
  }, [api, kid.id]);
  useEffect(() => {
    void load();
  }, [load]);

  const replace = (c: Conversation) => setConvs((cs) => (cs ?? []).map((x) => (x.id === c.id ? c : x)));
  const unmark = (c: Conversation, id: Id) =>
    run(async () => replace((await api.unmark(kid.id, id, c.id)).conversation));
  async function del(c: Conversation, targets: Target[], repeatable: boolean): Promise<DeleteResult> {
    try {
      // Marks first: delete-marked then takes them together with any marks left from before.
      for (const t of targets) await api.mark(kid.id, c.id, t, repeatable);
      const r = await api.deleteMarked(kid.id, c.id);
      replace(r.conversation);
      if (r.subInstructionsAdded.length) onChange({ ...kid, subInstructions: [...kid.subInstructions, ...r.subInstructionsAdded] });
      return { deleted: r.deletedNodeIds.length, rules: r.subInstructionsAdded.map((s) => s.text) };
    } catch (e) {
      // A failure halfway leaves some marks on the server; reload so the selection shows them.
      void load();
      throw e;
    }
  }
  async function reanalyse(c: Conversation, progress: (batch: number, total: number) => void) {
    const input = await api.analystInput(kid.id, c.id);
    const analystReplies: string[] = [];
    let analystError: string | undefined;
    try {
      for (const [i, batch] of input.batches.entries()) {
        progress(i + 1, input.batches.length);
        analystReplies.push(await analyst.ask(input.prompt, batch));
      }
    } catch (e) {
      analystError = e instanceof Error ? e.message : String(e);
    } finally {
      // The analyst is a live ElevenLabs session that keeps listening; end it as soon as its job is done.
      await analyst.close();
    }
    const r = await api.reanalyze(kid.id, c.id, analystError ? { analystReplies, analystError } : { analystReplies });
    replace(r.conversation);
    return r;
  }
  const tree = (c: Conversation) => (
    <ConversationTree
      key={c.id}
      conversation={c}
      onDelete={(t, r) => del(c, t, r)}
      onUnmark={(id) => unmark(c, id)}
      onReanalyse={(progress) => reanalyse(c, progress)}
    />
  );
  const sorted = convs ? [...convs].sort(byNewest) : [];

  return (
    <article aria-label={`Kid ${kid.profile.name}`} className="panel kid-card">
      <div className="panel-head">
        <h3 className="readout">{kid.profile.name}, age {kid.profile.age}</h3>
        <span className="spacer" />
        <button type="button" className="guardian-chip" onClick={() => void load()}>Refresh conversations</button>
      </div>
      <div className="panel-body kid-body">
        <AboutKid kid={kid} api={api} onChange={onChange} />

        <section className="kid-convs" aria-label={`Conversations of ${kid.profile.name}`}>
          {convError && <p role="alert" className="guardian-error">{convError}</p>}
          {convs === null && !convError && <p className="hint">Loading the conversation…</p>}
          {convs?.length === 0 && <p className="hint">No conversations yet. They appear here once {kid.profile.name} talks on the kid page.</p>}
          {sorted[0] && tree(sorted[0])}
          {sorted.slice(1).map((c) => (
            <details key={c.id} className="kid-older">
              <summary>Device {c.deviceId.slice(0, 8)} · {stamp(c.updatedAt)} · {c.nodes.length} messages</summary>
              {tree(c)}
            </details>
          ))}
        </section>

        <div className="kid-settings">
          <section className="kid-sub" aria-label="Kid page link">
            <h4 className="guardian-sub">Kid page</h4>
            <p className="guardian-link"><code>{link}</code></p>
            <div className="guardian-actions">
              <button type="button" className="guardian-chip" onClick={() => void navigator.clipboard?.writeText(link)}>Copy link</button>
              <a className="guardian-chip" href={link} target="_blank" rel="noreferrer">Open kid page</a>
            </div>
          </section>
          <details className="kid-sub">
            <summary className="guardian-sub">Link password · {kid.hasPassword ? "set" : "not set"}</summary>
            <div className="guardian-form">
              <label>
                {kid.hasPassword ? "Change link password" : "Set link password"}
                <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} />
              </label>
              <div className="guardian-actions">
                <button
                  type="button"
                  className="talk"
                  disabled={!pw}
                  onClick={() => void run(async () => { onChange((await api.setPassword(kid.id, pw)).kid); setPw(""); })}
                >
                  Save password
                </button>
              </div>
            </div>
          </details>
          <details className="kid-sub">
            <summary className="guardian-sub">Sub-instructions · rules from deletions ({kid.subInstructions.length})</summary>
            {kid.subInstructions.length === 0 ? (
              <p className="hint">None yet. Deleting with "Also ask the agent to avoid these topics" adds one.</p>
            ) : (
              <ul className="kid-rules">{kid.subInstructions.map((s) => <li key={s.id}>{s.text}</li>)}</ul>
            )}
          </details>
          <details className="kid-sub">
            <summary className="guardian-sub">Instructions the agent gets</summary>
            <button type="button" className="guardian-chip" onClick={() => void run(async () => setInstructions((await api.instructions(kid.id)).instructions))}>
              Show instructions
            </button>
            {instructions !== null && <pre aria-label="Instructions">{instructions}</pre>}
          </details>
        </div>
      </div>
    </article>
  );
}
