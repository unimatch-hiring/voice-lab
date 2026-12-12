import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadConfig } from "./lib/config";
import { createMemoryClient, MemoryClientError, type MemoryClient } from "./lib/memoryClient";
import {
  CATEGORY_LABELS, FACT_CATEGORIES, HEALTH_LABELS, countFactsByCategory, createSerialRunner,
  deriveLoadState, formatFactTimestamp, mergeFactsInOrder, normalizeCategory,
  type FactFilter, type HealthState,
} from "./lib/parentFacts";
import type { ChildFact } from "./lib/types";
import "./scene/tokens.css";
import "./memory.css";

export interface ParentProps { client?: MemoryClient; }

interface PendingDelete { ids: string[]; facts: ChildFact[]; timerId: ReturnType<typeof setTimeout>; }

const UNDO_DELAY_MS = 30_000;
const DELETE_ERROR_MSG = "Delete request failed. Please verify the memory server is running and retry.";

export function Parent({ client: providedClient }: ParentProps) {
  const client = useMemo(() => {
    if (providedClient) return providedClient;
    const cfg = loadConfig();
    return createMemoryClient({ memoryUrl: cfg.memoryUrl, vibeToken: cfg.vibeToken });
  }, [providedClient]);

  const [facts, setFacts] = useState<ChildFact[]>([]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [activeFilter, setActiveFilter] = useState<FactFilter>("all");
  const [health, setHealth] = useState<HealthState>("checking");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);

  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const pendingRef = useRef<PendingDelete | null>(null);
  const runSerialized = useMemo(() => createSerialRunner(), []);

  const takePending = useCallback((clearUi = true): PendingDelete | null => {
    const cur = pendingRef.current;
    if (!cur) return null;
    clearTimeout(cur.timerId);
    pendingRef.current = null;
    if (clearUi) setPendingDelete(null);
    return cur;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; takePending(false); };
  }, [takePending]);

  // Keep staged deletes hidden even when an earlier server response or Retry resolves.
  const applyServerFacts = useCallback((serverFacts: ChildFact[]) => {
    const pendingIds = new Set(pendingRef.current?.ids ?? []);
    const next = pendingIds.size > 0 ? serverFacts.filter((f) => !pendingIds.has(f.id)) : serverFacts;
    setFacts(next);
    setSelected((prev) => new Set([...prev].filter((id) => next.some((f) => f.id === id))));
  }, []);

  const markFailureHealth = useCallback((err: unknown) => {
    const isHttp = err instanceof MemoryClientError;
    setOffline(!isHttp);
    setHealth(isHttp ? "degraded" : "offline");
  }, []);

  const loadFacts = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    const [healthRes, factsRes] = await Promise.allSettled([
      client.checkHealth ? client.checkHealth() : Promise.resolve(null),
      client.listFacts(),
    ]);
    if (!mountedRef.current || seq !== loadSeqRef.current) return;

    const probeHealth: HealthState | null =
      healthRes.status === "fulfilled"
        ? (healthRes.value === null ? null : healthRes.value.ok ? "ok" : "degraded")
        : (healthRes.reason instanceof MemoryClientError ? "degraded" : "offline");
    const nextFacts = factsRes.status === "fulfilled" ? factsRes.value : null;
    const httpErr = factsRes.status === "rejected" && factsRes.reason instanceof MemoryClientError
      ? factsRes.reason.status
      : null;
    if (nextFacts !== null) applyServerFacts(nextFacts);
    const nextState = deriveLoadState(probeHealth, nextFacts, httpErr);
    setOffline(nextState.offline);
    setHealth(nextState.health);
    setError(nextState.error);
    setLoading(false);
  }, [applyServerFacts, client]);

  useEffect(() => { void loadFacts(); }, [loadFacts]);

  const execMutation = useCallback(async (
    fn: () => Promise<{ facts: ChildFact[] }>,
    restoreFacts?: ChildFact[],
  ) => {
    setError(null);
    try {
      const res = await runSerialized(fn);
      if (!mountedRef.current) return;
      applyServerFacts(res.facts);
      setOffline(false);
      setHealth("ok");
      setConfirmClear(false);
    } catch (err) {
      if (!mountedRef.current) return;
      if (restoreFacts && err instanceof MemoryClientError && err.status === 404) {
        try {
          const latest = await runSerialized(() => client.listFacts());
          if (!mountedRef.current) return;
          applyServerFacts(latest);
          setOffline(false);
          setHealth("ok");
          return;
        } catch (listErr) {
          if (!mountedRef.current) return;
          markFailureHealth(listErr);
        }
      } else {
        markFailureHealth(err);
      }
      if (restoreFacts) setFacts((prev) => mergeFactsInOrder(prev, restoreFacts));
      setError(DELETE_ERROR_MSG);
    }
  }, [applyServerFacts, client, markFailureHealth, runSerialized]);

  const commitPendingEntry = useCallback((entry: PendingDelete) => execMutation(
    () => (entry.ids.length === 1 ? client.deleteFact(entry.ids[0]) : client.deleteBatch(entry.ids)),
    entry.facts,
  ), [client, execMutation]);

  const stageDelete = (targets: ChildFact[]) => {
    if (targets.length === 0) return;
    const prevPending = takePending(false);
    const targetIds = targets.map((f) => f.id);
    const targetSet = new Set(targetIds);
    setFacts((prev) => prev.filter((f) => !targetSet.has(f.id)));
    setSelected((prev) => new Set([...prev].filter((id) => !targetSet.has(id))));
    setConfirmClear(false);

    const timerId = setTimeout(() => {
      const current = pendingRef.current;
      if (!current || current.timerId !== timerId) return;
      pendingRef.current = null;
      setPendingDelete(null);
      void commitPendingEntry(current);
    }, UNDO_DELAY_MS);

    const nextPending: PendingDelete = { ids: targetIds, facts: targets, timerId };
    pendingRef.current = nextPending;
    setPendingDelete(nextPending);
    if (prevPending) void commitPendingEntry(prevPending);
  };

  const handleUndo = () => {
    const current = takePending();
    if (!current) return;
    setConfirmClear(false);
    setFacts((prev) => mergeFactsInOrder(prev, current.facts));
  };

  const withBusy = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } finally { if (mountedRef.current) setBusy(false); }
  };

  const handleEraseNow = () => {
    const current = takePending();
    if (current) return withBusy(() => commitPendingEntry(current));
  };

  const clearAllNow = () => {
    takePending();
    return withBusy(() => execMutation(() => client.clearFacts()));
  };

  const categoryCounts = useMemo(() => countFactsByCategory(facts), [facts]);
  const visibleFacts = useMemo(
    () => (activeFilter === "all" ? facts : facts.filter((f) => normalizeCategory(f.category) === activeFilter)),
    [facts, activeFilter],
  );
  const visibleSelectedFacts = useMemo(() => visibleFacts.filter((f) => selected.has(f.id)), [visibleFacts, selected]);
  const allVisibleSelected = visibleFacts.length > 0 && visibleSelectedFacts.length === visibleFacts.length;

  const updateSelected = (ids: string[], force?: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (force ?? !next.has(id)) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };

  const totalStored = facts.length + (pendingDelete?.facts.length ?? 0);

  return (
    <main className="shell parent-shell">
      <header className="masthead parent-header">
        <div>
          <h1>Parent Memory Control</h1>
          <p>Deleted facts are erased permanently from disk and never recalled by the assistant.</p>
        </div>
        <div className="parent-header-actions">
          <span className="parent-health-pill" data-health={health} aria-live="polite">{HEALTH_LABELS[health]}</span>
          <a className="memory-link" href="./">Back to voice</a>
        </div>
      </header>

      {offline && (
        <div className="memory-banner" role="alert">
          <span>Memory server (server/) is offline. Start it locally to inspect or erase facts.</span>
          <button type="button" className="memory-btn" onClick={() => void loadFacts()}>Retry</button>
        </div>
      )}

      {(error || (!offline && health === "degraded")) && (
        <div className="memory-banner" data-kind={health === "degraded" ? "degraded" : undefined} role="alert">
          <span>{error ?? "SQLite storage is unavailable (HTTP 503). Reads and erasures fail closed until recovery."}</span>
          {!offline && <button type="button" className="memory-btn" onClick={() => void loadFacts()}>Retry</button>}
        </div>
      )}

      {pendingDelete && (
        <div className="parent-undo-banner" role="status" aria-live="polite">
          <span>Erasing {pendingDelete.ids.length} {pendingDelete.ids.length === 1 ? "fact" : "facts"} permanently in 30s.</span>
          <div className="parent-actions">
            <button type="button" className="memory-btn" onClick={handleUndo}>Undo</button>
            <button type="button" className="memory-btn-danger-solid" disabled={busy} onClick={() => void handleEraseNow()}>Erase now</button>
          </div>
        </div>
      )}

      <section className="parent-card">
        {loading ? (
          <p className="parent-muted">Loading stored child facts…</p>
        ) : offline && facts.length === 0 ? (
          <p className="parent-muted">Stored facts could not be loaded while the memory server is offline.</p>
        ) : error && facts.length === 0 ? (
          <div className="parent-toolbar">
            <p className="parent-muted">Unable to list facts. Use Delete all to reset storage.</p>
            <button type="button" className="memory-btn-danger-solid" disabled={busy} onClick={() => void clearAllNow()}>Delete all</button>
          </div>
        ) : facts.length === 0 ? (
          <p className="parent-muted">No stored facts about the child.</p>
        ) : (
          <>
            <div className="parent-filters" role="group" aria-label="Filter facts by category">
              {(["all", ...FACT_CATEGORIES] as const).map((key) => (
                <button key={key} type="button" className="parent-chip" aria-pressed={activeFilter === key} onClick={() => setActiveFilter(key)}>
                  {key === "all" ? "All" : CATEGORY_LABELS[key]} ({categoryCounts[key]})
                </button>
              ))}
            </div>

            {confirmClear && (
              <div className="parent-confirm" role="alertdialog" aria-label="Confirm delete all facts">
                <span>Permanently erase all {totalStored} facts? This cannot be undone.</span>
                <div className="parent-actions">
                  <button type="button" className="memory-btn-danger-solid" disabled={busy} onClick={() => void clearAllNow()}>Yes, erase all</button>
                  <button type="button" className="memory-btn" disabled={busy} onClick={() => setConfirmClear(false)}>Cancel</button>
                </div>
              </div>
            )}

            {visibleFacts.length === 0 ? (
              <div className="parent-empty-filter">
                <p className="parent-muted">No facts in this category.</p>
                <button type="button" className="memory-btn" onClick={() => setActiveFilter("all")}>Show all</button>
              </div>
            ) : (
              <>
                <div className="parent-toolbar">
                  <label className="parent-select-all">
                    <input type="checkbox" checked={allVisibleSelected} onChange={(e) => updateSelected(visibleFacts.map((f) => f.id), e.target.checked)} disabled={busy} />
                    <span>Select all ({visibleSelectedFacts.length}/{visibleFacts.length})</span>
                  </label>
                  <div className="parent-actions">
                    <button type="button" className="memory-btn-danger" disabled={busy || visibleSelectedFacts.length === 0} onClick={() => stageDelete(visibleSelectedFacts)}>
                      Delete selected ({visibleSelectedFacts.length})
                    </button>
                    <button type="button" className="memory-btn-danger-solid" disabled={busy} onClick={() => setConfirmClear(true)}>Delete all</button>
                  </div>
                </div>

                <ul className="parent-list">
                  {visibleFacts.map((fact) => {
                    const category = normalizeCategory(fact.category);
                    const isSelected = selected.has(fact.id);
                    return (
                      <li key={fact.id} className="parent-row" data-selected={isSelected}>
                        <input type="checkbox" checked={isSelected} onChange={() => updateSelected([fact.id])} aria-label={`Select ${fact.text}`} disabled={busy} />
                        <div className="parent-row-meta">
                          <span className="parent-row-text">{fact.text}</span>
                          <div className="parent-row-sub">
                            <span className="parent-badge" data-category={category}>{CATEGORY_LABELS[category]}</span>
                            <time className="parent-time" dateTime={fact.createdAt} title={fact.createdAt}>{formatFactTimestamp(fact.createdAt)}</time>
                          </div>
                        </div>
                        <button type="button" className="memory-btn-danger" disabled={busy} onClick={() => stageDelete([fact])}>Delete</button>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </>
        )}
      </section>
    </main>
  );
}
