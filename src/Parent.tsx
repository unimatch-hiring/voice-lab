import { useEffect, useState } from "react";
import { loadConfig } from "./lib/config";
import {
  changePriority,
  listFacts,
  pickForPrompt,
  PROMPT_FACTS,
  removeFact,
  type SavedFact,
} from "./lib/memory";
import { childFromSearch } from "./lib/route";
import "./scene/tokens.css";
import "./admin.css";
import "./parent.css";

type Load = { state: "loading" } | { state: "ready"; facts: SavedFact[] } | { state: "unreachable" };

/**
 * What the agent remembers about one child, and a way to make it forget. Talks only to the
 * memory server, so it opens without a Worker token.
 */
export function Parent() {
  const { memoryUrl } = loadConfig();
  const childId = childFromSearch(location.search);
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [error, setError] = useState<string | null>(null);
  /** The fact a request is in flight for; every button waits for it. */
  const [busy, setBusy] = useState<number | null>(null);

  useEffect(() => {
    if (!memoryUrl) return;
    let alive = true;
    listFacts(memoryUrl, childId).then(
      (facts) => alive && setLoad({ state: "ready", facts }),
      () => alive && setLoad({ state: "unreachable" }),
    );
    return () => {
      alive = false;
    };
  }, [memoryUrl, childId]);

  const remove = async (fact: SavedFact) => {
    if (!window.confirm(`Forget "${fact.text}"?`)) return;
    setBusy(fact.id);
    setError(null);
    try {
      await removeFact(memoryUrl, childId, fact.id);
      setLoad((l) =>
        l.state === "ready" ? { state: "ready", facts: l.facts.filter((f) => f.id !== fact.id) } : l,
      );
    } catch {
      setError(`Could not remove "${fact.text}". It is still saved; try again.`);
    } finally {
      setBusy(null);
    }
  };

  const move = async (fact: SavedFact, delta: number) => {
    setBusy(fact.id);
    setError(null);
    try {
      const saved = await changePriority(memoryUrl, childId, fact.id, delta);
      setLoad((l) =>
        l.state === "ready"
          ? { state: "ready", facts: l.facts.map((f) => (f.id === fact.id ? { ...f, ...saved } : f)) }
          : l,
      );
    } catch {
      setError(`Could not change the priority of "${fact.text}"; try again.`);
    } finally {
      setBusy(null);
    }
  };

  // The page shows the order the agent uses: core facts, then by priority.
  const facts = load.state === "ready" ? pickForPrompt(load.facts, Infinity) : [];
  const used = new Set(pickForPrompt(facts).map((f) => f.id));

  return (
    <main className="shell admin-shell">
      <header className="masthead">
        <h1>What voice-lab remembers about {childId}</h1>
      </header>

      <section className="panel">
        <div className="panel-head">
          <span className="readout">Saved facts</span>
        </div>
        <div className="panel-body parent-body">
          {!memoryUrl ? (
            <p className="admin-hint">
              Memory is not configured. Start the memory server (<code>cd server && npm start</code>)
              and run the page with <code>VITE_MEMORY_URL=http://localhost:8790 npm run dev</code>.
            </p>
          ) : load.state === "loading" ? (
            <p className="admin-hint">Loading…</p>
          ) : load.state === "unreachable" ? (
            <p className="admin-error" role="alert">
              Could not reach the memory server at {memoryUrl}. Is it running?
            </p>
          ) : facts.length === 0 ? (
            <p className="admin-hint">Nothing saved yet.</p>
          ) : (
            <>
              <p className="admin-hint">
                The agent gets the child's name and age, plus the {PROMPT_FACTS} facts with the
                highest priority. Talking about a fact again raises it by one. Changes apply
                from the next conversation on.
              </p>
              <ul className="parent-list">
                {facts.map((fact) => (
                  <li key={fact.id} className={used.has(fact.id) ? undefined : "parent-unused"}>
                    <span className="parent-text">
                      {fact.text}
                      {!used.has(fact.id) && <span className="parent-note"> · not used now</span>}
                    </span>
                    {fact.core ? (
                      <span className="parent-note">always used</span>
                    ) : (
                      <span className="parent-priority">
                        <button
                          className="admin-link"
                          type="button"
                          onClick={() => move(fact, -1)}
                          disabled={busy !== null}
                          aria-label={`Lower "${fact.text}"`}
                        >
                          −
                        </button>
                        <span aria-label={`Priority of "${fact.text}"`}>{fact.priority}</span>
                        <button
                          className="admin-link"
                          type="button"
                          onClick={() => move(fact, 1)}
                          disabled={busy !== null}
                          aria-label={`Raise "${fact.text}"`}
                        >
                          +
                        </button>
                      </span>
                    )}
                    <span className="parent-date">{formatDate(fact.createdAt)}</span>
                    <button
                      className="admin-link"
                      type="button"
                      onClick={() => remove(fact)}
                      disabled={busy !== null}
                      aria-label={`Remove "${fact.text}"`}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {error && (
            <p className="admin-error" role="alert">
              {error}
            </p>
          )}
        </div>
      </section>
    </main>
  );
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString();
}
