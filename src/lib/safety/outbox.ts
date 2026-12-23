/** One line of the conversation, as `POST /lines` takes it. */
export interface Line {
  id: string;
  conversationId: string;
  seq: number;
  speaker: "child" | "agent";
  /** `unrecognised`: the child was speaking when the conversation ended; `text` is empty. */
  kind: "speech" | "unrecognised";
  text: string;
  /** Raised when the agent's reply changes; the server keeps the highest. */
  rev: number;
  at: number;
}

/** `off`: this page has no safety server. `offline`: it has one, and it is not answering. */
export type Monitoring = "off" | "connecting" | "on" | "offline";

const PREFIX = "safety-line:";
const MAX_LINES = 500;
const MAX_AGE_MS = 24 * 3600_000;
const RETRY_MS = 5_000;
const HEALTH_MS = 30_000;
const TIMEOUT_MS = 10_000;
/** The server will never take these; sending them again would only block the rest. */
const REFUSED = [400, 410, 413, 415];

/** A key per line, so that two open tabs never overwrite each other's queue. */
function stored(): Line[] {
  const lines: Line[] = [];
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(PREFIX)) continue;
      try {
        lines.push(JSON.parse(localStorage.getItem(key)!) as Line);
      } catch {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // No storage in this browser: lines are held in memory only.
  }
  return lines.sort((a, b) => a.at - b.at || a.seq - b.seq);
}

const forget = (id: string) => {
  try {
    localStorage.removeItem(PREFIX + id);
  } catch {
    // Nothing was stored.
  }
};

/** Drops what this browser still holds from before `at`; the server would refuse it anyway. */
export function clearOutbox(at: number): void {
  for (const line of stored()) if (line.at <= at) forget(line.id);
}

/** Holds every line until the server has it on disk, through reloads and a server that is down. */
export class Outbox {
  private memory = new Map<string, Line>();
  private sending = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private state: Monitoring = "connecting";

  constructor(
    private url: string,
    private onState: (state: Monitoring) => void = () => {},
  ) {}

  start(): void {
    this.running = true;
    void this.tick();
  }

  stop(): void {
    this.running = false;
    clearTimeout(this.timer);
  }

  add(line: Line): void {
    try {
      localStorage.setItem(PREFIX + line.id, JSON.stringify(line));
    } catch {
      this.memory.set(line.id, line);
    }
    const waiting = this.waiting();
    for (const old of waiting.slice(0, Math.max(0, waiting.length - MAX_LINES))) this.drop(old.id);
    void this.send(line);
  }

  private waiting(): Line[] {
    return [...stored(), ...this.memory.values()];
  }

  private drop(id: string): void {
    forget(id);
    this.memory.delete(id);
  }

  private setState(state: Monitoring): void {
    if (state === this.state) return;
    this.state = state;
    if (this.running) this.onState(state);
  }

  /** True once the line needs no more sending. */
  private async send(line: Line): Promise<boolean> {
    const key = `${line.id}:${line.rev}`;
    if (this.sending.has(key)) return true;
    this.sending.add(key);
    try {
      const response = await fetch(`${this.url}/lines`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(line),
        // The request outlives the tab: the child may close it right after speaking.
        keepalive: true,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const refused = REFUSED.includes(response.status);
      if (!response.ok && !refused) throw new Error(String(response.status));
      if (refused && response.status !== 410) console.warn("the safety server refused a line", response.status);
      // A newer revision may have been queued meanwhile; that one is still to go.
      if (!this.waiting().some((l) => l.id === line.id && l.rev > line.rev)) this.drop(line.id);
      this.setState("on");
      return true;
    } catch {
      this.setState("offline");
      return false;
    } finally {
      this.sending.delete(key);
    }
  }

  private async tick(): Promise<void> {
    const tooOld = Date.now() - MAX_AGE_MS;
    const waiting = this.waiting().filter((line) => line.at >= tooOld || void this.drop(line.id));
    for (const line of waiting) if (!(await this.send(line))) break;
    if (!waiting.length) {
      const ok = await fetch(`${this.url}/health`, { signal: AbortSignal.timeout(TIMEOUT_MS) }).then((r) => r.ok, () => false);
      this.setState(ok ? "on" : "offline");
    }
    if (!this.running) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.tick(), this.state === "on" ? HEALTH_MS : RETRY_MS);
  }
}
