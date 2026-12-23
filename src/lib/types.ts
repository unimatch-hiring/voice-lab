export type StageName = "capture" | "vad" | "stt" | "llm" | "tts" | "playback";

export const STAGE_ORDER: readonly StageName[] = [
  "capture", "vad", "stt", "llm", "tts", "playback",
] as const;

/** Per-stage TTFB + usage for one conversational turn. Shape carried over from voice-poc. */
export interface TurnMetrics {
  stages: Partial<Record<StageName, number>>;
  /** Wall-clock time the turn's stages covered; less than their sum when they overlap. */
  totalMs: number;
  llmTokens: number;
  ttsChars: number;
}

export interface SttWord {
  text: string;
  /** Seconds from the start of the audio. */
  start: number;
  end: number;
  /** 0..1. Scribe reports it per word, not per phrase. */
  confidence: number;
}

export interface SttResult {
  text: string;
  words: SttWord[];
}

export type PipelineEvent =
  | { type: "turn-start"; at: number }
  | { type: "stage-start"; stage: StageName; at: number }
  | { type: "stage-end"; stage: StageName; at: number; ttfbMs: number }
  | { type: "stage-error"; stage: StageName; at: number; message: string }
  | { type: "stt-result"; result: SttResult }
  // `at` is mandatory: without it token rate is measured by arrival time,
  // i.e. by the transport rather than by the model.
  | { type: "llm-token"; token: string; at: number }
  /** A complete agent reply, for providers that report it as one message. */
  | { type: "agent-reply"; text: string; at: number }
  /** The record of what the agent said: every complete reply, streamed or not. */
  | { type: "agent-said"; text: string; at: number }
  /** The user cut the agent off: only `text` of the `original` reply was heard. */
  | { type: "agent-corrected"; original: string; text: string; at: number }
  /** The user started or stopped speaking, before anything is recognised. */
  | { type: "speech"; speaking: boolean; at: number }
  // Input audio level, ~100 Hz. Emitted by capture with a live mic; offline there
  // are no such events and the scene shows 0.
  | { type: "audio-level"; rms: number; at: number }
  | { type: "turn-end"; at: number; metrics: TurnMetrics };
