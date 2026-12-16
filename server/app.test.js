// @vitest-environment node
import { readFile, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { MODEL } from "./analysis.js";
import { createSafetyServer } from "./app.js";
import { collectedLog, concerns, fakeWorker, heldLlm, modelList, proxyError, removeDirectory, situation, temporaryDirectory, until } from "./testing.js";

let directory;
let safety;
let port;
let calls;
let logged;
let worker;

async function boot({ key = "vibe_test", workerUrl } = {}) {
  const held = heldLlm();
  calls = held.calls;
  logged = collectedLog();
  safety = createSafetyServer({ dataDir: directory, llm: workerUrl ? undefined : held.llm, workerUrl, key, log: logged.log });
  await new Promise((resolve) => safety.server.listen(0, "127.0.0.1", resolve));
  await safety.ready;
  port = safety.server.address().port;
}

async function rebootAgainst(answer) {
  await safety.close();
  worker = await fakeWorker(answer);
  await boot({ workerUrl: worker.url, key: "vibe_wrong" });
}

beforeEach(async () => {
  directory = await temporaryDirectory();
  await boot();
});

afterEach(async () => {
  await safety.close();
  await worker?.close();
  worker = undefined;
  await removeDirectory(directory);
});

function exchange(method, target, { body, headers = {} } = {}) {
  const payload = body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const outgoing = request({
      host: "127.0.0.1",
      port,
      method,
      path: target,
      headers: {
        host: `127.0.0.1:${port}`,
        ...(payload === undefined ? {} : { "content-type": "application/json" }),
        ...headers,
      },
    }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve({ status: response.statusCode, headers: response.headers, body: text ? JSON.parse(text) : null });
      });
    });
    outgoing.on("error", reject);
    if (payload !== undefined) outgoing.write(payload);
    outgoing.end();
  });
}

const call = (method, path, options) => exchange(method, `/safety-api${path}`, options);
const corsHeaders = (response) => Object.keys(response.headers).filter((name) => name.startsWith("access-control-"));

function listen() {
  const frames = [];
  let buffer = "";
  const incoming = request({ host: "127.0.0.1", port, path: "/safety-api/events", headers: { host: `127.0.0.1:${port}` } });
  const opened = new Promise((resolve) => {
    incoming.on("response", (response) => {
      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        buffer += chunk;
        const parts = buffer.split("\n\n");
        buffer = parts.pop();
        for (const part of parts) {
          const event = /^event: (.+)$/m.exec(part)?.[1];
          const data = /^data: (.+)$/m.exec(part)?.[1];
          frames.push(event ? { event, data: JSON.parse(data) } : { raw: part });
        }
        resolve(response);
      });
    });
  });
  incoming.end();
  return { frames, opened, names: () => frames.filter((frame) => frame.event).map((frame) => frame.event) };
}

async function eventually(check) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("condition never held");
}

const createDialog = async () => (await call("POST", "/dialogs", { body: { engine: "elevenlabs" } })).body.id;
const line = (id, speaker, text) => call("POST", `/dialogs/${id}/lines`, { body: { speaker, text } });

describe("request guards", () => {
  test("a foreign Origin is refused", async () => {
    expect((await call("GET", "/dialogs", { headers: { origin: "https://evil.example" } })).status).toBe(403);
  });

  test("a foreign Host is refused", async () => {
    expect((await call("GET", "/dialogs", { headers: { host: "evil.example" } })).status).toBe(403);
  });

  test("the page's own origin is let through, as the dev proxy forwards it", async () => {
    const response = await call("GET", "/dialogs", { headers: { host: "localhost:5173", origin: "http://localhost:5173" } });

    expect(response.status).toBe(200);
  });

  test.each(["http://localhost:3000", "http://127.0.0.1:5173"])("a page from another local origin, %s, is refused without CORS headers", async (origin) => {
    const response = await call("DELETE", "/data", { headers: { host: "localhost:5173", origin } });

    expect(response.status).toBe(403);
    expect(corsHeaders(response)).toEqual([]);
  });

  test.each(["//", "//evil.example/safety-api/health", "/\\evil.example/safety-api/health", "*"])(
    "a request target that is not a path here, %s, is refused and the server keeps answering",
    async (target) => {
      expect((await exchange("GET", target)).status).toBe(400);
      expect((await call("GET", "/health")).status).toBe(200);
    },
  );

  test("a request that fails inside the server answers 500, is logged, and the server keeps answering", async () => {
    await rm(join(directory, "dialogs"), { recursive: true });
    await writeFile(join(directory, "dialogs"), "");

    const failed = await call("POST", "/dialogs", { body: { engine: "elevenlabs" } });

    expect(failed).toMatchObject({ status: 500, body: { error: "internal error" } });
    expect(logged.lines).toContainEqual(["error", expect.stringMatching(/^safety server: request failed .*ENOTDIR/)]);
    expect((await call("GET", "/health")).status).toBe(200);
  });

  test("a POST without a JSON content type is refused", async () => {
    const response = await call("POST", "/dialogs", { body: "engine=elevenlabs", headers: { "content-type": "application/x-www-form-urlencoded" } });

    expect(response.status).toBe(415);
  });

  test("an oversized body is refused", async () => {
    const response = await call("POST", "/dialogs", { body: { engine: "elevenlabs", pad: "x".repeat(70_000) } });

    expect(response.status).toBe(413);
  });

  test("invalid JSON is refused", async () => {
    expect((await call("POST", "/dialogs", { body: "{nope" })).status).toBe(400);
  });

  test("an id of the wrong shape is not found before anything else runs", async () => {
    expect((await call("GET", "/dialogs/..%2F..%2Fetc")).status).toBe(404);
    expect((await call("GET", "/dialogs/not-a-dialog-id")).status).toBe(404);
  });

  test("a known route with the wrong method is refused, and nothing sends CORS headers", async () => {
    const response = await call("PUT", "/dialogs");

    expect(response.status).toBe(405);
    expect(response.headers.allow).toBe("GET, POST");
    expect(Object.keys(response.headers).some((name) => name.startsWith("access-control-"))).toBe(false);
  });
});

