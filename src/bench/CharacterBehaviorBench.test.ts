import { afterEach, expect, test, vi } from "vitest";
import { EventBus } from "../lib/events";
import type { PipelineEvent } from "../lib/types";
import { runBehaviorScenario } from "./CharacterBehaviorBench";

afterEach(() => {
  vi.useRealTimers();
});

test("the offline behavior scenario covers nod timing, reply and confirmed interruption", () => {
  vi.useFakeTimers();
  const bus = new EventBus();
  const events: PipelineEvent[] = [];
  const phases: string[] = [];
  const speaking: boolean[] = [];
  bus.on((event) => events.push(event));

  const stop = runBehaviorScenario(bus, (value) => speaking.push(value), (value) => phases.push(value));
  vi.advanceTimersByTime(7000);

  expect(phases).toEqual(["listening", "nod", "thinking", "reply", "interrupted", "idle"]);
  expect(speaking).toEqual([false, true, false]);
  expect(events).toContainEqual(expect.objectContaining({ type: "agent-reply" }));
  expect(events).toContainEqual(expect.objectContaining({ type: "turn-end", interrupted: true }));
  stop();
  expect(vi.getTimerCount()).toBe(0);
});
