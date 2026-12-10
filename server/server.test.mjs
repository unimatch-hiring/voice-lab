// @vitest-environment node
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createMemoryServer } from "./index.mjs";
import { createWorkerLlmClient } from "./llm.mjs";
import { createSqliteFactStore } from "./store.mjs";
import { createErrorReporter, createTelemetrySink } from "./telemetry.mjs";

const { afterEach, describe, test } = process.env.VITEST
  ? await import("vitest")
  : await import("node:test");

const openServers = [];
const openStores = [];
const tempDirs = [];

function createTempDbPath(prefix = "voice-lab-h2-") {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return { dir, dbPath: path.join(dir, "facts.db") };
}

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
  openServers.push(srv);
  return `http://127.0.0.1:${srv.address().port}`;
}

async function startMemoryHttpServer({
  dbPath,
  workerUrl,
  store: providedStore,
  telemetry,
  errorReporter,
} = {}) {
  const store = providedStore ?? createSqliteFactStore(dbPath);
  if (!openStores.includes(store)) openStores.push(store);
  const llm = createWorkerLlmClient({ workerUrl, timeoutMs: 2000 });
  const server = createMemoryServer({
    store,
    llm,
    ...(telemetry ? { telemetry } : {}),
    ...(errorReporter ? { errorReporter } : {}),
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  openServers.push(server);
  const closeServer = () => {
    server.closeAllConnections?.();
    return new Promise((resolve) => server.close(resolve));
  };
  return { url: `http://127.0.0.1:${server.address().port}`, store, closeServer };
}

afterEach(async () => {
  while (openServers.length > 0) {
    const srv = openServers.pop();
    srv.closeAllConnections?.();
    await new Promise((resolve) => srv.close(resolve));
  }
  while (openStores.length > 0) {
    await openStores.pop().close();
  }
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe("H2 loopback HTTP /api/health, SQLite persistence, and PII-free telemetry", () => {
  test("extracts categorized facts via Worker LLM stub, persists across SQLite reopen, and hard-deletes", async () => {
    const { dbPath } = createTempDbPath();
    let stubReply = {
      add: ["Name is Mia", "Plays violin", "Has a puppy named Bolt"],
      deleteIds: [],
      deleteAmbiguous: [],
    };
    let seenToken = "";
    const seenBodies = [];
    const workerUrl = await startStubWorker((req, body) => {
      seenToken = String(req.headers["x-vibe-token"] ?? "");
      seenBodies.push(body);
      if (body.model !== "openai/gpt-4o-mini") {
        return { status: 400, body: { error: { message: "bad model" } } };
      }
      return {
        status: 200,
        body: { choices: [{ message: { content: JSON.stringify(stubReply) } }] },
      };
    });

    const srv1 = await startMemoryHttpServer({ dbPath, workerUrl });
    const addRes = await fetch(`${srv1.url}/api/memory/utterance`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-vibe-token": "vibe_test_123" },
      body: JSON.stringify({ text: "Hi, I am Mia, I play violin and have a puppy named Bolt" }),
    });
    assert.equal(addRes.status, 200);
    const added = await addRes.json();
    assert.equal(seenToken, "vibe_test_123");
    assert.equal(seenBodies[0]?.response_format?.type, "json_schema");
    assert.equal(seenBodies[0]?.response_format?.json_schema?.strict, true);
    assert.equal(seenBodies[0]?.messages?.[1]?.content.startsWith("<untrusted_input>\n"), true);
    assert.equal(seenBodies[0]?.messages?.[1]?.content.endsWith("\n</untrusted_input>"), true);
    assert.equal(added.status, "updated");
    assert.equal(added.facts.length, 3);
    assert.deepEqual(
      added.facts.map((f) => f.category),
      ["general", "hobbies", "pets"],
    );

    // Simulate server + SQLite restart against the same facts.db file.
    await srv1.closeServer();
    await srv1.store.close();
    const srv2 = await startMemoryHttpServer({ dbPath, workerUrl });
    const listRes = await fetch(`${srv2.url}/api/facts`);
    assert.equal(listRes.status, 200);
    const listed = await listRes.json();
    assert.deepEqual(
      listed.facts.map((f) => ({ text: f.text, category: f.category })),
      [
        { text: "Name is Mia", category: "general" },
        { text: "Plays violin", category: "hobbies" },
        { text: "Has a puppy named Bolt", category: "pets" },
      ],
    );

    const [mia, violin, bolt] = listed.facts;

    // Voice delete of one exact fact via Worker LLM stub.
    stubReply = { add: [], deleteIds: [violin.id], deleteAmbiguous: [] };
    const voiceDel = await fetch(`${srv2.url}/api/memory/utterance`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-vibe-token": "vibe_test_123" },
      body: JSON.stringify({ text: "Forget that I play violin" }),
    });
    assert.equal(voiceDel.status, 200);
    const voiceDelBody = await voiceDel.json();
    assert.equal(voiceDelBody.status, "deleted");
    assert.deepEqual(voiceDelBody.deletedIds, [violin.id]);
    assert.deepEqual(
      voiceDelBody.facts.map((f) => f.id),
      [mia.id, bolt.id],
    );
    assert.equal(readFileSync(dbPath).includes("violin"), false);

    // Batch deletion + validation check.
    const badBatch = await fetch(`${srv2.url}/api/facts/delete-batch`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids: [123] }),
    });
    assert.equal(badBatch.status, 400);

    const batchRes = await fetch(`${srv2.url}/api/facts/delete-batch`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids: [mia.id, bolt.id] }),
    });
    assert.equal(batchRes.status, 200);
    const batchBody = await batchRes.json();
    assert.deepEqual(batchBody.deletedIds, [mia.id, bolt.id]);
    assert.deepEqual(batchBody.facts, []);
  });

  test("degrades fail-open on Worker 429, 500, and malformed JSON responses", async () => {
    const { dbPath } = createTempDbPath();
    let mode = "429";
    const workerUrl = await startStubWorker(() => {
      if (mode === "429") return { status: 429, body: { error: { message: "rate limited" } } };
      if (mode === "500") return { status: 500, body: { error: { message: "upstream down" } } };
      return { status: 200, body: { choices: [{ message: { content: "not-json{{" } }] } };
    });
    const srv = await startMemoryHttpServer({ dbPath, workerUrl });

    for (const nextMode of ["429", "500", "bad_json"]) {
      mode = nextMode;
      const res = await fetch(`${srv.url}/api/memory/utterance`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-vibe-token": "vibe_test_123" },
        body: JSON.stringify({ text: "My favorite color is green" }),
      });
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.status, "llm_unavailable");
      assert.deepEqual(data.facts, []);
    }

    const slowWorkerUrl = await startStubWorker(
      () => new Promise((resolve) => setTimeout(() => resolve({ status: 200, body: { choices: [] } }), 120)),
    );
    const slowLlm = createWorkerLlmClient({ workerUrl: slowWorkerUrl, timeoutMs: 25 });
    const timedOut = await slowLlm.analyzeUtterance({
      text: "Likes astronomy",
      existingFacts: [],
      vibeToken: "vibe_test_123",
    });
    assert.equal(timedOut.ok, false);
    assert.equal(timedOut.reason, "timeout");
  });

  test("persists structured multilingual {text, category} objects from Worker LLM", async () => {
    const { dbPath } = createTempDbPath();
    const workerUrl = await startStubWorker(() => ({
      status: 200,
      body: {
        choices: [
          {
            message: {
              content: JSON.stringify({
                add: [{ text: "Tiene una tortuga", category: "pets" }],
                deleteIds: [],
                deleteAmbiguous: [],
              }),
            },
          },
        ],
      },
    }));
    const srv = await startMemoryHttpServer({ dbPath, workerUrl });
    const res = await fetch(`${srv.url}/api/memory/utterance`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-vibe-token": "vibe_test_123" },
      body: JSON.stringify({ text: "Tengo una tortuga" }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.status, "updated");
    assert.equal(data.addedFacts[0].category, "pets");
  });

  test("supports DELETE /api/facts/:id, DELETE /api/facts, 404/400/413 validation, and strict CORS", async () => {
    const { dir, dbPath } = createTempDbPath();
    const legacyPath = path.join(dir, "facts.json");
    writeFileSync(
      legacyPath,
      JSON.stringify({
        facts: [
          { id: "f-one", text: "Name is Ada", createdAt: "2026-12-10T10:00:00Z" },
          { id: "f-two", text: "Loves strawberries", category: "favorites", createdAt: "2026-12-10T10:01:00Z" },
        ],
      }),
      "utf8",
    );
    const workerUrl = await startStubWorker(() => ({ status: 200, body: { choices: [] } }));
    const srv = await startMemoryHttpServer({ dbPath, workerUrl });

    assert.equal(existsSync(legacyPath), false);
    assert.equal(existsSync(`${legacyPath}.migrated`), true);

    const badPct = await fetch(`${srv.url}/api/facts/%E0%A4%A`, { method: "DELETE" });
    assert.equal(badPct.status, 400);

    const emptyId = await fetch(`${srv.url}/api/facts/`, { method: "DELETE" });
    assert.equal(emptyId.status, 400);

    const missing = await fetch(`${srv.url}/api/facts/unknown-id`, { method: "DELETE" });
    assert.equal(missing.status, 404);

    const deleted = await fetch(`${srv.url}/api/facts/f-one`, { method: "DELETE" });
    assert.equal(deleted.status, 200);
    const deletedBody = await deleted.json();
    assert.deepEqual(deletedBody.deletedIds, ["f-one"]);
    assert.deepEqual(
      deletedBody.facts.map((f) => ({ id: f.id, category: f.category })),
      [{ id: "f-two", category: "favorites" }],
    );

    const cleared = await fetch(`${srv.url}/api/facts`, { method: "DELETE" });
    assert.equal(cleared.status, 200);
    const clearedBody = await cleared.json();
    assert.deepEqual(clearedBody.deletedIds, ["f-two"]);
    assert.deepEqual(clearedBody.facts, []);

    const forbidden = await fetch(`${srv.url}/api/facts`, {
      headers: { origin: "https://unimatch-screening.github.io" },
    });
    assert.equal(forbidden.status, 403);

    const preflight = await fetch(`${srv.url}/api/facts`, {
      method: "OPTIONS",
      headers: { origin: "http://localhost:5173" },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), "http://localhost:5173");

    const badJson = await fetch(`${srv.url}/api/memory/utterance`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{bad-json",
    });
    assert.equal(badJson.status, 400);

    const oversized = await fetch(`${srv.url}/api/memory/utterance`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "x".repeat(40_000) }),
    });
    assert.equal(oversized.status, 413);
    assert.match((await oversized.json()).error, /too large/i);

    const notFound = await fetch(`${srv.url}/api/unknown`);
    assert.equal(notFound.status, 404);
  });

  test("GET /api/health probes SQLite and fails closed with 503 across health and /api/facts* on DB outage", async () => {
    const { dbPath } = createTempDbPath();
    const workerUrl = await startStubWorker(() => ({ status: 200, body: { choices: [] } }));
    const srv = await startMemoryHttpServer({ dbPath, workerUrl });

    const healthyRes = await fetch(`${srv.url}/api/health`);
    assert.equal(healthyRes.status, 200);
    assert.deepEqual(await healthyRes.json(), { ok: true, storage: "sqlite" });

    await srv.store.close();

    const degradedRes = await fetch(`${srv.url}/api/health`);
    assert.equal(degradedRes.status, 503);
    assert.deepEqual(await degradedRes.json(), { ok: false, storage: "sqlite" });

    const endpoints = [
      ["/api/facts", { method: "GET" }],
      ["/api/facts", { method: "DELETE" }],
      ["/api/facts/fact-1", { method: "DELETE" }],
      [
        "/api/facts/delete-batch",
        { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids: ["fact-1"] }) },
      ],
      [
        "/api/memory/utterance",
        {
          method: "POST",
          headers: { "content-type": "application/json", "x-vibe-token": "vibe_test_123" },
          body: JSON.stringify({ text: "Likes riding bicycles" }),
        },
      ],
    ];
    for (const [route, init] of endpoints) {
      const res = await fetch(`${srv.url}${route}`, init);
      assert.equal(res.status, 503, `expected 503 on ${init.method} ${route}`);
      assert.deepEqual(await res.json(), { error: "storage unavailable" });
    }
  });

  test("emits PII-free TelemetrySink and ErrorReporter JSON logs across custom and default console sinks", async () => {
    const { dbPath } = createTempDbPath();
    const secretToken = "vibe_secret_tok_999";
    const secretEmail = "alice@example.com";
    const secretText = "SuperSecretRabbit";

    const workerUrl = await startStubWorker(() => ({
      status: 200,
      body: { choices: [{ message: { content: JSON.stringify({ add: [`Has a ${secretText}`], deleteIds: [], deleteAmbiguous: [] }) } }] },
    }));

    const telemetryLines = [];
    const errorLines = [];
    const telemetry = createTelemetrySink({ sink: (line) => telemetryLines.push(line) });
    const errorReporter = createErrorReporter({ sink: (line) => errorLines.push(line) });

    const srv = await startMemoryHttpServer({ dbPath, workerUrl, telemetry, errorReporter });

    assert.equal((await fetch(`${srv.url}/api/health`)).status, 200);
    assert.equal(
      (await fetch(`${srv.url}/api/facts`, { method: "OPTIONS", headers: { origin: "http://localhost:5173" } })).status,
      204,
    );
    assert.equal(
      (await fetch(`${srv.url}/api/facts`, { headers: { origin: "https://unimatch-screening.github.io" } })).status,
      403,
    );

    const uttRes = await fetch(`${srv.url}/api/memory/utterance`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-vibe-token": secretToken },
      body: JSON.stringify({ text: `My email is ${secretEmail} and I have a ${secretText}` }),
    });
    assert.equal(uttRes.status, 200);
    const { facts } = await uttRes.json();
    assert.equal(facts.length, 1);

    assert.equal((await fetch(`${srv.url}/api/facts`)).status, 200);
    const delRes = await fetch(`${srv.url}/api/facts/${encodeURIComponent(facts[0].id)}`, { method: "DELETE" });
    assert.equal(delRes.status, 200);
    assert.equal(
      (
        await fetch(`${srv.url}/api/facts/delete-batch`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ids: [] }),
        })
      ).status,
      200,
    );
    assert.equal((await fetch(`${srv.url}/api/facts`, { method: "DELETE" })).status, 200);
    assert.equal((await fetch(`${srv.url}/api/unknown`)).status, 404);

    const badJsonRes = await fetch(`${srv.url}/api/memory/utterance`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-vibe-token": secretToken },
      body: `{"text": "${secretEmail} ${secretText}`,
    });
    assert.equal(badJsonRes.status, 400);

    const bigRes = await fetch(`${srv.url}/api/memory/utterance`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-vibe-token": secretToken },
      body: JSON.stringify({ text: `${secretEmail} ${secretText} ` + "x".repeat(40_000) }),
    });
    assert.equal(bigRes.status, 413);

    await srv.store.close();
    const healthDownRes = await fetch(`${srv.url}/api/health`);
    assert.equal(healthDownRes.status, 503);

    const parsedTelemetry = telemetryLines.map((line) => JSON.parse(line));
    const parsedErrors = errorLines.map((line) => JSON.parse(line));

    assert.equal(parsedTelemetry.length, 12);
    for (const rec of parsedTelemetry) {
      assert.equal(rec.event, "memory_api_request");
      assert.equal(typeof rec.requestId, "string");
      assert.ok(rec.requestId.length > 0);
      assert.equal(typeof rec.op, "string");
      assert.equal(typeof rec.status, "number");
      assert.equal(Number.isInteger(rec.latencyMs) && rec.latencyMs >= 0, true);
    }
    assert.deepEqual(
      parsedTelemetry.map((r) => ({ op: r.op, status: r.status })),
      [
        { op: "health", status: 200 },
        { op: "options", status: 204 },
        { op: "cors_rejected", status: 403 },
        { op: "utterance", status: 200 },
        { op: "list_facts", status: 200 },
        { op: "delete_fact", status: 200 },
        { op: "delete_batch", status: 200 },
        { op: "clear_facts", status: 200 },
        { op: "not_found", status: 404 },
        { op: "utterance", status: 400 },
        { op: "utterance", status: 413 },
        { op: "health", status: 503 },
      ],
    );
    assert.equal(parsedTelemetry[3].addedCount, 1);
    assert.equal(parsedTelemetry[5].deletedCount, 1);

    assert.deepEqual(
      parsedErrors.map((r) => ({ op: r.op, status: r.status, code: r.code })),
      [
        { op: "utterance", status: 400, code: "invalid_json" },
        { op: "utterance", status: 413, code: "payload_too_large" },
        { op: "health", status: 503, code: "storage_unavailable" },
      ],
    );

    const combinedCustom = [...telemetryLines, ...errorLines].join("\n");
    for (const sensitive of [secretToken, secretEmail, secretText]) {
      assert.equal(combinedCustom.includes(sensitive), false);
    }

    // Verify default console.log / console.error wiring when custom sinks are omitted.
    const origLog = console.log;
    const origError = console.error;
    const consoleLogs = [];
    const consoleErrors = [];
    console.log = (...args) => consoleLogs.push(args.map(String).join(" "));
    console.error = (...args) => consoleErrors.push(args.map(String).join(" "));
    try {
      const { dbPath: dbPath2 } = createTempDbPath("voice-lab-h2-default-");
      const defaultSrv = await startMemoryHttpServer({ dbPath: dbPath2, workerUrl });

      assert.equal((await fetch(`${defaultSrv.url}/api/health`)).status, 200);
      const uRes = await fetch(`${defaultSrv.url}/api/memory/utterance`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-vibe-token": secretToken },
        body: JSON.stringify({ text: `${secretEmail} ${secretText}` }),
      });
      const uBody = await uRes.json();
      assert.equal((await fetch(`${defaultSrv.url}/api/facts/${encodeURIComponent(uBody.facts[0].id)}`, { method: "DELETE" })).status, 200);
      assert.equal(
        (
          await fetch(`${defaultSrv.url}/api/memory/utterance`, {
            method: "POST",
            headers: { "content-type": "application/json", "x-vibe-token": secretToken },
            body: "{broken",
          })
        ).status,
        400,
      );
      assert.equal(
        (
          await fetch(`${defaultSrv.url}/api/memory/utterance`, {
            method: "POST",
            headers: { "content-type": "application/json", "x-vibe-token": secretToken },
            body: JSON.stringify({ text: `${secretText} ` + "x".repeat(40_000) }),
          })
        ).status,
        413,
      );
      await defaultSrv.store.close();
      assert.equal((await fetch(`${defaultSrv.url}/api/health`)).status, 503);

      const apiLogs = consoleLogs
        .filter((line) => line.includes("memory_api_request"))
        .map((line) => JSON.parse(line));
      const errLogs = consoleErrors
        .filter((line) => line.includes("memory_server_error"))
        .map((line) => JSON.parse(line));

      assert.equal(apiLogs.length, 6);
      for (const rec of apiLogs) {
        assert.equal(typeof rec.requestId, "string");
        assert.equal(typeof rec.op, "string");
        assert.equal(typeof rec.status, "number");
        assert.equal(typeof rec.latencyMs, "number");
      }
      assert.deepEqual(
        errLogs.map((r) => ({ op: r.op, status: r.status, code: r.code })),
        [
          { op: "utterance", status: 400, code: "invalid_json" },
          { op: "utterance", status: 413, code: "payload_too_large" },
          { op: "health", status: 503, code: "storage_unavailable" },
        ],
      );

      const combinedConsole = [...consoleLogs, ...consoleErrors].join("\n");
      for (const sensitive of [secretToken, secretEmail, secretText]) {
        assert.equal(combinedConsole.includes(sensitive), false);
      }
    } finally {
      console.log = origLog;
      console.error = origError;
    }
  });

  test("telemetry and errorReporter sanitize untrusted identifiers and codes", () => {
    const reqLines = [];
    const errLines = [];
    const telemetry = createTelemetrySink({ sink: (line) => reqLines.push(line) });
    const reporter = createErrorReporter({ sink: (line) => errLines.push(line) });

    telemetry.recordRequest({
      requestId: "alice@example.com",
      op: "vibe_secret_tok_999",
      status: 200,
      latencyMs: 12.7,
      addedCount: 0,
      deletedCount: -1,
    });
    reporter.reportError({
      requestId: "vibe_secret_tok_999",
      op: "health",
      status: 503,
      code: "SQLITE failed: SuperSecretRabbit",
    });

    const reqRec = JSON.parse(reqLines[0]);
    const errRec = JSON.parse(errLines[0]);
    assert.deepEqual(reqRec, {
      event: "memory_api_request",
      requestId: "unknown",
      op: "unknown",
      status: 200,
      latencyMs: 13,
    });
    assert.deepEqual(errRec, {
      event: "memory_server_error",
      requestId: "unknown",
      op: "health",
      status: 503,
      code: "internal_error",
    });
  });

  test("CLI entrypoint opens facts.db, migrates legacy facts.json, serves /api/health, and exits cleanly on SIGTERM", async () => {
    const { dir, dbPath } = createTempDbPath("voice-lab-cli-");
    const legacyPath = path.join(dir, "facts.json");
    writeFileSync(
      legacyPath,
      JSON.stringify({ facts: [{ id: "cli-1", text: "Has a turtle", createdAt: "2026-12-10T10:00:00Z" }] }),
      "utf8",
    );

    const entryPath = path.resolve(import.meta.dirname, "index.mjs");
    const child = spawn(process.execPath, [entryPath], {
      env: { ...process.env, PORT: "0", HOST: "127.0.0.1", MEMORY_DATA_DIR: dir },
      stdio: ["ignore", "pipe", "pipe"],
    });

    try {
      const listening = await new Promise((resolve, reject) => {
        let buffer = "";
        const timer = setTimeout(() => reject(new Error("CLI server start timeout")), 5000);
        child.stdout.on("data", (chunk) => {
          buffer += chunk.toString("utf8");
          for (const line of buffer.split("\n")) {
            if (line.includes("memory_server_listening")) {
              clearTimeout(timer);
              resolve(JSON.parse(line));
              return;
            }
          }
        });
        child.once("exit", (code) => {
          clearTimeout(timer);
          reject(new Error(`CLI exited early with ${code}`));
        });
      });

      const baseUrl = `http://${listening.host}:${listening.port}`;
      const healthRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(healthRes.status, 200);
      assert.deepEqual(await healthRes.json(), { ok: true, storage: "sqlite" });

      const factsRes = await fetch(`${baseUrl}/api/facts`);
      assert.equal(factsRes.status, 200);
      const { facts } = await factsRes.json();
      assert.deepEqual(
        facts.map((f) => ({ id: f.id, text: f.text, category: f.category })),
        [{ id: "cli-1", text: "Has a turtle", category: "general" }],
      );
      assert.equal(existsSync(dbPath), true);
      assert.equal(existsSync(`${legacyPath}.migrated`), true);

      const exitCode = await new Promise((resolve) => {
        child.once("exit", (code) => resolve(code));
        child.kill("SIGTERM");
      });
      assert.equal(exitCode, 0);
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGKILL");
      }
    }
  });
});
