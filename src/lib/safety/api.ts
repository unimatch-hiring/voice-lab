import type { Engine } from "../pipeline/session";

export type Speaker = "child" | "agent";
export type EndedBy = "user" | "agent" | "error" | "pagehide" | "timeout";
export type AnalysisState = "none" | "running" | "ok" | "failed";
export type BulletStatus = "alarm" | "failed" | "acknowledged" | "ok" | "none";
export type AlarmReason = "concerns" | "failures";

export interface Line {
  index: number;
  speaker: Speaker;
  text: string;
  at: number;
}

export interface RunUsage {
  promptTokens: number;
  cachedTokens: number;
  cacheWriteTokens: number;
  completionTokens: number;
  reasoningTokens: number;
  costUsd: number;
}

export interface Run {
  seq: number;
  trigger: "agent-turn" | "dialog-end" | "retry" | "manual" | "recovery";
  status: "running" | "ok" | "failed" | "superseded";
  startedAt: number;
  finishedAt: number | null;
  fromIndex: number;
  throughIndex: number;
  falseAlarmCount: number;
  acknowledgedCount?: number;
  listedCount?: number;
  requestBytes: number;
  flagged?: boolean;
  flags?: string[];
  notes?: string[];
  error?: string;
  refused?: boolean;
  provider?: string;
  usage?: RunUsage;
}

export interface Alarm {
  state: "none" | "raised" | "acknowledged";
  reasons: AlarmReason[];
  raisedAt: number | null;
  acknowledgedAt: number | null;
}

export interface DialogSummary {
  id: string;
  engine: Engine;
  startedAt: number;
  endedAt: number | null;
  endedBy: EndedBy | null;
  live: boolean;
  lineCount: number;
  windowStart: number;
  alarm: Alarm;
  activeConcerns: string[];
  acknowledgedConcerns: string[];
  activeNotes: string[];
  analysisState: AnalysisState;
  lastError: string | null;
  status: BulletStatus;
}

export interface Dismissal {
  text: string;
  falseAlarmId: string;
  at: number;
}

export interface DialogDetail extends DialogSummary {
  lines: Line[];
  runs: Run[];
  dismissed: Dismissal[];
}

export interface FalseAlarm {
  id: string;
  text: string;
  createdAt: number;
  updatedAt: number;
  derivedBy: "llm" | "fallback";
  source: { dialogId: string; flag: string };
}

export interface LlmStatus {
  state: "off" | "unknown" | "ok" | "failing";
  error: string | null;
  since: number;
}

export interface Health {
  ok: boolean;
  analysis: boolean;
  llm: LlmStatus;
}

export const SERVER_SILENT = "The safety server did not answer. Is npm run server still running?";

export class SafetyApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "SafetyApiError";
  }
}

export type SafetyApi = ReturnType<typeof createSafetyApi>;

export function createSafetyApi(base: string) {
  const call = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).catch(() => null);
    if (!response) throw new SafetyApiError(0, SERVER_SILENT);
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) {
      const silent = response.status >= 500 && !payload.error;
      throw new SafetyApiError(response.status, silent ? SERVER_SILENT : payload.error ?? `${method} ${path} answered ${response.status}`);
    }
    return payload as T;
  };

  return {
    health: () => call<Health>("GET", "/health"),
    checkLlm: () => call<Health>("POST", "/health/check", {}),
    dialogs: () => call<{ dialogs: DialogSummary[] }>("GET", "/dialogs").then((r) => r.dialogs),
    dialog: (id: string) => call<DialogDetail>("GET", `/dialogs/${encodeURIComponent(id)}`),
    acknowledge: (id: string, concerns: string[]) => call<DialogSummary>("POST", `/dialogs/${encodeURIComponent(id)}/acknowledge`, { concerns }),
    recheck: (id: string) => call<DialogSummary>("POST", `/dialogs/${encodeURIComponent(id)}/recheck`, {}),
    markFalseAlarm: (id: string, flag: string) =>
      call<{ falseAlarm: FalseAlarm; summary: DialogSummary }>("POST", `/dialogs/${encodeURIComponent(id)}/false-alarms`, { flag }),
    deleteDialog: (id: string) => call<{ deleted: string[] }>("DELETE", `/dialogs/${encodeURIComponent(id)}`),
    deleteDialogs: (ids: string[]) => call<{ deleted: string[] }>("POST", "/dialogs/delete", { ids }),
    deleteEverything: () => call<{ deleted: string[] }>("DELETE", "/data"),
    falseAlarms: () => call<{ falseAlarms: FalseAlarm[] }>("GET", "/false-alarms").then((r) => r.falseAlarms),
    editFalseAlarm: (id: string, text: string) => call<FalseAlarm>("PATCH", `/false-alarms/${encodeURIComponent(id)}`, { text }),
    removeFalseAlarm: (id: string) => call<{ deleted: string }>("DELETE", `/false-alarms/${encodeURIComponent(id)}`),
  };
}

export interface SafetyHandlers {
  open(): void;
  disconnected(): void;
  health(health: Health): void;
  dialog(summary: DialogSummary): void;
  line(event: { dialogId: string; line: Line }): void;
  run(event: { dialogId: string; run: Run }): void;
  deleted(event: { ids: string[] }): void;
  reset(): void;
  falseAlarms(list: FalseAlarm[]): void;
}

const RECONNECT_MS = 2_000;

export function subscribe(base: string, handlers: SafetyHandlers): () => void {
  let source: EventSource | null = null;
  let reconnect: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  const connect = () => {
    const current = new EventSource(`${base}/events`);
    source = current;
    const on = <T,>(name: string, handle: (data: T) => void) =>
      current.addEventListener(name, (event) => handle(JSON.parse((event as MessageEvent<string>).data) as T));

    current.addEventListener("open", () => handlers.open());
    on<Health>("health", (health) => handlers.health(health));
    on<DialogSummary>("dialog", (summary) => handlers.dialog(summary));
    on<{ dialogId: string; line: Line }>("line", (event) => handlers.line(event));
    on<{ dialogId: string; run: Run }>("run", (event) => handlers.run(event));
    on<{ ids: string[] }>("deleted", (event) => handlers.deleted(event));
    on<object>("reset", () => handlers.reset());
    on<{ falseAlarms: FalseAlarm[] }>("false-alarms", (event) => handlers.falseAlarms(event.falseAlarms));
    current.addEventListener("error", () => {
      if (closed) return;
      handlers.disconnected();
      if (current.readyState === EventSource.CLOSED) reconnect = setTimeout(connect, RECONNECT_MS);
    });
  };

  connect();
  return () => {
    closed = true;
    clearTimeout(reconnect);
    source?.close();
  };
}
