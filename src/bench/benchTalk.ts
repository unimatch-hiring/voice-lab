import type { EventBus } from "../lib/events";
import type { Status } from "../character/mood";
import type { StageName } from "../lib/types";
import { Desmoother, mouthLevel, resampleToSdkLayout } from "../lib/mouthLevel";

/** Plays a recording and reports when it is over; resolves early when stopped. */
export interface Player {
  play(clip: string): Promise<void>;
  stop(): void;
  /** Spectrum of what is playing, in the layout the live session hands out, or null. */
  spectrum(): Uint8Array | null;
}

export const REPLY = "ru-long";
export const VISITOR = "ru-plosives";

const LEVEL_EVERY_MS = 40;

/**
 * A conversation without a microphone or a key: recordings for both voices, and on the bus
 * the same events in the same order as an engine sends them. The character cannot tell.
 */
export class BenchTalk {
  status: Status = "off";
  /** Which voice the recording playing now stands for. */
  private voice: "agent" | "visitor" | null = null;
  /** Bumped by every command, so an earlier one notices it has been overtaken. */
  private take = 0;
  private open = new Set<StageName>();

  constructor(
    private readonly bus: EventBus,
    private readonly player: Player,
    private readonly wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
  ) {}

  /** What the mouth reads: only the agent's voice moves it. */
  readonly mouth = () => (this.voice === "agent" ? this.player.spectrum() : null);

  rest(): void {
    this.cut();
    this.status = "off";
  }

  listen(): void {
    this.cut();
    this.status = "live";
  }

  fail(): void {
    this.cut();
    this.status = "failed";
  }

  async visitor(): Promise<boolean> {
    this.listen();
    return this.hearVisitor(this.take);
  }

  think(): void {
    this.listen();
    this.bus.emit({ type: "stt-result", result: { text: "", words: [] } });
    this.start("llm");
  }

  async reply(): Promise<boolean> {
    const thinking = this.open.has("llm");
    if (!thinking) this.listen();
    this.end("llm");
    const take = ++this.take;
    this.start("playback");
    this.voice = "agent";
    await this.player.play(REPLY);
    if (take !== this.take) return false;
    this.voice = null;
    this.end("playback");
    return true;
  }

  /** The visitor talks over the reply; with no reply playing there is nothing to interrupt. */
  async interrupt(): Promise<boolean> {
    if (!this.open.has("playback")) return false;
    const take = ++this.take;
    this.start("vad");
    this.player.stop();
    this.voice = null;
    this.end("playback");
    return this.hearVisitor(take);
  }

  /**
   * A conversation from hello to goodbye. It ends the way a good one does: a failure at the
   * end of a demo reads as the demo failing, so that state has only its own button.
   */
  async whole(): Promise<void> {
    this.rest();
    let take = this.take;
    const pause = async (ms: number) => {
      await this.wait(ms);
      return take === this.take;
    };
    if (!(await pause(1200))) return;
    this.listen();
    take = this.take;
    if (!(await pause(1600))) return;
    if (!(await this.visitor())) return;
    this.think();
    take = this.take;
    if (!(await pause(3200))) return;
    const spoken = this.reply();
    take = this.take;
    if (!(await pause(6500))) return;
    if (!(await this.interrupt())) return;
    await spoken;
    this.think();
    take = this.take;
    if (!(await pause(1400))) return;
    if (!(await this.reply())) return;
    take = this.take;
    if (!(await pause(2000))) return;
    this.rest();
  }

  private async hearVisitor(take: number): Promise<boolean> {
    this.voice = "visitor";
    const levels = setInterval(() => {
      if (take !== this.take) return;
      const spectrum = this.player.spectrum();
      const level = spectrum ? Math.min(1, mouthLevel(spectrum) * 2) : 0;
      if (level > 0.2) this.start("vad");
      this.bus.emit({ type: "audio-level", rms: level, at: performance.now() });
    }, LEVEL_EVERY_MS);
    await this.player.play(VISITOR);
    clearInterval(levels);
    if (take !== this.take) return false;
    this.voice = null;
    this.end("vad");
    return true;
  }

  private cut(): void {
    this.take += 1;
    this.player.stop();
    this.voice = null;
    for (const stage of [...this.open]) this.end(stage);
    this.bus.emit({ type: "turn-start", at: performance.now() });
  }

  private start(stage: StageName): void {
    if (this.open.has(stage)) return;
    this.open.add(stage);
    this.bus.emit({ type: "stage-start", stage, at: performance.now() });
  }

  private end(stage: StageName): void {
    if (!this.open.delete(stage)) return;
    this.bus.emit({ type: "stage-end", stage, at: performance.now(), ttfbMs: 0 });
  }
}

/** The browser half: one audio element through an analyser set up like the SDK's own. */
export function createPlayer(base: string): Player & { close(): void } {
  const audio = new Audio();
  let ctx: AudioContext | null = null;
  let node: AnalyserNode | null = null;
  let bytes = new Uint8Array(new ArrayBuffer(0));
  let sharpen = new Desmoother();
  let finish: (() => void) | null = null;
  // Two readers a frame would run the filter twice, see `Desmoother`.
  let readAt = -1;
  let latest: Uint8Array | null = null;

  const stop = () => {
    audio.pause();
    finish?.();
    finish = null;
    latest = null;
  };

  return {
    async play(clip) {
      stop();
      if (!ctx) {
        ctx = new AudioContext();
        node = ctx.createAnalyser();
        node.fftSize = 2048;
        node.smoothingTimeConstant = 0.8;
        ctx.createMediaElementSource(audio).connect(node);
        node.connect(ctx.destination);
        bytes = new Uint8Array(new ArrayBuffer(node.frequencyBinCount));
      }
      const over = new Promise<void>((done) => {
        finish = done;
      });
      audio.src = `${base}fixtures/fx-${clip}.mp3`;
      audio.onended = stop;
      audio.onerror = stop;
      sharpen = new Desmoother();
      await ctx.resume();
      await audio.play().catch(() => stop());
      return over;
    },
    stop,
    spectrum() {
      if (!ctx || !node || audio.paused) return null;
      const now = performance.now();
      if (!latest || now - readAt > 8) {
        node.getByteFrequencyData(bytes);
        latest = sharpen.apply(resampleToSdkLayout(bytes, ctx.sampleRate));
        readAt = now;
      }
      return latest;
    },
    close() {
      stop();
      void ctx?.close();
    },
  };
}
