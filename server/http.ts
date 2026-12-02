import type { IncomingMessage, ServerResponse } from "node:http";
import type { ApiError } from "./contract.ts";

export const BODY_LIMIT = 64 * 1024;
// Vite listens on 127.0.0.1, so the page may load under either local name.
export const CORS_ORIGINS = [
  "http://localhost:5173",
  "http://localhost:4173",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:4173",
  "https://unimatch-hiring.github.io",
];
export const CORS_HEADERS = "authorization, content-type, x-kid-session, x-device";
export const CORS_METHODS = "GET, POST, PUT, DELETE, OPTIONS";

export class HttpError extends Error {
  status: number;
  body: ApiError;
  constructor(status: number, body: ApiError) {
    super(body.message ?? body.error);
    this.status = status;
    this.body = body;
  }
}

/** Parses a JSON body of at most `limit` bytes; an empty body reads as {}. */
export function readJson(req: IncomingMessage, limit = BODY_LIMIT): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const tooLarge = () => new HttpError(413, { error: "bad-request", message: `body over ${limit} bytes` });
    if (Number(req.headers?.["content-length"] ?? 0) > limit) {
      req.resume();
      reject(tooLarge());
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let failed = false;
    req.on("data", (chunk: Buffer) => {
      if (failed) return;
      size += chunk.length;
      if (size > limit) {
        failed = true;
        chunks.length = 0;
        reject(tooLarge());
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (failed) return;
      const text = Buffer.concat(chunks).toString("utf8");
      if (!text.trim()) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new HttpError(400, { error: "bad-request", message: "body is not valid JSON" }));
      }
    });
    req.on("error", reject);
  });
}

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

export function sendError(res: ServerResponse, status: number, error: ApiError): void {
  sendJson(res, status, error);
}

export function applyCors(req: IncomingMessage, res: ServerResponse): void {
  res.setHeader("vary", "Origin");
  const origin = req.headers.origin;
  if (typeof origin !== "string" || !CORS_ORIGINS.includes(origin)) return;
  res.setHeader("access-control-allow-origin", origin);
  res.setHeader("access-control-allow-headers", CORS_HEADERS);
  res.setHeader("access-control-allow-methods", CORS_METHODS);
  res.setHeader("access-control-max-age", "600");
}

/** Answers an OPTIONS preflight with 204; returns whether it did. */
export function handlePreflight(req: IncomingMessage, res: ServerResponse): boolean {
  if (req.method !== "OPTIONS") return false;
  res.writeHead(204);
  res.end();
  return true;
}
