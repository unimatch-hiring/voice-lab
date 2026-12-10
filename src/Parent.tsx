import { useCallback, useEffect, useMemo, useState } from "react";
import { loadConfig } from "./lib/config";
import { createMemoryClient, MemoryClientError, type MemoryClient } from "./lib/memoryClient";
import type { ChildFact } from "./lib/types";
import "./scene/tokens.css";
import "./memory.css";

export interface ParentProps {
  client?: MemoryClient;
}

export function Parent({ client: providedClient }: ParentProps) {
  const client = useMemo(() => {
    if (providedClient) return providedClient;
    const cfg = loadConfig();
    return createMemoryClient({ memoryUrl: cfg.memoryUrl, vibeToken: cfg.vibeToken });
  }, [providedClient]);

  const [facts, setFacts] = useState<ChildFact[]>([]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const loadFacts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await client.listFacts();
      setFacts(next);
      setOffline(false);
      setSelected((prev) => new Set([...prev].filter((id) => next.some((f) => f.id === id))));
    } catch (err) {
      if (err instanceof MemoryClientError) {
        setOffline(false);
        setError("Could not read stored facts (HTTP " + err.status + "). You can still erase all facts cleanly.");
      } else {
        setOffline(true);
      }
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void loadFacts();
  }, [loadFacts]);

  const toggleOne = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = (checked: boolean) => {
    setSelected(checked ? new Set(facts.map((f) => f.id)) : new Set());
  };

  const runMutation = async (fn: () => Promise<{ facts: ChildFact[] }>) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fn();
      setFacts(res.facts);
      setOffline(false);
      setSelected((prev) => new Set([...prev].filter((id) => res.facts.some((f) => f.id === id))));
      setConfirmClear(false);
    } catch (err) {
      if (err instanceof MemoryClientError && err.status === 404) {
        try {
          const latest = await client.listFacts();
          setFacts(latest);
          setOffline(false);
          setSelected((prev) => new Set([...prev].filter((id) => latest.some((f) => f.id === id))));
          setConfirmClear(false);
          return;
        } catch {
          setOffline(true);
        }
      }
      setError("Delete request failed. Please verify the memory server is running and retry.");
    } finally {
      setBusy(false);
    }
  };

  const allSelected = facts.length > 0 && selected.size === facts.length;

  return (
    <main className="shell parent-shell">
      <header className="masthead parent-header">
        <div>
          <h1>Parent Memory Control</h1>
          <p>
            Deleted facts are erased permanently from disk and never recalled by the assistant.
          </p>
        </div>
        <a className="memory-link" href="./">
          Back to voice
        </a>
      </header>

      {offline && (
        <div className="memory-banner" role="alert">
          <span>Memory server (server/) is offline. Start it locally to inspect or erase facts.</span>
          <button type="button" className="memory-btn" onClick={() => void loadFacts()}>
            Retry
          </button>
        </div>
      )}

      {error && (
        <div className="memory-banner" role="alert">
          <span>{error}</span>
        </div>
      )}

      <section className="parent-card">
        {loading ? (
          <p className="parent-muted">Loading stored child facts…</p>
        ) : offline && facts.length === 0 ? (
          <p className="parent-muted">
            Stored facts could not be loaded while the memory server is offline.
          </p>
        ) : error && facts.length === 0 ? (
          <div className="parent-toolbar">
            <p className="parent-muted">Unable to list facts. Use Delete all to reset storage.</p>
            <button
              type="button"
              className="memory-btn-danger-solid"
              disabled={busy}
              onClick={() => void runMutation(() => client.clearFacts())}
            >
              Delete all
            </button>
          </div>
        ) : facts.length === 0 ? (
          <p className="parent-muted">No stored facts about the child.</p>
        ) : (
          <>
            <div className="parent-toolbar">
              <label className="parent-select-all">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={(e) => toggleAll(e.target.checked)}
                  disabled={busy}
                />
                <span>
                  Select all ({selected.size}/{facts.length})
                </span>
              </label>

              <div className="parent-actions">
                <button
                  type="button"
                  className="memory-btn-danger"
                  disabled={busy || selected.size === 0}
                  onClick={() => void runMutation(() => client.deleteBatch([...selected]))}
                >
                  Delete selected ({selected.size})
                </button>
                <button
                  type="button"
                  className="memory-btn-danger-solid"
                  disabled={busy}
                  onClick={() => setConfirmClear(true)}
                >
                  Delete all
                </button>
              </div>
            </div>

            {confirmClear && (
              <div className="parent-confirm" role="alertdialog" aria-label="Confirm delete all facts">
                <span>Permanently erase all {facts.length} facts? This cannot be undone.</span>
                <div className="parent-actions">
                  <button
                    type="button"
                    className="memory-btn-danger-solid"
                    disabled={busy}
                    onClick={() => void runMutation(() => client.clearFacts())}
                  >
                    Yes, erase all
                  </button>
                  <button
                    type="button"
                    className="memory-btn"
                    disabled={busy}
                    onClick={() => setConfirmClear(false)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <ul className="parent-list">
              {facts.map((fact) => (
                <li key={fact.id} className="parent-row">
                  <input
                    type="checkbox"
                    checked={selected.has(fact.id)}
                    onChange={() => toggleOne(fact.id)}
                    aria-label={`Select ${fact.text}`}
                    disabled={busy}
                  />
                  <span>{fact.text}</span>
                  <button
                    type="button"
                    className="memory-btn-danger"
                    disabled={busy}
                    onClick={() => void runMutation(() => client.deleteFact(fact.id))}
                  >
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </main>
  );
}
