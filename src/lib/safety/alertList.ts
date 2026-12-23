import type { Alert, AlertPage, CheckState, StreamEvent } from "./parentApi";

export interface AlertList extends CheckState {
  status: "loading" | "error" | "ready";
  connection: "live" | "reconnecting";
  /** Why the first load failed; shown in place of the list. */
  error: string | null;
  /** Newest first. */
  alerts: Alert[];
  next: string | null;
}

export type ListAction =
  | StreamEvent
  | { type: "older"; page: AlertPage }
  | { type: "gone"; id: string }
  | { type: "retry" }
  | { type: "disconnected"; reason: string };

export const EMPTY_LIST: AlertList = {
  status: "loading", connection: "reconnecting", error: null, alerts: [], next: null, checking: "limited", unchecked: 0,
};

/** By id, the latest version of each; the order is the server's, not that of arrival. */
function merge(alerts: Alert[], incoming: Alert[]): Alert[] {
  const byId = new Map(alerts.map((a) => [a.id, a]));
  for (const alert of incoming) {
    const known = byId.get(alert.id);
    if (!known || alert.updatedAt >= known.updatedAt) byId.set(alert.id, alert);
  }
  return [...byId.values()].sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1));
}

export function alertList(state: AlertList, action: ListAction): AlertList {
  switch (action.type) {
    case "snapshot": {
      const { alerts, next, checking, unchecked } = action.page;
      // Replaces everything: what is missing from it may have been deleted while we were away.
      return { status: "ready", connection: "live", error: null, alerts: merge([], alerts), next, checking, unchecked };
    }
    case "alert":
      return { ...state, alerts: merge(state.alerts, [action.alert]) };
    case "older":
      return { ...state, alerts: merge(state.alerts, action.page.alerts), next: action.page.next };
    case "checking":
      return { ...state, ...action.state };
    case "gone":
      return { ...state, alerts: state.alerts.filter((a) => a.id !== action.id) };
    case "deleted":
      return { ...state, alerts: [], next: null, unchecked: 0 };
    case "retry":
      return state.status === "error" ? { ...state, status: "loading", error: null } : state;
    case "disconnected":
      return state.status === "ready"
        ? { ...state, connection: "reconnecting" }
        : { ...state, status: "error", connection: "reconnecting", error: action.reason };
  }
}
