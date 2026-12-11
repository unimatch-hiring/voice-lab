import type { IncomingMessage, ServerResponse } from "node:http";
import type { NewFact, Store } from "./store.ts";

export interface AppOptions {
  store: Store;
  /** Exact origins, e.g. "https://example.github.io". Local dev ports are always allowed. */
  allowedOrigins: string[];
}

const MAX_BODY_BYTES = 64_000;
const MAX_CHILD_ID = 64;
const MAX_FACTS = 50;
const MAX_FACT_CHARS = 300;
/** One step from the parent page or one conversation is ±1; this only keeps numbers sane. */
const MAX_DELTA = 1000;

const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const ROUTE = /^\/children\/([^/]+)\/facts\/?$/;
const FACT_ROUTE = /^\/children\/([^/]+)\/facts\/([^/]+)\/?$/;
const METHODS = "GET, POST, PATCH, DELETE, OPTIONS";

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function createApp({ store, allowedOrigins }: AppOptions) {
  const allowed = (origin: string) => allowedOrigins.includes(origin) || LOCAL_ORIGIN.test(origin);

  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    // Writes are rare and are what goes missing, so each one is logged with its outcome.
    if (req.method !== "GET" && req.method !== "OPTIONS") {
      res.on("finish", () =>
        console.log(JSON.stringify({ method: req.method, path: req.url, status: res.statusCode })),
      );
    }
    const origin = req.headers.origin;
    // No Origin means no browser (curl, scripts), and CORS has nothing to protect there.
    if (origin !== undefined) {
      if (!allowed(origin)) {
        console.log(JSON.stringify({ reason: "origin_refused", origin, path: req.url }));
        return send(res, 403, { error: "origin not allowed" });
      }
      res.setHeader("access-control-allow-origin", origin);
      res.setHeader("vary", "origin");
    }

    if (req.method === "OPTIONS") {
      res.setHeader("access-control-allow-methods", METHODS);
      res.setHeader("access-control-allow-headers", "content-type");
      // Chrome's private-network check: a public page calling a server on localhost.
      res.setHeader("access-control-allow-private-network", "true");
      res.setHeader("access-control-max-age", "600");
      res.writeHead(204).end();
      return;
    }

    try {
      const url = new URL(req.url ?? "/", "http://local");
      const factMatch = FACT_ROUTE.exec(url.pathname);
      if (factMatch) {
        const childId = parseChildId(factMatch[1]);
        if (req.method === "DELETE") {
          if (!store.removeFact(childId, parseFactId(factMatch[2]))) {
            throw new HttpError(404, "no such fact");
          }
          res.writeHead(204).end();
          return;
        }
        if (req.method === "PATCH") {
          const delta = parseDelta(await readBody(req));
          const fact = store.changePriority(childId, parseFactId(factMatch[2]), delta);
          if (!fact) throw new HttpError(404, "no such fact");
          return send(res, 200, fact);
        }
        res.setHeader("allow", "PATCH, DELETE, OPTIONS");
        throw new HttpError(405, "method not allowed");
      }

      const match = ROUTE.exec(url.pathname);
      if (!match) throw new HttpError(404, "not found");
      const childId = parseChildId(match[1]);

      if (req.method === "GET") return send(res, 200, store.listFacts(childId));
      if (req.method === "POST") {
        const facts = parseFacts(await readBody(req));
        return send(res, 201, store.addFacts(childId, facts));
      }
      res.setHeader("allow", "GET, POST, OPTIONS");
      throw new HttpError(405, "method not allowed");
    } catch (err) {
      if (err instanceof HttpError) return send(res, err.status, { error: err.message });
      console.error(err);
      return send(res, 500, { error: "internal error" });
    }
  };
}

function parseChildId(raw: string): string {
  let id: string;
  try {
    id = decodeURIComponent(raw).trim();
  } catch {
    throw new HttpError(400, "malformed child id");
  }
  if (!id || id.length > MAX_CHILD_ID) {
    throw new HttpError(400, `child id must be 1-${MAX_CHILD_ID} characters`);
  }
  return id;
}

function parseFactId(raw: string): number {
  if (!/^\d{1,15}$/.test(raw)) throw new HttpError(400, "fact id must be a whole number");
  return Number(raw);
}

function parseJson(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    throw new HttpError(400, "body must be JSON");
  }
}

const isNewFact = (f: unknown): f is NewFact => {
  if (typeof f === "string") return f.length <= MAX_FACT_CHARS;
  if (!f || typeof f !== "object") return false;
  const { text, core } = f as { text?: unknown; core?: unknown };
  return (
    typeof text === "string" &&
    text.length <= MAX_FACT_CHARS &&
    (core === undefined || typeof core === "boolean")
  );
};

function parseFacts(body: string): NewFact[] {
  const facts = (parseJson(body) as { facts?: unknown } | null)?.facts;
  if (!Array.isArray(facts) || facts.length > MAX_FACTS || !facts.every(isNewFact)) {
    throw new HttpError(
      400,
      `body must be { facts: (string | {text, core?})[] }, at most ${MAX_FACTS} of at most ${MAX_FACT_CHARS} characters`,
    );
  }
  return facts;
}

function parseDelta(body: string): number {
  const delta = (parseJson(body) as { delta?: unknown } | null)?.delta;
  if (!Number.isInteger(delta) || Math.abs(delta as number) > MAX_DELTA) {
    throw new HttpError(400, `body must be { delta: integer }, at most ${MAX_DELTA} either way`);
  }
  return delta as number;
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, "body too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}
