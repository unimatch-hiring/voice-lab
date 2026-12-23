import { beforeEach, describe, expect, it, vi } from "vitest";
import { EventBus } from "../events";
import type { PipelineEvent } from "../types";
import { Collector } from "./collector";
import type { Line } from "./outbox";

let bus: EventBus;
let sent: Line[];
let collector: Collector;
let now: number;

beforeEach(() => {
  now = 1_000_000;
  bus = new EventBus();
  sent = [];
  collector = new Collector((l) => sent.push(l), () => now);
  collector.attach(bus);
  collector.begin();
});

const at = 0;
const child = (text: string) => bus.emit({ type: "stt-result", result: { text, words: [] } });
const agent = (text: string) => bus.emit({ type: "agent-said", text, at });
const token = (t: string) => bus.emit({ type: "llm-token", token: t, at });
const speech = (speaking: boolean) => bus.emit({ type: "speech", speaking, at } satisfies PipelineEvent);
/** What the server ends up with: the highest revision of each line, in order. */
const kept = () =>
  [...new Map(sent.map((l) => [l.id, l])).values()].sort((a, b) => a.seq - b.seq).map((l) => `${l.speaker}: ${l.text || l.kind}`);

it("numbers what is said and starts over with a new conversation", () => {
  child("I am scared ");
  agent("I am here");
  collector.begin();
  child("hi");
  expect(sent.map((l) => [l.seq, l.speaker, l.text])).toEqual([[0, "child", "I am scared"], [1, "agent", "I am here"], [0, "child", "hi"]]);
  expect(sent[0].conversationId).toBe(sent[1].conversationId);
  expect(sent[2].conversationId).not.toBe(sent[0].conversationId);
});

it("splits a line the server would refuse for its length, and loses none of it", () => {
  child("a".repeat(9000));
  expect(sent.map((l) => l.text.length)).toEqual([4000, 4000, 1000]);
});

describe("the agent's reply", () => {
  it("is one line, however many messages it comes in", () => {
    child("hello");
    agent("One.");
    agent("Two.");
    expect(kept()).toEqual(["child: hello", "agent: One. Two."]);
    expect(sent.at(-1)!.rev).toBe(1);
  });

  it("is replaced by what the child really heard, even once the child has spoken", () => {
    agent("One.");
    agent("A very long answer");
    child("stop");
    bus.emit({ type: "agent-corrected", original: "A very long answer", text: "A very", at });
    expect(kept()).toEqual(["agent: One. A very", "child: stop"]);
  });

  it("cut off before a word is still something the server takes", () => {
    agent("Hello");
    bus.emit({ type: "agent-corrected", original: "Hello", text: "", at });
    expect(sent.at(-1)!.text).toBe("…");
  });

  it("is sent as far as it got when the page closes, once", () => {
    child("hello");
    token("I am ");
    token("he");
    collector.end();
    collector.end();
    expect(kept()).toEqual(["child: hello", "agent: I am he"]);
  });

  it("completes a piece sent early instead of repeating it", () => {
    token("I am");
    child("wait");
    agent("I am here");
    expect(kept()).toEqual(["agent: I am here", "child: wait"]);
  });
});

describe("speech cut off by the end", () => {
  const notices = () => sent.filter((l) => l.kind === "unrecognised").length;

  it("is reported once", () => {
    speech(true);
    collector.end();
    collector.end();
    expect(notices()).toBe(1);
  });

  it.each([
    ["it was recognised", () => (speech(true), child("hi"))],
    ["it was a cough some time ago", () => (speech(true), speech(false), (now += 6000))],
    ["nobody spoke", () => {}],
  ])("is not reported when %s", (_name, act) => {
    act();
    collector.end();
    expect(notices()).toBe(0);
  });
});

describe("waiting for the last words", () => {
  const settled = async (p: Promise<void>) => {
    let done = false;
    void p.then(() => (done = true));
    await Promise.resolve();
    await Promise.resolve();
    return done;
  };

  it("ends with the text, or with the time", async () => {
    vi.useFakeTimers();
    speech(true);
    const first = collector.lastText(1500);
    expect(await settled(first)).toBe(false);
    child("one more thing");
    expect(await settled(first)).toBe(true);
    speech(true);
    const second = collector.lastText(1500);
    vi.advanceTimersByTime(1500);
    expect(await settled(second)).toBe(true);
    vi.useRealTimers();
  });

  it("is skipped when the engine says nobody is speaking", async () => {
    speech(true);
    child("bye");
    expect(await settled(collector.lastText(1500))).toBe(true);
  });
});
