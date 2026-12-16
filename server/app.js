import { createServer } from "node:http";
import { createDialogs, Refusal } from "./dialogs.js";
import { createProxyLlm, DEFAULT_WORKER_URL } from "./llm.js";
import { createEventHub } from "./sse.js";
import { DIALOG_ID, openStore } from "./store.js";

export const API_PREFIX = "/safety-api";
export const MAX_BODY_BYTES = 65_536;
const LOCAL_HOST = /^(localhost|127\.0\.0\.1)(:\d+)?$/;
const PATH_TARGET = /^\/(?![/\\])/;
const METHODS_WITH_BODY = new Set(["POST", "PATCH"]);
const PARAMETERS = { ":dialog": DIALOG_ID, ":falseAlarm": /^[0-9a-f]{16}$/ };

const ROUTES = [
  ["GET", "/health", ({ dialogs }) => [200, dialogs.health()]],
  ["POST", "/health/check", async ({ dialogs }) => [200, await dialogs.checkLlm()]],
  ["GET", "/dialogs", ({ dialogs }) => [200, { dialogs: dialogs.list() }]],
  ["POST", "/dialogs", async ({ dialogs, body }) => [201, await dialogs.create(body.engine)]],
  ["POST", "/dialogs/delete", async ({ dialogs, body }) => [200, await dialogs.deleteDialogs(body.ids)]],
  ["GET", "/dialogs/:dialog", ({ dialogs, id }) => [200, dialogs.detail(id)]],
  ["DELETE", "/dialogs/:dialog", async ({ dialogs, id }) => [200, await dialogs.deleteDialog(id)]],
  ["POST", "/dialogs/:dialog/lines", async ({ dialogs, id, body }) => [201, await dialogs.addLine(id, body)]],
  ["POST", "/dialogs/:dialog/end", async ({ dialogs, id, body }) => [200, await dialogs.end(id, body.endedBy)]],
  ["POST", "/dialogs/:dialog/acknowledge", async ({ dialogs, id, body }) => [200, await dialogs.acknowledge(id, body.concerns)]],
  ["POST", "/dialogs/:dialog/recheck", ({ dialogs, id }) => [202, dialogs.recheck(id)]],
  ["POST", "/dialogs/:dialog/false-alarms", async ({ dialogs, id, body }) => [201, await dialogs.markFalseAlarm(id, body.flag)]],
  ["DELETE", "/data", async ({ dialogs }) => [200, await dialogs.wipe()]],
  ["GET", "/false-alarms", ({ dialogs }) => [200, { falseAlarms: dialogs.falseAlarms() }]],
  ["PATCH", "/false-alarms/:falseAlarm", async ({ dialogs, id, body }) => [200, await dialogs.editFalseAlarm(id, body.text)]],
  ["DELETE", "/false-alarms/:falseAlarm", async ({ dialogs, id }) => [200, await dialogs.removeFalseAlarm(id)]],
  ["GET", "/events", ({ hub, request, response }) => hub.attach(request, response)],
].map(([method, template, handle]) => ({ method, segments: template.split("/").slice(1), handle }));

function matchRoute(path) {
  const segments = path.split("/").slice(1);
  const matches = (route) => route.segments.length === segments.length &&
    route.segments.every((part, i) => (PARAMETERS[part] ? PARAMETERS[part].test(segments[i]) : part === segments[i]));
  return ROUTES.filter(matches).map((route) => ({
    ...route,
    id: segments[route.segments.findIndex((part) => PARAMETERS[part])],
  }));
}

function send(response, status, body, headers = {}) {
  const json = JSON.stringify(body);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(json),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...headers,
  });
  response.end(json);
}

function guardFailure(request) {
  const { host = "", origin } = request.headers;
  if (!LOCAL_HOST.test(host)) return [403, "host not allowed"];
  if (origin !== undefined && origin !== `http://${host}`) return [403, "origin not allowed"];
  return null;
}

function apiPath(target = "") {
  if (!PATH_TARGET.test(target)) throw new Refusal(400, "invalid URL");
  const { pathname } = new URL(target, "http://localhost");
  return pathname.startsWith(`${API_PREFIX}/`) ? pathname.slice(API_PREFIX.length) : null;
}

function readBody(request) {
  if (!/^application\/json/i.test(request.headers["content-type"] ?? "")) {
    return Promise.reject(new Refusal(415, "content-type must be application/json"));
  }
  if (Number(request.headers["content-length"]) > MAX_BODY_BYTES) {
    return Promise.reject(new Refusal(413, "body too large"));
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    request.on("error", reject);
    request.on("end", () => {
      if (size > MAX_BODY_BYTES) return reject(new Refusal(413, "body too large"));
      const text = Buffer.concat(chunks).toString("utf8");
      if (!text.trim()) return resolve({});
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        return reject(new Refusal(400, "body is not valid JSON"));
      }
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        return reject(new Refusal(400, "body must be a JSON object"));
      }
      resolve(parsed);
    });
  });
}

export function createSafetyServer({ dataDir, llm, workerUrl = DEFAULT_WORKER_URL, key = "", log = console }) {
  const hub = createEventHub();
  const { promise: state, resolve: opened, reject: failedToOpen } = Promise.withResolvers();
  const ready = state.then(() => undefined);
  let loading = null;

  async function load() {
    const store = await openStore(dataDir);
    const dialogs = createDialogs({ store, llm: llm ?? createProxyLlm({ workerUrl, key }), key, publish: hub.publish, log });
    await dialogs.restore();
    dialogs.checkLlm().catch((error) => log.error("safety server: checking the LLM proxy failed", error));
    return { store, dialogs };
  }

  async function handle(request, response) {
    const blocked = guardFailure(request);
    if (blocked) return send(response, blocked[0], { error: blocked[1] });

    try {
      const path = apiPath(request.url);
      const candidates = path ? matchRoute(path) : [];
      if (candidates.length === 0) return send(response, 404, { error: "not found" });
      const route = candidates.find((candidate) => candidate.method === request.method);
      if (!route) {
        return send(response, 405, { error: "method not allowed" }, { allow: candidates.map((c) => c.method).join(", ") });
      }
      const body = METHODS_WITH_BODY.has(request.method) ? await readBody(request) : {};
      const { dialogs } = await state;
      const result = await route.handle({ dialogs, hub, request, response, id: route.id, body });
      if (result) send(response, result[0], result[1]);
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      send(response, error.status, { error: error.message }, error.status === 413 ? { connection: "close" } : {});
    }
  }

  function answerFailure(response, error) {
    log.error("safety server: request failed", error);
    if (!response.headersSent) send(response, 500, { error: "internal error" });
  }

  const server = createServer((request, response) => {
    handle(request, response).catch((error) => answerFailure(response, error));
  });
  server.once("listening", () => {
    loading = load();
    loading.then(opened, failedToOpen);
  });

  async function close() {
    hub.close();
    const loaded = loading ? await loading.catch(() => null) : null;
    loaded?.dialogs.close();
    if (server.listening) {
      const closing = new Promise((resolve) => server.close(() => resolve()));
      server.closeAllConnections();
      await closing;
    }
    await loaded?.store.flush();
  }

  return { server, ready, close };
}
