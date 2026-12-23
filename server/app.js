import { randomUUID } from "node:crypto";
import http from "node:http";
import { createGate } from "./parent-code.js";
import { Problem, parseCursor, parseLine, parseStatus, toCursor } from "./validate.js";

const PING_MS = 15_000;
const PAGE = 50;
/** A reader this far behind is cut off; it reconnects and gets a fresh snapshot. */
const MAX_STREAM_BACKLOG = 1_000_000;

function sendJson(res, status, body, headers = {}) {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...headers });
  res.end(body === undefined ? undefined : JSON.stringify(body));
}

function sendProblem(res, problem, requestId) {
  const { status, detail, headers } = problem;
  sendJson(res, status, { type: "about:blank", title: http.STATUS_CODES[status], status, detail, requestId },
    { "content-type": "application/problem+json", ...headers });
}

const hostName = (value) => {
  if (!value || /[\s/\\@?#]/.test(value)) return null;
  try {
    return new URL(`http://${value}`).hostname;
  } catch {
    return null;
  }
};

/** Counts the bytes that arrive, whatever Content-Length says. */
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        chunks.length = 0;
        // The rest is read and dropped, so the client gets to see the answer.
        reject(new Problem(413, `The body must be at most ${limit} bytes.`, { connection: "close" }));
      } else {
        chunks.push(chunk);
      }
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

export function createApp({ config, store, jobs, code, log }) {
  const gate = createGate(code);
  const streams = new Set();

  const write = (res, event, data) => {
    if (res.writableLength > MAX_STREAM_BACKLOG) return res.destroy();
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  const broadcast = (event, data) => streams.forEach((res) => write(res, event, data));
  const state = () => ({ checking: jobs.checking, unchecked: store.uncheckedCount() });
  const page = (limit, before) => {
    const { alerts, more } = store.listAlerts({ limit, before });
    return { alerts, next: more ? toCursor(alerts.at(-1)) : null, ...state() };
  };
  const pings = setInterval(() => broadcast("ping", state()), PING_MS);
  pings.unref();

  async function json(req) {
    const type = (req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
    if (type !== "application/json") throw new Problem(415, "Send the body as application/json.");
    const body = await readBody(req, config.maxBodyBytes);
    try {
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
    } catch {
      throw new Problem(400, "The body is not valid JSON.");
    }
  }

  const routes = [
    { path: /^\/healthz$/, name: "/healthz", GET: ({ res }) => sendJson(res, 200, { status: "ok" }) },
    { path: /^\/health$/, name: "/health", GET: ({ res }) => sendJson(res, 200, { ok: true, checking: jobs.checking }) },
    {
      path: /^\/lines$/, name: "/lines",
      POST: async ({ req, res, expired }) => {
        const line = parseLine(await json(req));
        // Answered 504 already: storing now would contradict what the page was told.
        if (expired()) return;
        const { result, alerts } = store.addLine(line);
        if (result === "deleted") throw new Problem(410, "This line is older than the last deletion.");
        sendJson(res, 202, { status: "accepted" });
        alerts.forEach((alert) => broadcast("alert", alert));
        if (result === "stored") jobs.accept(line);
      },
    },
    {
      path: /^\/alerts$/, name: "/alerts", parent: true,
      GET: ({ res, url }) => {
        const { limit, before } = parseCursor(url.searchParams, PAGE);
        sendJson(res, 200, page(limit, before));
      },
    },
    {
      path: /^\/alerts\/stream$/, name: "/alerts/stream", parent: true,
      GET: ({ res }) => {
        if (streams.size >= config.maxStreams) throw new Problem(503, "Too many open pages.", { "retry-after": "5" });
        const snapshot = page(PAGE);
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
        streams.add(res);
        res.on("close", () => streams.delete(res));
        write(res, "snapshot", snapshot);
      },
    },
    {
      path: /^\/alerts\/([0-9a-f-]{36})$/, name: "/alerts/:id", parent: true,
      PATCH: async ({ req, res, params, expired }) => {
        const status = parseStatus(await json(req));
        if (expired()) return;
        const alerts = store.setStatus(params[0], status);
        if (!alerts.length) throw new Problem(404, "No such alert.");
        sendJson(res, 200, alerts[0]);
        alerts.forEach((alert) => broadcast("alert", alert));
      },
    },
    {
      path: /^\/child-data$/, name: "/child-data", parent: true,
      DELETE: ({ res }) => {
        jobs.abortAll();
        store.deleteAll();
        res.writeHead(204).end();
        broadcast("deleted", {});
      },
    },
  ];

  async function handle(req, res, context) {
    if (!config.allowedHosts.has(hostName(req.headers.host))) throw new Problem(400, "This Host is not allowed.");

    const { origin } = req.headers;
    const allowed = origin !== undefined && config.allowedOrigins.has(origin);
    res.setHeader("vary", "Origin");
    if (allowed) res.setHeader("access-control-allow-origin", origin);
    if (req.method === "OPTIONS" && req.headers["access-control-request-method"]) {
      if (allowed) {
        res.setHeader("access-control-allow-methods", "GET, POST, PATCH, DELETE");
        res.setHeader("access-control-allow-headers", "Content-Type, Authorization");
        res.setHeader("access-control-max-age", "600");
      }
      return void res.writeHead(204).end();
    }
    if (origin !== undefined && !allowed) throw new Problem(403, "This Origin is not allowed.");

    let url;
    try {
      url = new URL(req.url, "http://localhost");
    } catch {
      throw new Problem(400, "The request path is not valid.");
    }
    const route = routes.find(({ path }) => path.test(url.pathname));
    if (!route) throw new Problem(404, "No such route.");
    context.route = route.name;
    const handler = Object.hasOwn(route, req.method) && /^[A-Z]+$/.test(req.method) ? route[req.method] : null;
    if (!handler) {
      const allow = Object.keys(route).filter((key) => /^[A-Z]+$/.test(key)).join(", ");
      throw new Problem(405, `Use ${allow}.`, { allow });
    }
    if (route.parent) {
      const verdict = gate(req.headers.authorization);
      if (verdict === "blocked") throw new Problem(429, "Too many wrong codes. Wait a minute.", { "retry-after": "60" });
      if (verdict === "wrong") throw new Problem(401, "The parent code is missing or wrong.", { "www-authenticate": "Bearer" });
    }
    await handler({ req, res, url, params: route.path.exec(url.pathname).slice(1), expired: () => context.expired });
  }

  const server = http.createServer({
    headersTimeout: config.headersTimeoutMs,
    requestTimeout: config.requestTimeoutMs,
    keepAliveTimeout: config.keepAliveTimeoutMs,
    connectionsCheckingInterval: 1000,
    requireHostHeader: false,
  }, async (req, res) => {
    const requestId = randomUUID();
    const startedAt = performance.now();
    // Only known routes are logged: an unknown path is whatever the caller typed.
    const context = { route: "unmatched", expired: false };
    res.setHeader("x-request-id", requestId);
    res.on("close", () => {
      log("info", "request", {
        requestId, method: req.method, path: context.route, status: res.statusCode,
        durationMs: Math.round(performance.now() - startedAt),
      });
      // While stopping, a kept-alive connection would hold the process for its whole idle timeout.
      if (!server.listening) setImmediate(() => server.closeIdleConnections());
    });
    let timer;
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        context.expired = true;
        reject(new Problem(504, "The server took too long to answer.", { connection: "close" }));
      }, config.handlerTimeoutMs);
    });
    try {
      await Promise.race([handle(req, res, context), deadline]);
    } catch (error) {
      const known = error instanceof Problem;
      // ECONNRESET: the caller hung up halfway, which is no failure of ours.
      if (!known && error.code !== "ECONNRESET") log("error", "request failed", { requestId, path: context.route, error: error.stack });
      if (res.headersSent) res.destroy();
      else sendProblem(res, known ? error : new Problem(500, "Something went wrong on the server."), requestId);
    } finally {
      clearTimeout(timer);
      // A body nobody read must not hold the connection.
      if (!req.readableEnded) req.resume();
    }
  });

  server.on("clientError", (error, socket) => {
    if (!socket.writable) return void socket.destroy();
    const status = { HPE_HEADER_OVERFLOW: 431, ERR_HTTP_REQUEST_TIMEOUT: 408 }[error.code] ?? 400;
    const body = JSON.stringify({
      type: "about:blank", title: http.STATUS_CODES[status], status, detail: "The HTTP request is not valid.", requestId: null,
    });
    socket.end(`HTTP/1.1 ${status} ${http.STATUS_CODES[status]}\r\ncontent-type: application/problem+json\r\n` +
      `content-length: ${Buffer.byteLength(body)}\r\nconnection: close\r\n\r\n${body}`);
  });

  return {
    server,
    broadcast,
    closeStreams() {
      clearInterval(pings);
      streams.forEach((res) => res.end());
    },
  };
}
