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

test("an error clears the current pose and pending reaction", () => {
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

test.each([["rms", 0.04], ["volume", 0.15], ["vad", 0.8]] as const)(
  "%s pauses trigger rare nods only during sustained confirmed answers", (kind, level) => {
    stop();
    const motion: { nodAt?: number } = {};
    stop = observeCharacter(bus, () => {}, motion);
    start("stt");
    answer(2500, kind, level);
    answer(200, kind, 0);
    expect(motion.nodAt).toBeUndefined();
    answer(800, kind, level);
    answer(100, kind, 0);
    expect(motion.nodAt).toBeUndefined();
    answer(200, kind, 0);
    const first = motion.nodAt;
    expect(first).toBeDefined();
    answer(3300, kind, level);
    answer(200, kind, 0);
    expect(motion.nodAt).toBe(first);
    answer(8000, kind, level);
    answer(200, kind, 0);
    expect(motion.nodAt).toBeGreaterThan(first!);
    start("playback");
    expect(motion.nodAt).toBeUndefined();
  },
);

test("a pending listener gesture is cancelled by a reply or renewed speech", () => {
  stop();
  const motion: { nodAt?: number } = {};
  stop = observeCharacter(bus, () => {}, motion);
  start("vad");
  answer(3200, "volume", 0.25);
  end("vad");
  vi.advanceTimersByTime(100);
  start("vad");
  answer(200, "volume", 0.25);
  end("vad");
  start("llm");
  vi.advanceTimersByTime(500);
  expect(motion.nodAt).toBeUndefined();
});

test("only a confirmed interruption cuts a gesture and holds attention across turn-start", () => {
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

test("lighting normalizes each input source only inside candidate speech", () => {
  stop();
  const motion: import("./characterModel").CharacterMotion = {};
  stop = observeCharacter(bus, () => {}, motion);
  answer(50, "rms", 1);
  expect(motion.input).toBeUndefined();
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

test.each([
  ["Hello there!", "greeting"],
  ["Можете повторить, пожалуйста?", "repeat"],
  ["What changed?", "curious"],
  ["A short sentence. ".repeat(8), "explaining"],
  ["До встречи!", "goodbye"],
  ["Пока что всё работает.", "neutral"],
])("expressions follow the agent's reply only during playback (%s)", (text, expected) => {
  stop();
  const motion: import("./characterModel").CharacterMotion = {};
  stop = observeCharacter(bus, () => {}, motion);
  bus.emit({ type: "stt-result", result: { text: "Hello!", words: [] } });
  bus.emit({ type: "agent-reply", text, at: 0 });
  expect(motion.expression).toBeUndefined();
  start("playback");
  expect(motion.expression).toBe(expected);
  end("playback");
  expect(motion.expression).toBeUndefined();
  start("playback");
  expect(motion.expression).toBe("neutral");
});

test("streamed intent can change during the reply and is cleared on error", () => {
  stop();
  const motion: import("./characterModel").CharacterMotion = {};
  stop = observeCharacter(bus, () => {}, motion);
  start("playback");
  for (const token of ["Could you ", "repeat", " that?"]) {
    bus.emit({ type: "llm-token", token, at: 0 });
  }
  expect(motion.expression).toBe("repeat");
  bus.emit({ type: "stage-error", stage: "playback", at: 1, message: "test" });
  expect(motion.expression).toBeUndefined();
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