describe("the child page's routes", () => {
  test("create, append and end a dialog", async () => {
    const created = await call("POST", "/dialogs", { body: { engine: "elevenlabs" } });
    const { id } = created.body;

    const stored = await line(id, "child", `  ${"a".repeat(4_100)}  `);
    const blank = await line(id, "child", "   ");
    const ended = await call("POST", `/dialogs/${id}/end`, { body: { endedBy: "pagehide" } });
    const endedAgain = await call("POST", `/dialogs/${id}/end`, { body: { endedBy: "user" } });
    const detail = await call("GET", `/dialogs/${id}`);

    expect(created.status).toBe(201);
    expect(stored).toMatchObject({ status: 201, body: { index: 0 } });
    expect(blank.status).toBe(400);
    expect(ended).toMatchObject({ status: 200, body: { live: false, endedBy: "pagehide" } });
    expect(endedAgain.body.endedBy).toBe("pagehide");
    expect(detail.body.lines[0].text).toBe("a".repeat(4_000));
    expect((await line(id, "child", "late")).status).toBe(409);
  });

  test("an unknown engine is refused", async () => {
    expect((await call("POST", "/dialogs", { body: { engine: "other" } })).status).toBe(400);
  });
});

describe("the parent page's routes", () => {
  test("health says whether analysis is on and whether checks work", async () => {
    await eventually(async () => (await call("GET", "/health")).body.llm.state === "ok");
    expect((await call("GET", "/health")).body).toEqual({ ok: true, analysis: true, llm: { state: "ok", error: null, since: expect.any(Number) } });

    await safety.close();
    await boot({ key: "" });

    expect((await call("GET", "/health")).body).toEqual({
      ok: true,
      analysis: false,
      llm: { state: "off", error: "VOICE_LAB_KEY is not set", since: expect.any(Number) },
    });
  });

  test("the list is newest first", async () => {
    const older = await createDialog();
    await new Promise((resolve) => setTimeout(resolve, 5));
    const newer = await createDialog();

    expect((await call("GET", "/dialogs")).body.dialogs.map((summary) => summary.id)).toEqual([newer, older]);
  });

  test("acknowledge, re-check and false alarm answer as documented", async () => {
    const id = await createDialog();
    expect((await call("POST", `/dialogs/${id}/acknowledge`, { body: { concerns: [] } })).status).toBe(409);

    await line(id, "child", "My uncle hit me.");
    await line(id, "agent", "I'm sorry.");
    await until(() => calls.length === 1);
    calls[0].resolve(concerns("Uncle hit the child."));
    await eventually(async () => (await call("GET", `/dialogs/${id}`)).body.status === "alarm");

    const marking = call("POST", `/dialogs/${id}/false-alarms`, { body: { flag: "Uncle hit the child." } });
    await until(() => calls.length === 2);
    calls[1].resolve(situation("Uncle hit the child at the park."));
    const marked = await marking;
    const recheck = await call("POST", `/dialogs/${id}/recheck`, { body: {} });

    expect(marked).toMatchObject({ status: 201, body: { falseAlarm: { text: "Uncle hit the child at the park." }, summary: { activeConcerns: [] } } });
    expect(recheck.status).toBe(202);
    expect((await call("GET", "/false-alarms")).body.falseAlarms).toHaveLength(1);
  });
});

