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
  client?: MemoryClient;
  onFactsDeleted?: (nextFacts: ChildFact[]) => void;
}

export function useMemorySync({
  bus,
  memoryUrl,
  vibeToken,
  client: providedClient,
  onFactsDeleted,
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
  const onDeletedRef = useRef(onFactsDeleted);
  onDeletedRef.current = onFactsDeleted;

  const setSyncedFacts = useCallback((next: ChildFact[]) => {
    factsRef.current = next;
    setFacts(next);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const list = await client.listFacts();
      setSyncedFacts(list);
      setMemoryOffline(false);
    } catch {
      setMemoryOffline(true);
    }
  }, [client, setSyncedFacts]);

  useEffect(() => {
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
  }, [client, setSyncedFacts]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    return bus.on((event) => {
      if (event.type !== "stt-result") return;
      const text = event.result.text.trim();
      if (!text) return;

      void client
        .submitUtterance({
          text,
          pendingDeleteIds: pendingDeleteRef.current,
        })
        .then((res) => {
          setMemoryOffline(false);
          setSyncedFacts(res.facts);

          if (res.status === "updated" && res.addedFacts.length > 0) {
            pendingDeleteRef.current = [];
            setToast({
              kind: "added",
              message: `Remembered: ${res.addedFacts.map((f) => f.text).join("; ")}`,
            });
          } else if (res.status === "deleted" && res.deletedIds.length > 0) {
            pendingDeleteRef.current = [];
            setToast({
              kind: "deleted",
              message: `Forgot ${res.deletedIds.length} fact(s).`,
            });
            onDeletedRef.current?.(res.facts);
          } else if (res.status === "ambiguous" && res.ambiguousCandidates.length > 0) {
            pendingDeleteRef.current = res.ambiguousCandidates.map((f) => f.id);
            const names = res.ambiguousCandidates.map((f) => `"${f.text}"`).join(", ");
            setToast({
              kind: "confirm",
              message: `Did you mean to forget ${names}? Say yes to confirm.`,
            });
          } else if (res.status === "noop") {
            pendingDeleteRef.current = [];
          }
        })
        .catch(() => {
          setMemoryOffline(true);
        });
    });
  }, [bus, client, setSyncedFacts]);

  return { facts, factsRef, memoryOffline, toast, refresh };
}
