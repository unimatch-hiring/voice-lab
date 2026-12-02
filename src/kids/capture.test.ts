import { expect, test, vi } from "vitest";
import { createCapture } from "./capture";
import type { MessageRequest } from "../../server/contract";

const stt = (text: string) => ({ type: "stt-result" as const, result: { text, words: [] } });

test("posts kid and agent text in arrival order, one at a time", async () => {
  const log: string[] = [];
  let inFlight = 0;
  const api = {
    postMessage: async (m: MessageRequest) => {
      inFlight++;
      expect(inFlight).toBe(1);
      await new Promise((r) => setTimeout(r, m.speaker === "kid" ? 10 : 0));
      log.push(`${m.speaker}:${m.text}`);
      inFlight--;
    },
  };
  const onPosted = vi.fn();
  const cap = createCapture(api, { onPosted });
  cap(stt("hello"));
  cap({ type: "agent-reply", text: "hi there", at: 1 });
  cap(stt("bye"));
  await vi.waitFor(() => expect(log).toHaveLength(3));
  expect(log).toEqual(["kid:hello", "agent:hi there", "kid:bye"]);
  expect(onPosted).toHaveBeenCalledTimes(3);
});

test("ignores other events and empty text", async () => {
  const postMessage = vi.fn(async (_m: MessageRequest) => {});
  const cap = createCapture({ postMessage });
  cap({ type: "audio-level", rms: 0.5, at: 1 });
  cap({ type: "llm-token", token: "x", at: 1 });
  cap(stt("   "));
  cap({ type: "agent-reply", text: "", at: 1 });
  cap(stt("real"));
  await vi.waitFor(() => expect(postMessage).toHaveBeenCalledTimes(1));
  expect(postMessage).toHaveBeenCalledWith({ speaker: "kid", text: "real" });
});

test("a failed post is reported, does not throw, and later posts still go", async () => {
  const postMessage = vi.fn(async (m: MessageRequest) => {
    if (m.text === "bad") throw new Error("boom");
  });
  const onError = vi.fn();
  const cap = createCapture({ postMessage }, { onError });
  expect(() => cap(stt("bad"))).not.toThrow();
  cap(stt("good"));
  await vi.waitFor(() => expect(postMessage).toHaveBeenCalledTimes(2));
  expect(onError).toHaveBeenCalledTimes(1);
});