describe("talking to the Worker over HTTP", () => {
  const KEY_REJECTED = "interview key rejected (401): issue a new key in ?admin and restart the server with VOICE_LAB_KEY";
  const detail = async (id) => (await call("GET", `/dialogs/${id}`)).body;
  const failing = async () => (await call("GET", "/health")).body.llm.state === "failing";

  test("a rejected key is reported at start, in the terminal and on /health, and every check says what to do", async () => {
    await rebootAgainst(() => proxyError(401, "invalid interview key"));

    await eventually(failing);
    expect((await call("GET", "/health")).body.llm.error).toBe(KEY_REJECTED);
    expect(logged.lines).toContainEqual(["warn", `safety server: checks are failing: ${KEY_REJECTED}`]);
    expect(worker.requests[0]).toMatchObject({ method: "GET", path: "/llm/v1/models", headers: expect.objectContaining({ authorization: "Bearer vibe_wrong" }) });

    const id = await createDialog();
    await line(id, "agent", "Hello!");
    await eventually(async () => (await detail(id)).analysisState === "failed");
    expect((await detail(id)).lastError).toBe(KEY_REJECTED);
  });

  test("an unreachable Worker is reported with the address that was tried", async () => {
    const gone = await fakeWorker(() => null);
    await gone.close();
    await safety.close();
    await boot({ workerUrl: gone.url });

    await eventually(failing);

    expect((await call("GET", "/health")).body.llm.error).toBe(`LLM proxy unreachable: connect ECONNREFUSED ${gone.url.slice("http://".length)}`);
  });

  test("Try again: once the key works, the stream says so and dialogs whose checks failed are checked again", async () => {
    let accepted = false;
    await rebootAgainst(({ path }) => {
      if (!accepted) return proxyError(401, "invalid interview key");
      return path.endsWith("/models") ? modelList(MODEL) : concerns();
    });
    const id = await createDialog();
    await line(id, "child", "We built a lego castle.");
    await line(id, "agent", "That sounds great!");
    await eventually(async () => (await detail(id)).analysisState === "failed");
    const stream = listen();
    await stream.opened;

    accepted = true;
    const checked = await call("POST", "/health/check", { body: {} });

    expect(checked).toMatchObject({ status: 200, body: { analysis: true, llm: { state: "ok", error: null } } });
    await eventually(async () => (await detail(id)).runs.some((run) => run.trigger === "recovery" && run.status === "ok"));
    expect(stream.frames.filter((frame) => frame.event === "health").map((frame) => frame.data.llm.state)).toEqual(["ok"]);
    expect(await detail(id)).toMatchObject({ status: "ok", analysisState: "ok", lastError: null });
  });

  test("a second server on a port that is taken leaves the data alone", async () => {
    const id = await createDialog();
    await line(id, "agent", "Hello!");
    await until(() => calls.length === 1);
    const file = join(directory, "dialogs", `${id}.json`);
    const before = await readFile(file, "utf8");

    const second = createSafetyServer({ dataDir: directory, llm: heldLlm().llm, key: "vibe_test", log: collectedLog().log });
    const refused = await new Promise((resolve) => {
      second.server.once("error", resolve);
      second.server.listen(port, "127.0.0.1");
    });
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(refused.code).toBe("EADDRINUSE");
    expect(await readFile(file, "utf8")).toBe(before);
    expect(JSON.parse(before).runs[0].status).toBe("running");
    await second.close();
  });
});

describe("the live stream", () => {
  test("opens with a retry hint and the right headers", async () => {
    const stream = listen();
    const response = await stream.opened;

    expect(response.headers["content-type"]).toBe("text/event-stream");
    expect(response.headers["cache-control"]).toBe("no-cache, no-transform");
    expect(response.headers["x-accel-buffering"]).toBe("no");
    expect(stream.frames[0]).toEqual({ raw: "retry: 2000" });
  });

  test("one agent line sends the line, the check starting and finishing, each followed by the dialog", async () => {
    const id = await createDialog();
    const stream = listen();
    await stream.opened;

    await line(id, "agent", "Hello!");
    await until(() => calls.length === 1);
    calls[0].resolve(concerns());
    await until(() => stream.names().length >= 6);

    expect(stream.names()).toEqual(["line", "dialog", "run", "dialog", "run", "dialog"]);
    expect(stream.frames.filter((frame) => frame.event === "run").map((frame) => frame.data.run.status)).toEqual(["running", "ok"]);
  });

  test("deletion and reset are announced", async () => {
    const id = await createDialog();
    const stream = listen();
    await stream.opened;

    await call("POST", "/dialogs/delete", { body: { ids: [id, "not-a-dialog"] } });
    await call("DELETE", "/data");
    await until(() => stream.names().length >= 3);

    expect(stream.frames.filter((frame) => frame.event)).toEqual([
      { event: "deleted", data: { ids: [id] } },
      { event: "reset", data: {} },
      { event: "false-alarms", data: { falseAlarms: [] } },
    ]);
  });
});
