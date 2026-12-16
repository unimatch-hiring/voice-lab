import type { EventBus } from "../events";
import type { Engine } from "../pipeline/session";

export type ConversationEnding = "user" | "agent" | "error";
type Speaker = "child" | "agent";

export interface DialogRecorderDeps {
  fetch?: typeof fetch;
  sendBeacon?: (url: string, data: Blob) => boolean;
  addPageHideListener?: (listener: () => void) => void;
  retryDelayMs?: number;
}

interface Conversation {
  engine: Engine;
  dialogId: string | null;
  off: boolean;
  queue: Promise<void>;
}

const RETRIES = 3;
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class DialogRecorder {
  private conversation: Conversation | null = null;
  private readonly fetch: typeof fetch;
  private readonly sendBeacon: (url: string, data: Blob) => boolean;
  private readonly retryDelayMs: number;

  constructor(
    bus: EventBus,
    private readonly base: string,
    deps: DialogRecorderDeps = {},
  ) {
    this.fetch = deps.fetch ?? ((input, init) => fetch(input, init));
    this.sendBeacon = deps.sendBeacon ?? ((url, data) => navigator.sendBeacon(url, data));
    this.retryDelayMs = deps.retryDelayMs ?? 1_000;
    const addPageHideListener =
      deps.addPageHideListener ?? ((listener) => window.addEventListener("pagehide", listener));
    addPageHideListener(() => this.endOnPageHide());

    bus.on((event) => {
      if (event.type === "stt-result") this.record("child", event.result.text);
      else if (event.type === "agent-final") this.record("agent", event.text);
    });
  }

  start(engine: Engine): void {
    this.conversation = { engine, dialogId: null, off: false, queue: Promise.resolve() };
  }

  stop(endedBy: ConversationEnding): void {
    const conversation = this.conversation;
    if (!conversation) return;
    this.conversation = null;
    this.enqueue(conversation, async () => {
      if (!conversation.dialogId) return;
      const response = await this.post(`/dialogs/${conversation.dialogId}/end`, { endedBy });
      if (!response.ok) throw new Error(`ending the dialog answered ${response.status}`);
    });
  }

  private record(speaker: Speaker, text: string): void {
    const conversation = this.conversation;
    const clean = text.trim();
    if (!conversation || !clean) return;
    this.enqueue(conversation, () => this.postLine(conversation, { speaker, text: clean }));
  }

  private enqueue(conversation: Conversation, task: () => Promise<void>): void {
    conversation.queue = conversation.queue.then(async () => {
      if (conversation.off) return;
      try {
        await task();
      } catch (error) {
        conversation.off = true;
        console.warn("Recording of this conversation for the parent page stopped:", error);
      }
    });
  }

  private async postLine(conversation: Conversation, line: { speaker: Speaker; text: string }) {
    conversation.dialogId ??= await this.createDialog(conversation.engine);
    let response = await this.post(`/dialogs/${conversation.dialogId}/lines`, line);
    if (response.status === 409) {
      conversation.dialogId = await this.createDialog(conversation.engine);
      response = await this.post(`/dialogs/${conversation.dialogId}/lines`, line);
    }
    if (!response.ok) throw new Error(`storing a line answered ${response.status}`);
  }

  private async createDialog(engine: Engine): Promise<string> {
    const response = await this.post("/dialogs", { engine });
    if (!response.ok) throw new Error(`creating a dialog answered ${response.status}`);
    const { id } = (await response.json()) as { id: string };
    return id;
  }

  private async post(path: string, body: unknown): Promise<Response> {
    for (let attempt = 0; ; attempt += 1) {
      const response = await this.fetch(`${this.base}${path}`, this.jsonPost(body)).catch(
        (error: unknown) => (error instanceof Error ? error : new Error(String(error))),
      );
      const transient = response instanceof Error || response.status >= 500;
      if (!transient) return response;
      if (attempt === RETRIES) throw response instanceof Error ? response : new Error(`${path} answered ${response.status}`);
      await delay(this.retryDelayMs);
    }
  }

  private jsonPost(body: unknown): RequestInit {
    return { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
  }

  private endOnPageHide(): void {
    const dialogId = this.conversation?.off ? null : this.conversation?.dialogId;
    if (!dialogId) return;
    const body = new Blob([JSON.stringify({ endedBy: "pagehide" })], { type: "application/json" });
    this.sendBeacon(`${this.base}/dialogs/${dialogId}/end`, body);
  }
}
