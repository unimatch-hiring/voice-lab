// @vitest-environment node
import { afterEach, expect, test } from "vitest";
import { thrownFailure } from "./analysis.js";
import { createProxyLlm } from "./llm.js";
import { completion, fakeWorker, modelList } from "./testing.js";

let worker;

afterEach(async () => {
  await worker?.close();
  worker = undefined;
});

test("sends a check to the chat route as JSON with the key, and hands back status and text", async () => {
  worker = await fakeWorker(() => completion({ ok: true }));
  const llm = createProxyLlm({ workerUrl: `${worker.url}/`, key: "vibe_key" });

  const answer = await llm.complete({ model: "openai/gpt-6-luna", messages: [] });

  expect(answer).toEqual({ status: 200, text: completion({ ok: true }).text });
  expect(worker.requests).toEqual([
    expect.objectContaining({
      method: "POST",
      path: "/llm/v1/chat/completions",
      headers: expect.objectContaining({ authorization: "Bearer vibe_key", "content-type": "application/json" }),
      body: JSON.stringify({ model: "openai/gpt-6-luna", messages: [] }),
    }),
  ]);
  expect(worker.requests[0].headers.origin).toBeUndefined();
});

test("asks for the model list with the key", async () => {
  worker = await fakeWorker(() => modelList("openai/gpt-6-luna"));
  const llm = createProxyLlm({ workerUrl: worker.url, key: "vibe_key" });

  expect((await llm.listModels()).status).toBe(200);
  expect(worker.requests).toEqual([
    expect.objectContaining({ method: "GET", path: "/llm/v1/models", headers: expect.objectContaining({ authorization: "Bearer vibe_key" }) }),
  ]);
});

test.each([
  ["never answers", () => null],
  ["stops halfway through the answer", () => ({ status: 200, text: '{"choices":', stall: true })],
])("gives up on a proxy that %s", async (_, answer) => {
  worker = await fakeWorker(answer);
  const llm = createProxyLlm({ workerUrl: worker.url, key: "vibe_key", timeoutMs: 50 });

  const error = await llm.complete({}).catch((thrown) => thrown);

  expect(thrownFailure(error)).toBe("LLM call timed out after 30 s");
});

test("a closed port is reported with its address", async () => {
  worker = await fakeWorker(() => null);
  const { url } = worker;
  await worker.close();
  worker = undefined;

  const error = await createProxyLlm({ workerUrl: url, key: "vibe_key" }).listModels().catch((thrown) => thrown);

  expect(thrownFailure(error)).toBe(`LLM proxy unreachable: connect ECONNREFUSED ${url.slice("http://".length)}`);
});
