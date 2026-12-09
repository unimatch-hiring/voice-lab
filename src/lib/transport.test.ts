import { expect, test, vi } from "vitest";
import { createTransport } from "./transport";

const config = { workerUrl: "https://worker.test", vibeToken: "vibe" };

test("sends the client token and asks the Worker for a session token", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(
    new Response(JSON.stringify({ token: "sess", agentId: "agent_1" }), { status: 200 }),
  );

  const out = await createTransport(config, fetchImpl).agentToken();

  const [url, init] = fetchImpl.mock.calls[0];
  expect(String(url)).toBe("https://worker.test/agent/token");
  expect(init.headers["x-vibe-token"], "the Worker gates on this").toBe("vibe");
  expect(out).toEqual({ token: "sess", agentId: "agent_1" });
});

test("surfaces a rejected token instead of returning nothing", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(new Response("nope", { status: 401 }));

  await expect(createTransport(config, fetchImpl).agentToken()).rejects.toThrow(/401/);
});

test("asks the Worker for a Deepgram grant with the client token", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(
    new Response(JSON.stringify({ token: "dg-jwt" }), { status: 200 }),
  );

  const out = await createTransport(config, fetchImpl).deepgramToken();

  const [url, init] = fetchImpl.mock.calls[0];
  expect(String(url)).toBe("https://worker.test/deepgram-token");
  expect(init.headers["x-vibe-token"]).toBe("vibe");
  expect(out).toEqual({ token: "dg-jwt" });
});

test("reads the engine, falling back to ElevenLabs on anything it does not know", async () => {
  const answer = (engine: unknown) =>
    vi.fn().mockResolvedValue(new Response(JSON.stringify({ engine }), { status: 200 }));

  expect(await createTransport(config, answer("deepgram")).engine()).toBe("deepgram");
  expect(await createTransport(config, answer("whisper")).engine()).toBe("elevenlabs");
});

test("sends a chat completion through the Worker's LLM proxy and returns the reply text", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(
    new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content: "hi" } }] }), {
      status: 200,
    }),
  );
  const messages = [{ role: "user" as const, content: "hello" }];

  const out = await createTransport(config, fetchImpl).chat(messages, "openai/gpt-4o-mini");

  const [url, init] = fetchImpl.mock.calls[0];
  expect(String(url)).toBe("https://worker.test/llm/v1/chat/completions");
  expect(init.headers["x-vibe-token"]).toBe("vibe");
  expect(JSON.parse(init.body)).toEqual({ model: "openai/gpt-4o-mini", messages });
  expect(out).toBe("hi");
});

test("a refused chat completion rejects", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(new Response("budget", { status: 402 }));

  await expect(createTransport(config, fetchImpl).chat([], "openai/gpt-4o-mini")).rejects.toThrow(/402/);
});
