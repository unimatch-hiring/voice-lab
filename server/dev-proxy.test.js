// @vitest-environment node
import { request } from "node:http";
import { join } from "node:path";
import { createServer as createViteServer } from "vite";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createSafetyServer } from "./app.js";
import { collectedLog, heldLlm, removeDirectory, temporaryDirectory } from "./testing.js";

const REPOSITORY = join(import.meta.dirname, "..");
const FOREIGN_PAGE = "http://localhost:3000";
let directory;
let safety;
let vite;
let page;

async function startDevServer(safetyPort) {
  const previous = process.env.SAFETY_PORT;
  process.env.SAFETY_PORT = String(safetyPort);
  try {
    return await createViteServer({
      configFile: join(REPOSITORY, "vite.config.ts"),
      root: REPOSITORY,
      logLevel: "silent",
      cacheDir: join(directory, "vite-cache"),
      optimizeDeps: { noDiscovery: true, include: [] },
      server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
    });
  } finally {
    if (previous === undefined) delete process.env.SAFETY_PORT;
    else process.env.SAFETY_PORT = previous;
  }
}

beforeAll(async () => {
  directory = await temporaryDirectory();
  safety = createSafetyServer({ dataDir: join(directory, "data"), llm: heldLlm().llm, key: "vibe_test", log: collectedLog().log });
  await new Promise((resolve) => safety.server.listen(0, "127.0.0.1", resolve));
  await safety.ready;
  vite = await startDevServer(safety.server.address().port);
  await vite.listen();
  page = `localhost:${vite.httpServer.address().port}`;
});

afterAll(async () => {
  await vite?.close();
  await safety?.close();
  await removeDirectory(directory);
});

function throughDevServer(method, path, headers = {}, body) {
  return new Promise((resolve, reject) => {
    const outgoing = request({ host: "127.0.0.1", port: vite.httpServer.address().port, method, path, headers: { host: page, ...headers } }, (response) => {
      response.resume();
      response.on("end", () => resolve(response));
    });
    outgoing.on("error", reject);
    outgoing.end(body);
  });
}

const corsHeaders = (response) => Object.keys(response.headers).filter((name) => name.startsWith("access-control-"));

test("a page on another local port gets no permission to delete everything", async () => {
  const preflight = await throughDevServer("OPTIONS", "/safety-api/data", { origin: FOREIGN_PAGE, "access-control-request-method": "DELETE" });

  expect(corsHeaders(preflight)).toEqual([]);
  expect(preflight.statusCode).toBe(403);
});

test("a page on another local port cannot read the dialogs", async () => {
  const response = await throughDevServer("GET", "/safety-api/dialogs", { origin: FOREIGN_PAGE });

  expect(response.statusCode).toBe(403);
  expect(corsHeaders(response)).toEqual([]);
});

test("the dev server's own pages still reach the safety server", async () => {
  const created = await throughDevServer("POST", "/safety-api/dialogs", { origin: `http://${page}`, "content-type": "application/json" }, JSON.stringify({ engine: "elevenlabs" }));
  const listed = await throughDevServer("GET", "/safety-api/dialogs");

  expect(created.statusCode).toBe(201);
  expect(listed.statusCode).toBe(200);
});
