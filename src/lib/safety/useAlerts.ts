import { useCallback, useEffect, useReducer, useRef } from "react";
import { EMPTY_LIST, alertList } from "./alertList";
import { ParentApiError, explain, type ParentApi } from "./parentApi";

const MIN_WAIT_MS = 1_000;
const MAX_WAIT_MS = 15_000;

/** The alerts, kept live: reconnects by itself and starts each connection from a snapshot. */
export function useAlerts(api: ParentApi, onWrongCode: () => void) {
  const [list, dispatch] = useReducer(alertList, EMPTY_LIST);
  const wake = useRef<() => void>(() => {});
  /** Bumped by a deletion or a new snapshot: a page asked for before it must not bring anything back. */
  const version = useRef(0);

  useEffect(() => {
    const stop = new AbortController();
    void (async () => {
      let failures = 0;
      while (!stop.signal.aborted) {
        let reason: unknown = null;
        try {
          await api.follow(stop.signal, (e) => {
            if (stop.signal.aborted) return;
            failures = 0;
            if (e.type === "snapshot" || e.type === "deleted") version.current++;
            dispatch(e);
          });
        } catch (e) {
          reason = e;
        }
        if (stop.signal.aborted) return;
        if (reason instanceof ParentApiError && reason.status === 401) return onWrongCode();
        dispatch({ type: "disconnected", reason: explain(reason) });
        const wait = Math.min(MAX_WAIT_MS, MIN_WAIT_MS * 2 ** failures++) * (0.75 + Math.random() / 4);
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, wait);
          wake.current = () => {
            clearTimeout(timer);
            resolve();
          };
        });
      }
    })();
    return () => {
      stop.abort();
      wake.current();
    };
  }, [api, onWrongCode]);

  const retry = useCallback(() => {
    dispatch({ type: "retry" });
    wake.current();
  }, []);

  const loadOlder = useCallback(
    async (cursor: string) => {
      const asked = version.current;
      const page = await api.list(cursor);
      if (asked === version.current) dispatch({ type: "older", page });
    },
    [api],
  );

  const mark = useCallback(
    async (id: string, status: "open" | "false_alarm") => {
      const asked = version.current;
      try {
        const alert = await api.setStatus(id, status);
        if (asked === version.current) dispatch({ type: "alert", alert });
      } catch (e) {
        // Deleted from another window.
        if (e instanceof ParentApiError && e.status === 404) dispatch({ type: "gone", id });
        else throw e;
      }
    },
    [api],
  );

  const deleteAll = useCallback(async () => {
    await api.deleteAll();
    version.current++;
    dispatch({ type: "deleted" });
  }, [api]);

  return { list, retry, loadOlder, mark, deleteAll };
}
