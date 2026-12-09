import type { EventBus } from "../events";
import type { Memory } from "../memory";
import type { Transport } from "../transport";
import type { TurnMetrics } from "../types";

/** Which managed service runs the conversation. Chosen per key, in the admin page. */
export type Engine = "elevenlabs" | "deepgram";

export interface SessionDeps {
  bus: EventBus;
  transport: Transport;
  /** Called when a turn completes, with what each stage cost. */
  onTurn: (metrics: TurnMetrics) => void;
  /**
   * The conversation ended. `reason` says who ended it: the user pressed stop, the agent
   * decided it was done, or the connection failed.
   */
  onEnded: (reason: "user" | "agent" | "error", message?: string) => void;
  /** What the agent remembers about the child between sessions. Absent: nothing is. */
  memory?: Memory;
}

/** What the page drives, whichever engine is underneath. */
export interface VoiceSession {
  readonly isRunning: boolean;
  /** The spectrum of the audio playing right now, or null when nothing is. */
  mouthSpectrum(): Uint8Array | null;
  start(): Promise<void>;
  stop(): Promise<void>;
}
