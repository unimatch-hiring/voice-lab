import type { EventBus } from "../lib/events";
import type { StageName } from "../lib/types";
import { activity } from "./listener";

export type CharacterState = "listening" | "attentive" | "thinking" | "speaking";

const CONFIRM_MS = 90;
const HOLD_MS = 450;
const THINK_MS = 300;
const MIN_VOICE_MS = 500;
const PAUSE_MS = 650;
const MAX_THINK_MS = 12_000;
const MAX_ATTENTIVE_MS = 12_000;

export interface CharacterMotion {
  input?: number;
  handoff?: "cut" | "ease";
}

export function observeCharacter(
  bus: EventBus,
  onChange: (state: CharacterState) => void,
  motion: CharacterMotion = {},
) {
  let state: CharacterState = "listening";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let resetTimer: ReturnType<typeof setTimeout> | undefined;
  let lastRenewal = -Infinity;
  let thinkAt: number | null = null;
  let firstVoice: number | undefined;
  let sustainedVoice = false;
  // ElevenLabs can report both signals for one phrase. Deepgram only opens STT.
  const speech = new Set<StageName>();

  function show(next: CharacterState) {
    clearTimeout(timer);
    thinkAt = null;
    if (state === next) return;
    // Rescheduling a reaction must not extend the current state.
    clearTimeout(resetTimer);
    if (next === "thinking") resetTimer = setTimeout(reset, MAX_THINK_MS);
    if (next === "attentive") resetTimer = setTimeout(reset, MAX_ATTENTIVE_MS);
    state = next;
    onChange(next);
  }

  function reset(next: CharacterState = "listening") {
    motion.input = 0;
    speech.clear();
    show(next);
  }

  function schedule(next: CharacterState, delay: number) {
    clearTimeout(timer);
    timer = setTimeout(() => show(next), delay);
  }

  function waitForReply(delay = THINK_MS) {
    // A VAD spike can straddle the deadline. Only confirmed speech cancels the wait.
    const now = performance.now();
    thinkAt = Math.min(thinkAt ?? Infinity, now + delay);
    schedule("thinking", Math.max(0, thinkAt - now));
  }

  const unsubscribe = bus.on((event) => {
    if (event.type === "audio-level") {
      if (!document.hidden && state !== "speaking" && state !== "thinking") {
        motion.input = activity(event);
        // ElevenLabs can deliver the transcript and playback together, seconds
        // after VAD ends. Require repeated voice evidence inside the open lane
        // before using the pause as a visual cue. No audio or turn changes.
        if (speech.has("vad") && motion.input >= 0.5) {
          firstVoice ??= event.at;
          if (event.at - firstVoice >= MIN_VOICE_MS) sustainedVoice = true;
        }
        // Renew attention during long answers only on fresh voice evidence.
        if (speech.size && motion.input >= 0.5 && state === "attentive" && event.at - lastRenewal >= 1000) {
          lastRenewal = event.at;
          clearTimeout(resetTimer);
          resetTimer = setTimeout(reset, MAX_ATTENTIVE_MS);
        }
      }
      return;
    }
    if (event.type === "turn-end") {
      motion.handoff = event.interrupted ? "cut" : "ease";
      if (event.interrupted && !document.hidden) {
        reset("attentive");
        schedule("listening", HOLD_MS);
      }
      return;
    }
    // Both providers open the new capture turn synchronously after turn-end.
    if (event.type === "turn-start" && motion.handoff === "cut") return;
    if (event.type === "turn-start" || event.type === "stage-error") {
      // No cut on stage-error: some are non-fatal and the reply keeps playing.
      // A fatal one stops the session, and the source then returns null anyway.
      reset();
      return;
    }
    if (event.type === "stage-start" && event.stage === "playback") {
      motion.handoff = undefined;
      reset("speaking");
      return;
    }
    if (event.type === "stage-end" && event.stage === "playback") {
      reset();
      return;
    }
    // The microphone can pick up the agent. A real barge-in ends playback.
    if (state === "speaking" || document.hidden) return;

    // A second transcript can arrive while the original LLM lane is still open.
    // Keep the current state through a fast reply, including synthesis latency.
    if (event.type === "stt-result" || (event.type === "stage-start" && event.stage === "llm")) {
      motion.input = 0;
      speech.clear();
      waitForReply();
      return;
    }

    if (event.type !== "stage-start" && event.type !== "stage-end") return;
    if (event.stage !== "vad" && event.stage !== "stt") return;
    if (event.type === "stage-start") {
      if (event.stage === "vad") {
        firstVoice = undefined;
        sustainedVoice = false;
      }
      speech.add(event.stage);
      if (speech.size === 1) schedule("attentive", CONFIRM_MS);
    } else if (speech.delete(event.stage) && speech.size === 0) {
      motion.input = 0;
      clearTimeout(timer);
      if (thinkAt !== null) schedule("thinking", Math.max(0, thinkAt - performance.now()));
      else if (event.stage === "vad" && sustainedVoice && state === "attentive") waitForReply(PAUSE_MS);
      else if (state === "attentive") schedule("listening", HOLD_MS);
    }
  });

  function onVisibilityChange() {
    if (!document.hidden) return;
    if (state !== "speaking") reset();
  }

  document.addEventListener("visibilitychange", onVisibilityChange);
  return () => {
    unsubscribe();
    motion.handoff = undefined;
    motion.input = 0;
    clearTimeout(timer);
    clearTimeout(resetTimer);
    document.removeEventListener("visibilitychange", onVisibilityChange);
  };
}
