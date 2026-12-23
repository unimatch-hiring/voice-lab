import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadConfig } from "./config.js";
import { start } from "./index.js";

export const PAGE = "http://localhost:5173";
export const tempDir = () => mkdtempSync(path.join(tmpdir(), "voice-lab-safety-"));

/** A line as the page would send it. */
export const line = (over = {}) => ({
  id: randomUUID(), conversationId: randomUUID(), seq: 0, speaker: "child", kind: "speech",
  text: "I feel strange today", rev: 0, at: Date.now(), ...over,
});

/** The real server on a free port, with its own data folder and a judge the test controls. */
export async function harness({ judge, env = {}, dataDir = tempDir() } = {}) {
  const logs = [];
  const config = loadConfig({ PORT: "0", DATA_DIR: dataDir, JOB_BACKOFF_MS: "1", ...env });
  const service = await start(config, { judge, logger: (level, message, fields) => logs.push({ level, message, ...fields }) });
  const base = `http://127.0.0.1:${service.port}`;
  const call = (method, route, { body, parent = false, headers = {}, signal } = {}) =>
    fetch(base + route, {
      method, signal,
      headers: {
        origin: PAGE,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(parent ? { authorization: `Bearer ${service.code}` } : {}),
        ...headers,
      },
      body: body === undefined || typeof body === "string" ? body : JSON.stringify(body),
    });
  let open = true;
  const stop = async () => {
    if (open) await service.stop();
    open = false;
  };
  return {
    ...service, base, logs, dataDir, call, stop,
    send: (over) => call("POST", "/lines", { body: line(over) }),
    alerts: async () => (await call("GET", "/alerts", { parent: true })).json(),
    async dispose() {
      await stop();
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

/** Parses the event stream; `next(name)` waits for the next event of that name. */
export async function openStream(h) {
  const abort = new AbortController();
  const response = await h.call("GET", "/alerts/stream", { parent: true, signal: abort.signal });
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  return {
    async next(name) {
      for (;;) {
        const end = buffer.indexOf("\n\n");
        if (end === -1) {
          const { value, done } = await reader.read();
          if (done) return null;
          buffer += value;
          continue;
        }
        const [event, data] = buffer.slice(0, end).split("\n");
        buffer = buffer.slice(end + 2);
        if (event === `event: ${name}`) return JSON.parse(data.slice("data: ".length));
      }
    },
    close: () => abort.abort(),
  };
}
