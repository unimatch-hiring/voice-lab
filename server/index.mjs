import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createWorkerLlmClient } from "./llm.mjs";
import { createMemoryService } from "./memoryService.mjs";
import { createFileFactStore } from "./store.mjs";

const DEFAULT_PORT = 8788;
const DEFAULT_HOST = "127.0.0.1";
const MAX_BODY_BYTES = 32_768;
const LOCAL_ORIGIN_RE = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/;
const DEFAULT_PUBLIC_ORIGINS = ["https://unimatch-hiring.github.io"];

function parseAllowedOrigins(raw) {
  if (!raw) return DEFAULT_PUBLIC_ORIGINS;
  return raw.split(",").map((s) => s.trim()).filter(Boolean);
}

function resolveCorsHeaders(req, allowedOrigins) {
  const origin = req.headers.origin;
  if (!origin) return {};
  if (!LOCAL_ORIGIN_RE.test(origin) && !allowedOrigins.includes(origin)) return null;
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-headers": "content-type,x-vibe-token",
    "access-control-allow-methods": "GET,POST,DELETE,OPTIONS",
    "access-control-max-age": "86400",
    vary: "Origin",
  };
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooLarge = false;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        if (!tooLarge) {
          tooLarge = true;
          reject(Object.assign(new Error("payload too large"), { statusCode: 413 }));
        }
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (tooLarge) return;
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          reject(Object.assign(new Error("body must be a JSON object"), { statusCode: 400 }));
          return;
        }
        resolve(parsed);
      } catch {
        reject(Object.assign(new Error("invalid JSON body"), { statusCode: 400 }));
      }
    });
    req.on("error", (err) => {
      if (!tooLarge) reject(err);
    });
  });
}

/**
 * Standalone HTTP server for child memory persistence and LLM extraction/deletion.
 * Never logs plaintext fact text, child utterances, or tokens.
 */
export function createMemoryServer({
  store,
  llm,
  allowedOrigins = DEFAULT_PUBLIC_ORIGINS,
} = {}) {
  const service = createMemoryService({ store, llm });

  return http.createServer(async (req, res) => {
    const cors = resolveCorsHeaders(req, allowedOrigins);
    const sendJson = (status, body) => {
      if (res.headersSent) return;
      res.writeHead(status, {
        "content-type": "application/json; charset=utf-8",
        ...(cors ?? {}),
      });
      res.end(JSON.stringify(body));
    };

    if (cors === null) {
      sendJson(403, { error: "origin not allowed" });
      return;
    }
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors);
      res.end();
      return;
    }

    let pathname = "/";

    try {
      pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;

      if (req.method === "GET" && pathname === "/api/health") {
        sendJson(200, { ok: true });
        return;
      }

      if (req.method === "GET" && pathname === "/api/facts") {
        const facts = await service.listFacts();
        sendJson(200, { facts });
        return;
      }

      if (req.method === "DELETE" && pathname === "/api/facts") {
        const result = await service.clearFacts();
        sendJson(200, result);
        return;
      }

      if (req.method === "DELETE" && pathname.startsWith("/api/facts/")) {
        let id = "";
        try {
          id = decodeURIComponent(pathname.slice("/api/facts/".length));
        } catch {
          sendJson(400, { error: "valid fact id required" });
          return;
        }
        if (!id || id.includes("/")) {
          sendJson(400, { error: "valid fact id required" });
          return;
        }
        const result = await service.deleteFact(id);
        if (result.deletedIds.length === 0) {
          sendJson(404, { error: "fact not found" });
          return;
        }
        sendJson(200, result);
        return;
      }

      if (req.method === "POST" && pathname === "/api/facts/delete-batch") {
        const body = await readJsonBody(req);
        if (!Array.isArray(body.ids)) {
          sendJson(400, { error: "ids array required" });
          return;
        }
        const result = await service.deleteBatch(body.ids);
        sendJson(200, result);
        return;
      }

      if (req.method === "POST" && pathname === "/api/memory/utterance") {
        const body = await readJsonBody(req);
        if (typeof body.text !== "string") {
          sendJson(400, { error: "text string required" });
          return;
        }
        const vibeToken = String(req.headers["x-vibe-token"] ?? "");
        const result = await service.processUtterance({
          text: body.text,
          vibeToken,
          pendingDeleteIds: body.pendingDeleteIds,
          confirmPending: body.confirmPending,
        });
        sendJson(200, result);
        return;
      }

      sendJson(404, { error: "not found" });
    } catch (err) {
      const badUrl = err instanceof URIError || (err instanceof TypeError && err.code === "ERR_INVALID_URL");
      const status = badUrl ? 400 : typeof err?.statusCode === "number" ? err.statusCode : 500;
      const message = status >= 500 ? "internal error" : err.message;
      console.error(JSON.stringify({ event: "memory_server_error", status, path: pathname }));
      sendJson(status, { error: message });
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const portRaw = process.env.PORT?.trim();
  const parsedPort = portRaw ? Number(portRaw) : DEFAULT_PORT;
  const port = Number.isFinite(parsedPort) && parsedPort >= 0 ? parsedPort : DEFAULT_PORT;
  const host = process.env.HOST?.trim() || DEFAULT_HOST;
  const dataDir = path.resolve(process.env.MEMORY_DATA_DIR || path.join(process.cwd(), "server", "data"));
  const store = createFileFactStore(path.join(dataDir, "facts.json"));
  const llm = createWorkerLlmClient({
    workerUrl: process.env.WORKER_URL || process.env.VITE_WORKER_URL || undefined,
    defaultToken: process.env.VIBE_TOKEN || process.env.VITE_VIBE_TOKEN || "",
  });
  const server = createMemoryServer({
    store,
    llm,
    allowedOrigins: parseAllowedOrigins(process.env.ALLOWED_ORIGINS),
  });
  server.listen(port, host, () => {
    const addr = server.address();
    const listeningPort = typeof addr === "object" && addr ? addr.port : port;
    console.log(JSON.stringify({ event: "memory_server_listening", host, port: listeningPort }));
  });
}
