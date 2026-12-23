/** The parent's side of the safety server: reading, marking and deleting. Needs the parent code. */

export type Severity = "urgent" | "attention" | "notice";
export type Category = "fear" | "hurt" | "medicine" | "danger" | "self_harm" | "other" | "unrecognised_speech";
export type AlertStatus = "open" | "false_alarm" | "hidden";
export type Checking = "full" | "limited";

export interface AlertLine {
  id: string;
  speaker: "child" | "agent";
  kind: "speech" | "unrecognised";
  text: string;
  at: number;
}

export interface Alert {
  id: string;
  severity: Severity;
  category: Category;
  status: AlertStatus;
  /** The false alarm it resembles, and when that was. On an open alert: the reason it is not urgent. */
  similarTo?: string;
  similarAt?: number;
  source: "rule" | "model";
  /** A code from `reasons.ts`. Null or missing: no phrase rule found it, or it is older than reasons are. */
  reason?: string | null;
  lines: AlertLine[];
  createdAt: number;
  updatedAt: number;
}

export interface CheckState {
  checking: Checking;
  /** Lines saved but not judged yet. */
  unchecked: number;
}

export interface AlertPage extends CheckState {
  alerts: Alert[];
  next: string | null;
}

export type StreamEvent =
  | { type: "snapshot"; page: AlertPage }
  | { type: "alert"; alert: Alert }
  | { type: "checking"; state: CheckState }
  | { type: "deleted" };

/** `status` 0: the server did not answer at all. */
export class ParentApiError extends Error {
  constructor(readonly status: number) {
    super(`safety server: ${status}`);
  }
}

export function explain(e: unknown): string {
  const status = e instanceof ParentApiError ? e.status : 0;
  if (status === 401) return "That code is not right. Copy it from the window where the server runs.";
  if (status === 429) return "Too many wrong codes. Wait a minute and try again.";
  if (status === 0) return "The safety server is not answering. Start it with “npm run server”.";
  return "The safety server could not do that. Try again.";
}

const TIMEOUT_MS = 15_000;
/** The server writes at least every 15 s; twice that in silence means the connection is dead. */
const SILENCE_MS = 35_000;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isState = (v: unknown): v is CheckState =>
  isObject(v) && (v.checking === "full" || v.checking === "limited") && typeof v.unchecked === "number";
const isAlert = (v: unknown): v is Alert =>
  isObject(v) &&
  [v.id, v.severity, v.category, v.status, v.source].every((s) => typeof s === "string") &&
  (v.reason == null || typeof v.reason === "string") &&
  typeof v.createdAt === "number" &&
  typeof v.updatedAt === "number" &&
  Array.isArray(v.lines) &&
  v.lines.every((l) => isObject(l) && typeof l.id === "string" && typeof l.text === "string" && typeof l.at === "number");
const isPage = (v: unknown): v is AlertPage =>
  isObject(v) && isState(v) && Array.isArray(v.alerts) && v.alerts.every(isAlert) && (v.next === null || typeof v.next === "string");

/** Null for a ping, or for something this page does not understand. */
function toEvent(name: string, data: unknown): StreamEvent | null {
  if (name === "snapshot" && isPage(data)) return { type: "snapshot", page: data };
  if (name === "alert" && isAlert(data)) return { type: "alert", alert: data };
  if ((name === "checking" || name === "ping") && isState(data)) return { type: "checking", state: data };
  if (name === "deleted") return { type: "deleted" };
  console.warn("unexpected event from the safety server", name);
  return null;
}

export function createParentApi(url: string, code: string) {
  const headers = { authorization: `Bearer ${code}` };

  async function call(path: string, init: RequestInit = {}): Promise<Response> {
    const response = await fetch(url + path, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...init,
      headers: { ...headers, ...(init.body ? { "content-type": "application/json" } : {}) },
    }).catch(() => {
      throw new ParentApiError(0);
    });
    if (!response.ok) throw new ParentApiError(response.status);
    return response;
  }

  async function read<T>(response: Response, isValid: (v: unknown) => v is T): Promise<T> {
    const body: unknown = await response.json().catch(() => null);
    if (!isValid(body)) throw new ParentApiError(500);
    return body;
  }

  return {
    async list(cursor?: string, limit = 50): Promise<AlertPage> {
      const query = new URLSearchParams({ limit: String(limit), ...(cursor ? { cursor } : {}) });
      return read(await call(`/alerts?${query}`), isPage);
    },
    async setStatus(id: string, status: "open" | "false_alarm"): Promise<Alert> {
      return read(await call(`/alerts/${id}`, { method: "PATCH", body: JSON.stringify({ status }) }), isAlert);
    },
    async deleteAll(): Promise<void> {
      await call("/child-data", { method: "DELETE" });
    },

    /**
     * Follows the alerts until the connection ends or `signal` aborts. The first event is a
     * snapshot taken together with the subscription, so nothing can fall in between. Read with
     * fetch, because EventSource cannot send the code in a header.
     */
    async follow(signal: AbortSignal, onEvent: (e: StreamEvent) => void): Promise<void> {
      const silence = new AbortController();
      let timer = setTimeout(() => silence.abort(), SILENCE_MS);
      try {
        const response = await call("/alerts/stream", { signal: AbortSignal.any([signal, silence.signal]) });
        const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done || signal.aborted) return;
          clearTimeout(timer);
          timer = setTimeout(() => silence.abort(), SILENCE_MS);
          const chunks = (buffer + value).split("\n\n");
          buffer = chunks.pop()!;
          for (const chunk of chunks) {
            const [, name, data] = /^event: (.*)\ndata: (.*)$/.exec(chunk) ?? [];
            if (!name) continue;
            const event = toEvent(name, JSON.parse(data));
            if (event) onEvent(event);
          }
        }
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

export type ParentApi = ReturnType<typeof createParentApi>;

const CODE_KEY = "safety-parent-code";

/** This tab only, so the code does not stay in a browser the child also uses. */
export const loadCode = () => sessionStorage.getItem(CODE_KEY) ?? "";
export const saveCode = (code: string) => (code ? sessionStorage.setItem(CODE_KEY, code) : sessionStorage.removeItem(CODE_KEY));
