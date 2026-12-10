import { randomUUID } from "node:crypto";
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createWorkerLlmClient } from "./llm.mjs";
import { createMemoryService } from "./memoryService.mjs";
import { createSqliteFactStore } from "./store.mjs";
import { createErrorReporter, createTelemetrySink } from "./telemetry.mjs";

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
          reject(Object.assign(new Error("payload too large"), { statusCode: 413, errorCode: "payload_too_large" }));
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
          reject(Object.assign(new Error("body must be a JSON object"), { statusCode: 400, errorCode: "invalid_json" }));
          return;
        }
        resolve(parsed);
      } catch {
        reject(Object.assign(new Error("invalid JSON body"), { statusCode: 400, errorCode: "invalid_json" }));
      }
    });
    req.on("error", (err) => {
      if (!tooLarge) reject(err);
    });
  });
}

async function callStorage(fn) {
  try {
    return await fn();
  } catch (err) {
    if (typeof err?.statusCode === "number") throw err;
    throw Object.assign(new Error("storage unavailable"), {
      statusCode: 503,
      errorCode: "storage_unavailable",
    });
  }
}

/**
 * Standalone HTTP server for child memory persistence and LLM extraction/deletion.
 * Never logs plaintext fact text, child utterances, or tokens.
 */
export function createMemoryServer({
  store,
  llm,
  allowedOrigins = DEFAULT_PUBLIC_ORIGINS,
  telemetry = createTelemetrySink(),
  errorReporter = createErrorReporter(),
} = {}) {
  const service = createMemoryService({ store, llm });

  return http.createServer(async (req, res) => {
    const startedAt = performance.now();
    const requestId = randomUUID();
    const cors = resolveCorsHeaders(req, allowedOrigins);
    let currentOp = "unknown";
    let telemetryRecorded = false;

    const record = (op, status, counts = {}) => {
      if (telemetryRecorded) return;
      telemetryRecorded = true;
      telemetry.recordRequest({
        requestId,
        op,
        status,
        latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
        addedCount: counts.addedCount,
        deletedCount: counts.deletedCount,
      });
    };

    const sendJson = (status, body, meta = {}) => {
      if (res.headersSent) return;
      res.writeHead(status, {
        "content-type": "application/json; charset=utf-8",
        ...(cors ?? {}),
      });
      res.end(JSON.stringify(body));
      record(meta.op ?? currentOp, status, meta);
    };

    const fail = (status, code, message, op = currentOp) => {
      errorReporter.reportError({ requestId, op, status, code });
      sendJson(status, { error: message }, { op });
    };

    if (cors === null) {
      currentOp = "cors_rejected";
      sendJson(403, { error: "origin not allowed" }, { op: "cors_rejected" });
      return;
    }
    if (req.method === "OPTIONS") {
      currentOp = "options";
      res.writeHead(204, cors);
      res.end();
      record("options", 204);
      return;
    }

    try {
      const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      currentOp = "not_found";

      if (req.method === "GET" && pathname === "/api/health") {
        currentOp = "health";
        let healthy = false;
        try {
          healthy = (await service.checkHealth()) !== false;
        } catch {
          healthy = false;
        }
        if (!healthy) {
          errorReporter.reportError({ requestId, op: "health", status: 503, code: "storage_unavailable" });
          sendJson(503, { ok: false, storage: "sqlite" }, { op: "health" });
          return;
        }
        sendJson(200, { ok: true, storage: "sqlite" }, { op: "health" });
        return;
      }

      if (req.method === "GET" && pathname === "/api/facts") {
        currentOp = "list_facts";
        const facts = await callStorage(() => service.listFacts());
        sendJson(200, { facts }, { op: "list_facts" });
        return;
      }

      if (req.method === "DELETE" && pathname === "/api/facts") {
        currentOp = "clear_facts";
        const result = await callStorage(() => service.clearFacts());
        sendJson(200, result, {
          op: "clear_facts",
          deletedCount: result.deletedIds?.length ?? 0,
        });
        return;
      }

      if (req.method === "DELETE" && pathname.startsWith("/api/facts/")) {
        currentOp = "delete_fact";
        let id = "";
        try {
          id = decodeURIComponent(pathname.slice("/api/facts/".length));
        } catch {
          fail(400, "invalid_url", "valid fact id required", "delete_fact");
          return;
        }
        if (!id || id.includes("/")) {
          fail(400, "invalid_fact_id", "valid fact id required", "delete_fact");
          return;
        }
        const result = await callStorage(() => service.deleteFact(id));
        if (result.deletedIds.length === 0) {
          sendJson(404, { error: "fact not found" }, { op: "delete_fact" });
          return;
        }
        sendJson(200, result, {
          op: "delete_fact",
          deletedCount: result.deletedIds?.length ?? 0,
        });
        return;
      }

      if (req.method === "POST" && pathname === "/api/facts/delete-batch") {
        currentOp = "delete_batch";
        const body = await readJsonBody(req);
        if (!Array.isArray(body.ids) || body.ids.some((id) => typeof id !== "string")) {
          fail(400, "invalid_request", "ids array required", "delete_batch");
          return;
        }
        const result = await callStorage(() => service.deleteBatch(body.ids));
        sendJson(200, result, {
          op: "delete_batch",
          deletedCount: result.deletedIds?.length ?? 0,
        });
        return;
      }

      if (req.method === "POST" && pathname === "/api/memory/utterance") {
        currentOp = "utterance";
        const body = await readJsonBody(req);
        if (typeof body.text !== "string") {
          fail(400, "invalid_request", "text string required", "utterance");
          return;
        }
        const vibeToken = String(req.headers["x-vibe-token"] ?? "");
        const result = await callStorage(() =>
          service.processUtterance({
            text: body.text,
            vibeToken,
            pendingDeleteIds: body.pendingDeleteIds,
            confirmPending: body.confirmPending,
          }),
        );
        sendJson(200, result, {
          op: "utterance",
          addedCount: result.addedFacts?.length ?? 0,
          deletedCount: result.deletedIds?.length ?? 0,
        });
        return;
      }

      sendJson(404, { error: "not found" }, { op: "not_found" });
    } catch (err) {
      const badUrl = err instanceof URIError || (err instanceof TypeError && err.code === "ERR_INVALID_URL");
      const status = badUrl ? 400 : typeof err?.statusCode === "number" ? err.statusCode : 500;
      const code = badUrl
        ? "invalid_url"
        : typeof err?.errorCode === "string"
          ? err.errorCode
          : status === 413
            ? "payload_too_large"
            : status === 400
              ? "invalid_json"
              : status === 503
                ? "storage_unavailable"
                : "internal_error";
      const message =
        status === 503
          ? "storage unavailable"
          : status >= 500
            ? "internal error"
            : badUrl
              ? "invalid request url"
              : err.message;
      fail(status, code, message, currentOp);
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const portRaw = process.env.PORT?.trim();
  const parsedPort = portRaw ? Number(portRaw) : DEFAULT_PORT;
  const port = Number.isFinite(parsedPort) && parsedPort >= 0 ? parsedPort : DEFAULT_PORT;
  const host = process.env.HOST?.trim() || DEFAULT_HOST;
  const dataDir = path.resolve(process.env.MEMORY_DATA_DIR || path.join(process.cwd(), "server", "data"));
  const store = createSqliteFactStore(path.join(dataDir, "facts.db"), {
    legacyJsonPath: path.join(dataDir, "facts.json"),
  });
  const llm = createWorkerLlmClient({
    workerUrl: process.env.WORKER_URL || process.env.VITE_WORKER_URL || undefined,
    defaultToken: process.env.VIBE_TOKEN || process.env.VITE_VIBE_TOKEN || "",
  });
  const server = createMemoryServer({
    store,
    llm,
    allowedOrigins: parseAllowedOrigins(process.env.ALLOWED_ORIGINS),
  });
  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    server.close(() => {
      store.close();
      process.exit(0);
    });
    server.closeAllConnections?.();
    setTimeout(() => {
      store.close();
      process.exit(0);
    }, 2_000).unref();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  server.listen(port, host, () => {
    const addr = server.address();
    const listeningPort = typeof addr === "object" && addr ? addr.port : port;
    console.log(JSON.stringify({ event: "memory_server_listening", host, port: listeningPort }));
  });
}
