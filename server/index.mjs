import { randomUUID } from "node:crypto";
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createWorkerLlmClient } from "./llm.mjs";
import { createMemoryService } from "./memoryService.mjs";
import { createSqliteFactStore } from "./store.mjs";
import { createErrorReporter, createTelemetrySink, ERROR_CODES, MEMORY_OPS } from "./telemetry.mjs";

const DEFAULT_PORT = 8788;
const DEFAULT_HOST = "127.0.0.1";
const MAX_BODY_BYTES = 32_768;
const LOCAL_ORIGIN_RE = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/;
const DEFAULT_PUBLIC_ORIGINS = ["https://unimatch-hiring.github.io"];
const STATUS_DEFAULT_ERROR_CODE = new Map([
  [400, ERROR_CODES.INVALID_JSON],
  [413, ERROR_CODES.PAYLOAD_TOO_LARGE],
  [503, ERROR_CODES.STORAGE_UNAVAILABLE],
]);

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
          reject(Object.assign(new Error("payload too large"), { statusCode: 413, errorCode: ERROR_CODES.PAYLOAD_TOO_LARGE }));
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
          reject(Object.assign(new Error("body must be a JSON object"), { statusCode: 400, errorCode: ERROR_CODES.INVALID_JSON }));
          return;
        }
        resolve(parsed);
      } catch {
        reject(Object.assign(new Error("invalid JSON body"), { statusCode: 400, errorCode: ERROR_CODES.INVALID_JSON }));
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
      errorCode: ERROR_CODES.STORAGE_UNAVAILABLE,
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
    let currentOp = MEMORY_OPS.UNKNOWN;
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
      currentOp = MEMORY_OPS.CORS_REJECTED;
      sendJson(403, { error: "origin not allowed" }, { op: MEMORY_OPS.CORS_REJECTED });
      return;
    }
    if (req.method === "OPTIONS") {
      currentOp = MEMORY_OPS.OPTIONS;
      res.writeHead(204, cors);
      res.end();
      record(MEMORY_OPS.OPTIONS, 204);
      return;
    }

    try {
      const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      currentOp = MEMORY_OPS.NOT_FOUND;

      if (req.method === "GET" && pathname === "/api/health") {
        currentOp = MEMORY_OPS.HEALTH;
        let healthy = false;
        try {
          healthy = (await service.checkHealth()) !== false;
        } catch {
          healthy = false;
        }
        if (!healthy) {
          errorReporter.reportError({ requestId, op: MEMORY_OPS.HEALTH, status: 503, code: ERROR_CODES.STORAGE_UNAVAILABLE });
          sendJson(503, { ok: false, storage: service.storageKind }, { op: MEMORY_OPS.HEALTH });
          return;
        }
        sendJson(200, { ok: true, storage: service.storageKind }, { op: MEMORY_OPS.HEALTH });
        return;
      }

      if (req.method === "GET" && pathname === "/api/facts") {
        currentOp = MEMORY_OPS.LIST_FACTS;
        const facts = await callStorage(() => service.listFacts());
        sendJson(200, { facts }, { op: MEMORY_OPS.LIST_FACTS });
        return;
      }

      if (req.method === "DELETE" && pathname === "/api/facts") {
        currentOp = MEMORY_OPS.CLEAR_FACTS;
        const result = await callStorage(() => service.clearFacts());
        sendJson(200, result, {
          op: MEMORY_OPS.CLEAR_FACTS,
          deletedCount: result.deletedIds?.length ?? 0,
        });
        return;
      }

      if (req.method === "DELETE" && pathname.startsWith("/api/facts/")) {
        currentOp = MEMORY_OPS.DELETE_FACT;
        let id = "";
        try {
          id = decodeURIComponent(pathname.slice("/api/facts/".length));
        } catch {
          fail(400, ERROR_CODES.INVALID_URL, "valid fact id required", MEMORY_OPS.DELETE_FACT);
          return;
        }
        if (!id || id.includes("/")) {
          fail(400, ERROR_CODES.INVALID_FACT_ID, "valid fact id required", MEMORY_OPS.DELETE_FACT);
          return;
        }
        const result = await callStorage(() => service.deleteFact(id));
        if (result.deletedIds.length === 0) {
          sendJson(404, { error: "fact not found" }, { op: MEMORY_OPS.DELETE_FACT });
          return;
        }
        sendJson(200, result, {
          op: MEMORY_OPS.DELETE_FACT,
          deletedCount: result.deletedIds?.length ?? 0,
        });
        return;
      }

      if (req.method === "POST" && pathname === "/api/facts/delete-batch") {
        currentOp = MEMORY_OPS.DELETE_BATCH;
        const body = await readJsonBody(req);
        if (!Array.isArray(body.ids) || body.ids.some((id) => typeof id !== "string")) {
          fail(400, ERROR_CODES.INVALID_REQUEST, "ids array required", MEMORY_OPS.DELETE_BATCH);
          return;
        }
        const result = await callStorage(() => service.deleteBatch(body.ids));
        sendJson(200, result, {
          op: MEMORY_OPS.DELETE_BATCH,
          deletedCount: result.deletedIds?.length ?? 0,
        });
        return;
      }

      if (req.method === "POST" && pathname === "/api/memory/utterance") {
        currentOp = MEMORY_OPS.UTTERANCE;
        const body = await readJsonBody(req);
        if (typeof body.text !== "string") {
          fail(400, ERROR_CODES.INVALID_REQUEST, "text string required", MEMORY_OPS.UTTERANCE);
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
          op: MEMORY_OPS.UTTERANCE,
          addedCount: result.addedFacts?.length ?? 0,
          deletedCount: result.deletedIds?.length ?? 0,
        });
        return;
      }

      sendJson(404, { error: "not found" }, { op: MEMORY_OPS.NOT_FOUND });
    } catch (err) {
      const badUrl = err instanceof URIError || (err instanceof TypeError && err.code === "ERR_INVALID_URL");
      const status = badUrl ? 400 : typeof err?.statusCode === "number" ? err.statusCode : 500;
      const code = badUrl
        ? ERROR_CODES.INVALID_URL
        : typeof err?.errorCode === "string"
          ? err.errorCode
          : STATUS_DEFAULT_ERROR_CODE.get(status) ?? ERROR_CODES.INTERNAL_ERROR;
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
