import type { EventBus } from "../lib/events";
import type { StageName } from "../lib/types";

export type CharacterState = "listening" | "attentive" | "thinking" | "speaking";

const CONFIRM_MS = 90;
const HOLD_MS = 450;
const THINK_MS = 300;
const MAX_THINK_MS = 12_000;
const MAX_ATTENTIVE_MS = 12_000;

export function observeCharacter(bus: EventBus, onChange: (state: CharacterState) => void) {
  let state: CharacterState = "listening";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let resetTimer: ReturnType<typeof setTimeout> | undefined;
  let thinkAt: number | null = null;
  // ElevenLabs can report both signals for one phrase. Deepgram only opens STT.
  const speech = new Set<StageName>();

  function show(next: CharacterState) {
    clearTimeout(timer);
    thinkAt = null;
    if (state === next) return;
    // Rescheduling a reaction must not extend the current pose.
    clearTimeout(resetTimer);
    if (next === "thinking") resetTimer = setTimeout(reset, MAX_THINK_MS);
    if (next === "attentive") resetTimer = setTimeout(reset, MAX_ATTENTIVE_MS);
    state = next;
    onChange(next);
  }

  function reset(next: CharacterState = "listening") {
    speech.clear();
    show(next);
  }

  function schedule(next: CharacterState, delay: number) {
    clearTimeout(timer);
    timer = setTimeout(() => show(next), delay);
  }

  function waitForReply() {
    // A VAD spike can straddle the deadline. Only confirmed speech cancels the wait.
    const now = performance.now();
    thinkAt ??= now + THINK_MS;
    schedule("thinking", Math.max(0, thinkAt - now));
  }

  const unsubscribe = bus.on((event) => {
    if (event.type === "audio-level" || event.type === "llm-token") return;
    if (event.type === "turn-start" || event.type === "stage-error") {
      reset();
      return;
    }
    if (event.type === "stage-start" && event.stage === "playback") {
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
    // Keep the current pose through a fast reply, including synthesis latency.
    if (event.type === "stt-result" || (event.type === "stage-start" && event.stage === "llm")) {
      speech.clear();
      waitForReply();
      return;
    }

    if (event.type !== "stage-start" && event.type !== "stage-end") return;
    if (event.stage !== "vad" && event.stage !== "stt") return;
    if (event.type === "stage-start") {
      speech.add(event.stage);
      if (speech.size === 1) schedule("attentive", CONFIRM_MS);
    } else if (speech.delete(event.stage) && speech.size === 0) {
      clearTimeout(timer);
      if (thinkAt !== null) waitForReply();
      else if (state === "attentive") schedule("listening", HOLD_MS);
    }
  });

  function onVisibilityChange() {
    if (document.hidden && state !== "speaking") reset();
  }

  document.addEventListener("visibilitychange", onVisibilityChange);
  return () => {
    unsubscribe();
    clearTimeout(timer);
    clearTimeout(resetTimer);
    document.removeEventListener("visibilitychange", onVisibilityChange);
  };
}
