import type { EventBus } from "../lib/events";
import type { StageName } from "../lib/types";
import { expressionOf, type Expression } from "./expression";
import { Listener, activity } from "./listener";

export type CharacterState = "listening" | "attentive" | "thinking" | "speaking";

const CONFIRM_MS = 90;
const HOLD_MS = 450;
const THINK_MS = 300;
const MAX_THINK_MS = 12_000;
const MAX_ATTENTIVE_MS = 12_000;

export interface CharacterMotion {
  expression?: Expression;
  input?: number;
  nodAt?: number;
  handoff?: "cut" | "ease";
}

export function observeCharacter(
  bus: EventBus,
  onChange: (state: CharacterState) => void,
  motion: CharacterMotion = {},
) {
  const listener = new Listener(() => { motion.nodAt = performance.now(); });
  let reply = "";
  let state: CharacterState = "listening";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let resetTimer: ReturnType<typeof setTimeout> | undefined;
  let lastRenewal = -Infinity;
  let sampled = false;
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

  function clearReply() {
    reply = "";
    motion.expression = undefined;
  }

  function cancelGesture() {
    listener.reset();
    motion.input = 0;
    motion.nodAt = undefined;
  }

  function reset(next: CharacterState = "listening") {
    cancelGesture();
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
    if (event.type === "agent-reply" || event.type === "llm-token") {
      if (document.hidden) return;
      // Text may lead playback or arrive mid-sentence. Keep just this turn.
      reply = (event.type === "agent-reply" ? event.text : reply + event.token).slice(-1024);
      if (state === "speaking") motion.expression = expressionOf(reply);
      return;
    }
    if (event.type === "audio-level") {
      if (speech.size && !document.hidden) {
        sampled = true;
        motion.input = activity(event);
        if (motion.input >= 0.5) {
          listener.voice();
          // Renew attention during long answers only on fresh voice evidence.
          if (state === "attentive" && event.at - lastRenewal >= 1000) {
            lastRenewal = event.at;
            clearTimeout(resetTimer);
            resetTimer = setTimeout(reset, MAX_ATTENTIVE_MS);
          }
        } else listener.quiet();
      }
      return;
    }
    if (event.type === "turn-end") {
      clearReply();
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
      clearReply();
      reset();
      return;
    }
    if (event.type === "stage-start" && event.stage === "playback") {
      motion.handoff = undefined;
      motion.expression = expressionOf(reply);
      reset("speaking");
      return;
    }
    if (event.type === "stage-end" && event.stage === "playback") {
      clearReply();
      reset();
      return;
    }
    // The microphone can pick up the agent. A real barge-in ends playback.
    if (state === "speaking" || document.hidden) return;

    // A second transcript can arrive while the original LLM lane is still open.
    // Keep the current pose through a fast reply, including synthesis latency.
    if (event.type === "stt-result" || (event.type === "stage-start" && event.stage === "llm")) {
      clearReply();
      cancelGesture();
      speech.clear();
      waitForReply();
      return;
    }

    if (event.type !== "stage-start" && event.type !== "stage-end") return;
    if (event.stage !== "vad" && event.stage !== "stt") return;
    if (event.type === "stage-start") {
      if (!speech.size) {
        sampled = false;
        listener.voice();
      }
      speech.add(event.stage);
      if (speech.size === 1) schedule("attentive", CONFIRM_MS);
    } else if (speech.delete(event.stage) && speech.size === 0) {
      motion.input = 0;
      if (!sampled) listener.endLane();
      listener.quiet();
      clearTimeout(timer);
      if (thinkAt !== null) waitForReply();
      else if (state === "attentive") schedule("listening", HOLD_MS);
    }
  });

  function onVisibilityChange() {
    if (!document.hidden) return;
    clearReply();
    if (state !== "speaking") reset();
  }

  document.addEventListener("visibilitychange", onVisibilityChange);
  return () => {
    unsubscribe();
    clearReply();
    motion.handoff = undefined;
    cancelGesture();
    clearTimeout(timer);
    clearTimeout(resetTimer);
    document.removeEventListener("visibilitychange", onVisibilityChange);
  };
}
