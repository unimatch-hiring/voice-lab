import type { EventBus } from "../events";
import type { Line } from "./outbox";

/** The server's limit for one line. */
const MAX_TEXT = 4000;
/** Speech that ended this long ago without a word was a cough or a noise, not a cut-off phrase. */
const HEARD_MS = 5_000;
/** An engine that never says when speech ended: after this long it was not speech either. */
const SPEAKING_MS = 60_000;

/** One reply is one line, however many messages the engine splits it into. */
interface Reply {
  line: Line;
  parts: string[];
  /** The last part was pieced together from tokens; the full message may still come. */
  partial: boolean;
}

/** Turns the event stream into numbered lines for the safety server. */
export class Collector {
  private conversationId = crypto.randomUUID();
  private seq = 0;
  /** Newest last. Two, because a correction may come after the next reply has begun. */
  private replies: Reply[] = [];
  private replyOpen = false;
  private tokens = "";
  private speech: { since: number; endedAt: number | null } | null = null;
  /** This engine reports speech, so silence from it means that nothing is being said. */
  private reportsSpeech = false;
  private waiters = new Set<() => void>();

  constructor(
    private send: (line: Line) => void,
    private now: () => number = () => Date.now(),
  ) {}

  attach(bus: EventBus): () => void {
    return bus.on((e) => {
      switch (e.type) {
        case "speech":
          this.reportsSpeech = true;
          if (e.speaking) this.speech = { since: this.now(), endedAt: null };
          else if (this.speech) this.speech.endedAt = this.now();
          break;
        case "stt-result":
          this.childSaid(e.result.text.trim());
          break;
        case "llm-token":
          this.tokens += e.token;
          break;
        case "agent-said":
          this.tokens = "";
          this.agentSaid(e.text.trim(), false);
          break;
        case "agent-corrected":
          this.correct(e.original.trim(), e.text.trim());
          break;
      }
    });
  }

  /** A new conversation: nothing in it belongs with what was said before. */
  begin(): void {
    this.conversationId = crypto.randomUUID();
    this.seq = 0;
    this.replies = [];
    this.replyOpen = false;
    this.tokens = "";
    this.speech = null;
    this.reportsSpeech = false;
  }

  /** The conversation is over or the page is closing: sends what never got its final message. */
  end(): void {
    this.flushTokens();
    const { speech } = this;
    this.speech = null;
    if (!speech) return;
    const isCutOff = speech.endedAt === null ? this.now() - speech.since < SPEAKING_MS : this.now() - speech.endedAt < HEARD_MS;
    if (isCutOff) this.send(this.line("child", "", "unrecognised"));
  }

  /** Resolves with the next recognised text, at once if none is on its way, or after `ms`. */
  lastText(ms: number): Promise<void> {
    if (this.reportsSpeech && !this.speech) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.waiters.delete(done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      this.waiters.add(done);
    });
  }

  private line(speaker: Line["speaker"], text: string, kind: Line["kind"] = "speech"): Line {
    return { id: crypto.randomUUID(), conversationId: this.conversationId, seq: this.seq++, speaker, kind, text, rev: 0, at: this.now() };
  }

  private childSaid(text: string): void {
    this.speech = null;
    if (text) {
      this.flushTokens();
      this.replyOpen = false;
      for (let i = 0; i < text.length; i += MAX_TEXT) {
        const part = text.slice(i, i + MAX_TEXT);
        if (part.trim()) this.send(this.line("child", part));
      }
    }
    for (const done of [...this.waiters]) done();
  }

  private flushTokens(): void {
    const text = this.tokens.trim();
    this.tokens = "";
    if (text) this.agentSaid(text, true);
  }

  private agentSaid(text: string, partial: boolean): void {
    if (!text) return;
    const last = this.replies.at(-1);
    if (last?.partial && text.startsWith(last.parts.at(-1)!)) {
      last.parts[last.parts.length - 1] = text;
      last.partial = partial;
      this.resend(last);
    } else if (last && this.replyOpen) {
      last.parts.push(text);
      last.partial = partial;
      this.resend(last);
    } else {
      const reply = { line: this.line("agent", text.slice(0, MAX_TEXT)), parts: [text], partial };
      this.replies = [...this.replies.slice(-1), reply];
      this.replyOpen = true;
      this.send(reply.line);
    }
  }

  private correct(original: string, text: string): void {
    for (const reply of [...this.replies].reverse()) {
      const i = reply.parts.lastIndexOf(original);
      if (i === -1) continue;
      reply.parts[i] = text;
      this.resend(reply);
      return;
    }
  }

  private resend(reply: Reply): void {
    // Cut off before the first word: the server takes no empty speech.
    const text = reply.parts.filter(Boolean).join(" ").slice(0, MAX_TEXT) || "…";
    reply.line = { ...reply.line, text, rev: reply.line.rev + 1 };
    this.send(reply.line);
  }
}
