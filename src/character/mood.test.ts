import { beforeEach, expect, test, vi } from "vitest";
import { EventBus } from "../lib/events";
import type { StageName } from "../lib/types";
import { MoodReader } from "./mood";

let bus: EventBus;
let moods: MoodReader;

beforeEach(() => {
  bus = new EventBus();
  moods = new MoodReader(bus);
});

const start = (stage: StageName, at: number) => bus.emit({ type: "stage-start", stage, at });
const end = (stage: StageName, at: number) => bus.emit({ type: "stage-end", stage, at, ttfbMs: 0 });
const level = (rms: number, at: number) => bus.emit({ type: "audio-level", rms, at });

function transcript(at: number) {
  vi.spyOn(performance, "now").mockReturnValueOnce(at);
  bus.emit({ type: "stt-result", result: { text: "hello", words: [] } });
}

test("the page's status outranks whatever the lanes say", () => {
  start("playback", 0);
  expect(moods.at(10, "off")).toBe("resting");
  expect(moods.at(10, "failed")).toBe("troubled");
});

test("an ElevenLabs turn goes listening, hearing, thinking, speaking, listening", () => {
  start("capture", 0);
  // Opened when recognition is set up, long before anyone speaks.
  start("stt", 5);
  start("vad", 1000);
  end("vad", 1500);
  expect(moods.at(1200, "live")).toBe("hearing");
  transcript(2200);
  start("llm", 2200);
  expect(moods.at(2700, "live")).toBe("thinking");
  start("playback", 3000);
  expect(moods.at(3100, "live")).toBe("speaking");
  end("playback", 5000);
  expect(moods.at(5100, "live")).toBe("listening");
  expect(moods.interruptions).toBe(0);
});

test("an open recognition lane alone is not a voice", () => {
  start("stt", 0);
  level(0.004, 100);
  expect(moods.at(110, "live")).toBe("listening");
});

test("without a detector the microphone level inside the stt lane is the voice", () => {
  start("stt", 0);
  level(0.09, 100);
  expect(moods.at(150, "live")).toBe("hearing");
  expect(moods.at(900, "live")).toBe("listening");
});

test("a gap between words does not end the hearing", () => {
  start("vad", 0);
  end("vad", 1000);
  expect(moods.at(1200, "live")).toBe("hearing");
  expect(moods.at(1500, "live")).toBe("listening");
});

test("a fast reply never shows the thinking face", () => {
  transcript(1000);
  expect(moods.at(1100, "live")).toBe("listening");
  start("playback", 1150);
  expect(moods.at(1300, "live")).toBe("speaking");
});

test("a reply that never comes does not leave it thinking", () => {
  transcript(0);
  expect(moods.at(5_000, "live")).toBe("thinking");
  expect(moods.at(13_000, "live")).toBe("listening");
});

test("a new turn drops the question that was pending", () => {
  transcript(0);
  bus.emit({ type: "turn-start", at: 400 });
  expect(moods.at(1000, "live")).toBe("listening");
});

test("talking over the reply counts as an interruption, on either engine", () => {
  // ElevenLabs: the detector hears a voice first, then the mode flips.
  start("playback", 0);
  start("vad", 900);
  end("playback", 1000);
  expect(moods.interruptions).toBe(1);
  expect(moods.at(1010, "live")).toBe("hearing");
  end("vad", 1500);

  // Deepgram: playback is cut and recognition opens in the same breath.
  start("playback", 3000);
  end("playback", 4000);
  start("stt", 4001);
  expect(moods.interruptions).toBe(2);
});

test("answering after the reply has finished is not an interruption", () => {
  start("playback", 0);
  end("playback", 1000);
  start("stt", 1700);
  expect(moods.interruptions).toBe(0);
});

test("a non-fatal stage error leaves the mood alone", () => {
  start("playback", 0);
  bus.emit({ type: "stage-error", stage: "playback", at: 10, message: "hiccup" });
  expect(moods.at(20, "live")).toBe("speaking");
});

test("a released reader stops listening to the bus", () => {
  moods.release();
  start("playback", 0);
  expect(moods.at(10, "live")).toBe("listening");
});
