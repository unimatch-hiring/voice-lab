import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { EventBus } from "../lib/events";
import type { StageName } from "../lib/types";
import { observeCharacter, type CharacterState } from "./characterModel";

let bus: EventBus;
let changes: CharacterState[];
let stop: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  bus = new EventBus();
  changes = [];
  stop = observeCharacter(bus, (state) => changes.push(state));
});

afterEach(() => {
  stop();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function start(stage: StageName) {
  bus.emit({ type: "stage-start", stage, at: performance.now() });
}

function end(stage: StageName) {
  bus.emit({ type: "stage-end", stage, at: performance.now(), ttfbMs: 0 });
}

test("ignores mic levels and brief VAD spikes", () => {
  bus.emit({ type: "audio-level", at: 0, rms: 1 });
  start("vad");
  vi.advanceTimersByTime(50);
  end("vad");
  vi.advanceTimersByTime(500);
  expect(changes).toEqual([]);
});

test("holds attention between words and while either speech signal is open", () => {
  start("vad");
  vi.advanceTimersByTime(100);
  expect(changes).toEqual(["attentive"]);
  end("vad");
  vi.advanceTimersByTime(350);
  start("vad");
  start("stt");
  end("vad");
  vi.advanceTimersByTime(1000);
  end("stt");
  vi.advanceTimersByTime(400);
  expect(changes).toEqual(["attentive"]);
  vi.advanceTimersByTime(100);
  expect(changes).toEqual(["attentive", "listening"]);
});

test("attention expires after 12 seconds even if a speech signal stays open", () => {
  start("vad");
  vi.advanceTimersByTime(90);
  vi.advanceTimersByTime(11_999);
  expect(changes).toEqual(["attentive"]);
  vi.advanceTimersByTime(1);
  expect(changes).toEqual(["attentive", "listening"]);

  // The stale VAD signal must not block the next utterance.
  start("stt");
  vi.advanceTimersByTime(90);
  expect(changes.at(-1)).toBe("attentive");
});

test("thinking expires after 12 seconds even if the reply is still pending", () => {
  start("llm");
  vi.advanceTimersByTime(300);
  vi.advanceTimersByTime(6_000);
  bus.emit({ type: "stt-result", result: { text: "test", words: [] } });
  vi.advanceTimersByTime(5_999);
  expect(changes).toEqual(["thinking"]);
  vi.advanceTimersByTime(1);
  expect(changes).toEqual(["thinking", "listening"]);
});

test("a fast reply goes straight from attention to playback", () => {
  start("stt");
  vi.advanceTimersByTime(100);
  end("stt");
  start("llm");
  vi.advanceTimersByTime(250);
  end("llm");
  start("tts");
  start("playback");
  vi.advanceTimersByTime(1000);
  end("tts");
  expect(changes).toEqual(["attentive", "speaking"]);
  end("playback");
  expect(changes.at(-1)).toBe("listening");
});

test("a brief VAD spike across the thinking threshold neither interrupts nor restarts the wait", () => {
  start("llm");
  vi.advanceTimersByTime(270);
  start("vad");
  vi.advanceTimersByTime(50);
  expect(changes).toEqual([]);
  end("vad");
  vi.advanceTimersByTime(1);
  expect(changes).toEqual(["thinking"]);
});

test("waits for audible playback even if synthesis has already started", () => {
  start("vad");
  vi.advanceTimersByTime(100);
  start("llm");
  end("vad");
  end("llm");
  start("tts");
  vi.advanceTimersByTime(299);
  expect(changes).toEqual(["attentive"]);
  vi.advanceTimersByTime(1);
  expect(changes.at(-1)).toBe("thinking");
  start("playback");
  start("vad");
  vi.advanceTimersByTime(12_000);
  expect(changes).toEqual(["attentive", "thinking", "speaking"]);
});

test.each(["vad", "stt"] as const)("%s cancels both pending and visible thinking", (stage) => {
  start("llm");
  vi.advanceTimersByTime(280);
  start(stage);
  vi.advanceTimersByTime(500);
  expect(changes).toEqual(["attentive"]);
  end(stage);
  bus.emit({ type: "stt-result", result: { text: "test", words: [] } });
  vi.advanceTimersByTime(300);
  expect(changes.at(-1)).toBe("thinking");
  start(stage);
  vi.advanceTimersByTime(100);
  expect(changes.at(-1)).toBe("attentive");
});

test("Deepgram barge-in starts listening to STT after playback ends", () => {
  start("playback");
  end("playback");
  bus.emit({ type: "turn-start", at: 0 });
  start("capture");
  start("stt");
  vi.advanceTimersByTime(100);
  expect(changes).toEqual(["speaking", "listening", "attentive"]);
});

test("an error clears the current state and pending reaction", () => {
  start("vad");
  vi.advanceTimersByTime(100);
  start("llm");
  bus.emit({ type: "stage-error", stage: "llm", at: 100, message: "test" });
  vi.advanceTimersByTime(1000);
  expect(changes).toEqual(["attentive", "listening"]);
});

test("hiding the page discards delayed reactions", () => {
  start("llm");
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  document.dispatchEvent(new Event("visibilitychange"));
  start("vad");
  vi.advanceTimersByTime(1000);
  expect(changes).toEqual([]);
});

test("teardown cancels timers and unsubscribes from the bus", () => {
  start("llm");
  stop();
  start("stt");
  vi.advanceTimersByTime(1000);
  expect(changes).toEqual([]);
  expect(vi.getTimerCount()).toBe(0);
});

function answer(ms: number, kind: "rms" | "vad" | "volume", rms: number) {
  for (let t = 0; t <= ms; t += 50) {
    bus.emit({ type: "audio-level", kind, rms, at: performance.now() });
    vi.advanceTimersByTime(50);
  }
}

test("fresh speech renews attention, but silence still expires", () => {
  start("stt");
  answer(13_000, "rms", 0.04);
  expect(changes).toEqual(["attentive"]);
  answer(12_000, "rms", 0);
  expect(changes).toEqual(["attentive", "listening"]);
});

test("only a confirmed interruption cuts playback and holds attention across turn-start", () => {
  stop();
  const motion: import("./characterModel").CharacterMotion = {};
  stop = observeCharacter(bus, s => changes.push(s), motion);
  const metrics = { stages: {}, totalMs: 0, llmTokens: 0, ttsChars: 0 };
  start("playback");
  answer(100, "vad", 1);
  expect(motion.handoff).toBeUndefined();
  end("playback");
  bus.emit({ type: "turn-end", at: 150, interrupted: true, metrics });
  bus.emit({ type: "turn-start", at: 150 });
  expect(changes.at(-1)).toBe("attentive");
  expect(motion.handoff).toBe("cut");
  vi.advanceTimersByTime(500);
  expect(changes.at(-1)).toBe("listening");
  start("playback");
  expect(motion.handoff).toBeUndefined();
  end("playback");
  bus.emit({ type: "turn-end", at: 650, metrics });
  bus.emit({ type: "turn-start", at: 650 });
  expect(motion.handoff).toBe("ease");
  expect(changes.at(-1)).toBe("listening");
});

test("the microphone meter normalizes each source without opening a speech lane", () => {
  stop();
  const motion: import("./characterModel").CharacterMotion = {};
  stop = observeCharacter(bus, () => {}, motion);
  answer(50, "rms", 1);
  expect(motion.input).toBe(1);
  expect(changes).toEqual([]);
  start("stt");
  for (const [kind, level] of [["vad", 0.5], ["volume", 0.12], ["rms", 0.03]] as const) {
    answer(50, kind, level);
    expect(motion.input).toBeCloseTo(0.5);
  }
  answer(50, "rms", 0.9);
  expect(motion.input).toBe(1);
  start("playback");
  answer(50, "vad", 1);
  expect(motion.input).toBe(0);
});

test("a non-fatal error during a reply does not silence the mouth", () => {
  // ElevenLabs reports server and client-tool errors while the reply keeps playing.
  stop();
  const motion: import("./characterModel").CharacterMotion = {};
  stop = observeCharacter(bus, () => {}, motion);
  start("playback");
  bus.emit({ type: "stage-error", stage: "playback", at: 1, message: "Server error" });
  expect(motion.handoff).not.toBe("cut");
});

test("sustained VAD bridges the gap before a late transcript and immediate playback", () => {
  start("vad");
  answer(1300, "volume", 0.15);
  end("vad");
  vi.advanceTimersByTime(500);
  expect(changes).toEqual(["attentive"]);
  vi.advanceTimersByTime(4700);
  expect(changes).toEqual(["attentive", "thinking"]);
  start("llm");
  bus.emit({ type: "stt-result", result: { text: "Hello", words: [] } });
  vi.advanceTimersByTime(41);
  start("playback");
  vi.advanceTimersByTime(1000);
  expect(changes).toEqual(["attentive", "thinking", "speaking"]);
});

test("a short noise or a pause within a phrase does not trigger a thinking pose", () => {
  start("vad");
  answer(200, "vad", 1);
  end("vad");
  vi.advanceTimersByTime(1000);
  expect(changes).toEqual(["attentive", "listening"]);
  start("vad");
  answer(1100, "vad", 1);
  end("vad");
  vi.advanceTimersByTime(450);
  start("vad");
  answer(500, "vad", 1);
  expect(changes).toEqual(["attentive", "listening", "attentive"]);
  end("vad");
  vi.advanceTimersByTime(200);
  start("playback");
  vi.advanceTimersByTime(1000);
  expect(changes.slice(-2)).toEqual(["attentive", "speaking"]);
});

test("a brief spike preserves the pause deadline and renewed speech cancels thinking", () => {
  start("vad");
  answer(1000, "volume", 0.16);
  end("vad");
  vi.advanceTimersByTime(100);
  start("vad");
  vi.advanceTimersByTime(40);
  end("vad");
  vi.advanceTimersByTime(509);
  expect(changes).toEqual(["attentive"]);
  vi.advanceTimersByTime(1);
  expect(changes.at(-1)).toBe("thinking");
  start("vad");
  vi.advanceTimersByTime(100);
  expect(changes.at(-1)).toBe("attentive");
});
