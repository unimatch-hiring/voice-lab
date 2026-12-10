import http from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { createMemoryServer } from "./index.mjs";
import { createWorkerLlmClient } from "./llm.mjs";
import { createFileFactStore } from "./store.mjs";

const cleanups = [];

async function startStubWorker(handler) {
  const srv = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    const out = await handler(req, body);
    res.writeHead(out.status ?? 200, { "content-type": "application/json" });
    res.end(JSON.stringify(out.body));
  });
  await new Promise((resolve) => srv.listen(0, "127.0.0.1", resolve));
  const addr = srv.address();
  cleanups.push(() => new Promise((resolve) => srv.close(resolve)));
  return `http://127.0.0.1:${addr.port}`;
}

async function startMemoryHttpServer({ dataFile, workerUrl }) {
  const store = createFileFactStore(dataFile);
  const llm = createWorkerLlmClient({ workerUrl, timeoutMs: 2000 });
  const server = createMemoryServer({ store, llm });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const close = () => new Promise((resolve) => server.close(resolve));
  cleanups.push(close);
  return { url: `http://127.0.0.1:${addr.port}`, close };
}

afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()();
  }
});

describe("H1 loopback Worker LLM stub & real server/ HTTP contract", () => {
  test("extracts via Worker /llm/v1/chat/completions, persists across server restart, and hard-deletes", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "voice-lab-h1-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const dataFile = path.join(dir, "facts.json");

    let stubReply = { add: ["Name is Mia", "Plays violin"], deleteIds: [], deleteAmbiguous: [] };
    let seenToken = "";
    const workerUrl = await startStubWorker((req, body) => {
      seenToken = String(req.headers["x-vibe-token"] ?? "");
      if (body.model !== "openai/gpt-4o-mini") {
        return { status: 400, body: { error: { message: "bad model" } } };
      }
      return {
        status: 200,
        body: { choices: [{ message: { content: JSON.stringify(stubReply) } }] },
      };
    });

    const srv1 = await startMemoryHttpServer({ dataFile, workerUrl });
    const addRes = await fetch(`${srv1.url}/api/memory/utterance`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-vibe-token": "vibe_test_123" },
      body: JSON.stringify({ text: "Hi, I am Mia and I play violin" }),
    });
    expect(addRes.status).toBe(200);
    const added = await addRes.json();
    expect(seenToken).toBe("vibe_test_123");
    expect(added.status).toBe("updated");
    expect(added.facts).toHaveLength(2);

    // Simulate server restart against the same disk file.
    await srv1.close();
    const srv2 = await startMemoryHttpServer({ dataFile, workerUrl });
    const listRes = await fetch(`${srv2.url}/api/facts`);
    const listed = await listRes.json();
    expect(listed.facts.map((f) => f.text)).toEqual(["Name is Mia", "Plays violin"]);

    const mia = listed.facts[0];
    const violin = listed.facts[1];

    // Voice delete of one exact fact via Worker LLM stub.
    stubReply = { add: [], deleteIds: [violin.id], deleteAmbiguous: [] };
    const voiceDel = await fetch(`${srv2.url}/api/memory/utterance`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-vibe-token": "vibe_test_123" },
      body: JSON.stringify({ text: "Forget that I play violin" }),
    });
    const voiceDelBody = await voiceDel.json();
    expect(voiceDelBody.status).toBe("deleted");
    expect(voiceDelBody.deletedIds).toEqual([violin.id]);
    expect(voiceDelBody.facts.map((f) => f.id)).toEqual([mia.id]);
    expect(readFileSync(dataFile, "utf8")).not.toContain("violin");

    // Parent single/all deletion endpoints.
    const batchRes = await fetch(`${srv2.url}/api/facts/delete-batch`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids: [mia.id] }),
    });
    expect((await batchRes.json()).facts).toEqual([]);
    expect(JSON.parse(readFileSync(dataFile, "utf8")).facts).toEqual([]);
  });

  test("degrades gracefully when Worker returns 429 rate limit", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "voice-lab-h1-429-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const workerUrl = await startStubWorker(() => ({ status: 429, body: { error: { message: "rate limited" } } }));
    const srv = await startMemoryHttpServer({ dataFile: path.join(dir, "facts.json"), workerUrl });

    const res = await fetch(`${srv.url}/api/memory/utterance`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-vibe-token": "vibe_test_123" },
      body: JSON.stringify({ text: "My favorite color is green" }),
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.status).toBe("llm_unavailable");
  });
});
