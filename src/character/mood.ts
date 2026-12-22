import type { EventBus } from "../lib/events";
import type { PipelineEvent, StageName } from "../lib/types";

/** What the page knows about the conversation as a whole. */
export type Status = "off" | "live" | "failed";

/**
 * - `resting`: no conversation
 * - `listening`: the floor is the visitor's, nobody is talking
 * - `hearing`: the visitor is talking
 * - `thinking`: the visitor has finished and the reply is not here yet
 * - `speaking`: the reply is playing
 * - `troubled`: the conversation failed
 */
export type Mood = "resting" | "listening" | "hearing" | "thinking" | "speaking" | "troubled";

/** A quick reply should not flash a thoughtful face for a couple of frames. */
const THINK_AFTER_MS = 250;
/** A reply that never comes must not leave the character pondering forever. */
const THINK_AT_MOST_MS = 12_000;
/** Between words the voice drops for a moment; that is still the same speech. */
const VOICE_HOLD_MS = 350;
/** Deepgram reports the visitor's first word right after it stops the playback. */
const BARGE_IN_MS = 60;
/** Microphone level that counts as a voice when there is no detector to ask. */
const VOICE_RMS = 0.03;

/**
 * Reads the mood off the pipeline events the page already emits. It subscribes and never
 * emits: the conversation does not know the character exists.
 *
 * Asked for the mood at a moment instead of announcing changes, so there are no timers to
 * leak and a test is a list of events and a clock.
 */
export class MoodReader {
  /** Goes up by one each time the visitor talks over the reply. */
  interruptions = 0;
  private level = 0;

  private open = new Set<StageName>();
  private hasDetector = false;
  private voiceAt = -Infinity;
  private waitingSince: number | null = null;
  private playbackEndedAt = -Infinity;

  constructor(bus: EventBus) {
    this.release = bus.on((e) => this.apply(e));
  }

  readonly release: () => void;

  /** Loudness of the visitor, 0…1: a detector's score as it is, a raw level scaled up. */
  get heard(): number {
    return this.hasDetector ? this.level : Math.min(1, this.level * 6);
  }

  at(now: number, status: Status): Mood {
    if (status === "failed") return "troubled";
    if (status === "off") return "resting";
    if (this.open.has("playback")) return "speaking";
    if (this.open.has("vad") || now - this.voiceAt < VOICE_HOLD_MS) return "hearing";
    if (this.waitingSince !== null) {
      const waited = now - this.waitingSince;
      if (waited >= THINK_AFTER_MS && waited < THINK_AT_MOST_MS) return "thinking";
    }
    return "listening";
  }

  private apply(e: PipelineEvent): void {
    switch (e.type) {
      case "audio-level":
        this.level = e.rms;
        // ElevenLabs opens the stt lane once and leaves it; only its detector says "voice".
        if (!this.hasDetector && this.open.has("stt") && e.rms > VOICE_RMS) this.voiceAt = e.at;
        break;
      case "turn-start":
        // The floor is open again, so whatever was asked before is answered or dropped.
        this.waitingSince = null;
        break;
      case "stt-result":
        this.waitingSince = performance.now();
        this.voiceAt = -Infinity;
        break;
      case "stage-start":
        this.open.add(e.stage);
        if (e.stage === "vad") {
          this.hasDetector = true;
        } else if (e.stage === "stt" && e.at - this.playbackEndedAt < BARGE_IN_MS) {
          this.interrupted(e.at);
        } else if (e.stage === "llm") {
          this.waitingSince ??= e.at;
        } else if (e.stage === "playback") {
          this.waitingSince = null;
        }
        break;
      case "stage-end":
        this.open.delete(e.stage);
        if (e.stage === "vad") this.voiceAt = e.at;
        if (e.stage === "playback") {
          if (this.open.has("vad")) this.interrupted(e.at);
          else this.playbackEndedAt = e.at;
        }
        break;
      default:
        break;
    }
  }

  private interrupted(at: number): void {
    this.interruptions += 1;
    this.voiceAt = at;
    this.playbackEndedAt = -Infinity;
  }
}
