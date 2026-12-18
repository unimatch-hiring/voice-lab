import { afterEach, expect, test, vi } from "vitest";
import { EventBus } from "../lib/events";
import { observeCharacter, type CharacterMotion } from "../scene/characterModel";
import { interrupt, listen } from "./behavior";

afterEach(() => vi.useRealTimers());

test("scenario input drives attention, thinking and a confirmed interruption", () => {
  vi.useFakeTimers();
  const bus = new EventBus();
  const motion: CharacterMotion = {};
  const phases: string[] = [];
  const stop = observeCharacter(bus, (value) => phases.push(value), motion);
  const finish = vi.fn();
  const end = listen(bus, 3000, finish);
  vi.advanceTimersByTime(240);
  expect(motion.input).toBeGreaterThan(0.7);
  vi.advanceTimersByTime(2760);
  expect(finish).toHaveBeenCalledOnce();
  end();
  expect(motion.input).toBe(0);
  bus.emit({ type: "stt-result", result: { text: "Hello", words: [] } });
  vi.advanceTimersByTime(300);
  bus.emit({ type: "stage-start", stage: "playback", at: performance.now() });
  interrupt(bus);
  expect(motion.handoff).toBe("cut");
  expect(phases).toEqual(["attentive", "thinking", "speaking", "listening", "attentive"]);
  stop();
  expect(vi.getTimerCount()).toBe(0);
});

test("stopping during input cancels pending playback", () => {
  vi.useFakeTimers();
  const finish = vi.fn();
  const end = listen(new EventBus(), 3000, finish);
  vi.advanceTimersByTime(150);
  end();
  vi.advanceTimersByTime(4000);
  expect(finish).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});
