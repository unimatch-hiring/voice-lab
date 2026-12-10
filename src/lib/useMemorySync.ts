import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EventBus } from "./events";
import { createMemoryClient, type MemoryClient } from "./memoryClient";
import type { ChildFact } from "./types";

export interface MemoryToast {
  kind: "added" | "deleted" | "confirm";
  message: string;
}

export interface UseMemorySyncOptions {
  bus: EventBus;
  memoryUrl: string;
  vibeToken: string;
  enabled?: boolean;
  client?: MemoryClient;
  onFactsDeleted?: (nextFacts: ChildFact[]) => void;
  onAmbiguousDelete?: (candidates: ChildFact[]) => void;
}

const INFO_TOAST_MS = 5_000;
const CONFIRM_TOAST_MS = 15_000;
const PENDING_DELETE_TTL_MS = 60_000;

export function useMemorySync({
  bus,
  memoryUrl,
  vibeToken,
  enabled = true,
  client: providedClient,
  onFactsDeleted,
  onAmbiguousDelete,
}: UseMemorySyncOptions) {
  const client = useMemo(
    () => providedClient ?? createMemoryClient({ memoryUrl, vibeToken }),
    [providedClient, memoryUrl, vibeToken],
  );
  const [facts, setFacts] = useState<ChildFact[]>([]);
  const factsRef = useRef<ChildFact[]>([]);
  const [memoryOffline, setMemoryOffline] = useState(false);
  const [toast, setToast] = useState<MemoryToast | null>(null);
  const pendingDeleteRef = useRef<string[]>([]);
  const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const mountedRef = useRef(true);
  const onDeletedRef = useRef(onFactsDeleted);
  onDeletedRef.current = onFactsDeleted;
  const onAmbiguousRef = useRef(onAmbiguousDelete);
  onAmbiguousRef.current = onAmbiguousDelete;

  const clearPendingTimer = useCallback(() => {
    if (pendingTimerRef.current !== null) {
      clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
  }, []);

  const clearPendingDelete = useCallback(() => {
    clearPendingTimer();
    pendingDeleteRef.current = [];
  }, [clearPendingTimer]);

  const armPendingDelete = useCallback(
    (ids: string[]) => {
      clearPendingTimer();
      pendingDeleteRef.current = ids;
      pendingTimerRef.current = setTimeout(() => {
        pendingDeleteRef.current = [];
        pendingTimerRef.current = null;
      }, PENDING_DELETE_TTL_MS);
    },
    [clearPendingTimer],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearPendingTimer();
    };
  }, [clearPendingTimer]);

  const setSyncedFacts = useCallback((next: ChildFact[]) => {
    factsRef.current = next;
    setFacts(next);
  }, []);

  const refresh = useCallback(
    async (opts?: { notifyIfRemoved?: boolean }): Promise<ChildFact[] | null> => {
      try {
        const prev = factsRef.current;
        const list = await client.listFacts();
        if (!mountedRef.current) return list;
        const nextIds = new Set(list.map((f) => f.id));
        const removedAny = prev.some((f) => !nextIds.has(f.id));
        setSyncedFacts(list);
        setMemoryOffline(false);
        if (opts?.notifyIfRemoved && removedAny) {
          onDeletedRef.current?.(list);
        }
        return list;
      } catch {
        if (mountedRef.current) setMemoryOffline(true);
        return null;
      }
    },
    [client, setSyncedFacts],
  );

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    client
      .listFacts()
      .then((list) => {
        if (!alive) return;
        setSyncedFacts(list);
        setMemoryOffline(false);
      })
      .catch(() => {
        if (alive) setMemoryOffline(true);
      });
    return () => {
      alive = false;
    };
  }, [client, enabled, setSyncedFacts]);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) void refresh({ notifyIfRemoved: true });
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") void refresh({ notifyIfRemoved: true });
    };
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled, refresh]);

  useEffect(() => {
    if (!toast) return;
    const ttl = toast.kind === "confirm" ? CONFIRM_TOAST_MS : INFO_TOAST_MS;
    const id = setTimeout(() => setToast(null), ttl);
    return () => clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    let active = true;
    const off = bus.on((event) => {
      if (event.type !== "stt-result") return;
      const text = event.result.text.trim();
      if (!text) return;

      const task = async () => {
        if (!active) return;
        try {
          const res = await client.submitUtterance({
            text,
            pendingDeleteIds: pendingDeleteRef.current,
          });
          if (!active) return;
          setMemoryOffline(false);
          setSyncedFacts(res.facts);

          if (res.status === "updated" && res.addedFacts.length > 0) {
            clearPendingDelete();
            setToast({
              kind: "added",
              message: `Remembered: ${res.addedFacts.map((f) => f.text).join("; ")}`,
            });
          } else if (res.status === "deleted" && res.deletedIds.length > 0) {
            clearPendingDelete();
            setToast({
              kind: "deleted",
              message: `Forgot ${res.deletedIds.length} fact(s).`,
            });
            onDeletedRef.current?.(res.facts);
          } else if (res.status === "ambiguous" && res.ambiguousCandidates.length > 0) {
            armPendingDelete(res.ambiguousCandidates.map((f) => f.id));
            const names = res.ambiguousCandidates.map((f) => `"${f.text}"`).join(", ");
            setToast({
              kind: "confirm",
              message: `Did you mean to forget ${names}? Say yes to confirm.`,
            });
            onAmbiguousRef.current?.(res.ambiguousCandidates);
          } else {
            clearPendingDelete();
          }
        } catch {
          if (active) setMemoryOffline(true);
        }
      };

      queueRef.current = queueRef.current.then(task, task);
    });

    return () => {
      active = false;
      off();
    };
  }, [armPendingDelete, bus, clearPendingDelete, client, setSyncedFacts]);

  return { facts, factsRef, memoryOffline, toast, refresh };
}
