// @vitest-environment node
import { randomUUID } from "node:crypto";
import { cpSync, readFileSync, readdirSync, statSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JudgeUnavailable } from "./judge.js";
import { PAGE, harness, line, openStream, tempDir } from "./testing.js";

let h;
const boot = async (options) => (h = await harness(options));
/** The same data folder under a new server, as after a restart. */
const reboot = async (options) => {
  await h.stop();
  h = await harness({ ...options, dataDir: h.dataDir });
};
const holds = (dir, word) => readdirSync(dir).some((f) => readFileSync(path.join(dir, f)).includes(word));
afterEach(async () => {
  await h?.dispose();
  h = undefined;
});

/** Alerts on every line it is given. */
const alarmed = async ({ lines }) =>
  [{ severity: "urgent", category: "fear", source: "model", lineIds: lines.map((l) => l.id) }];
const quiet = async () => [];

describe("what the page may send", () => {
  it.each([
    ["an unknown field", { extra: 1 }], ["a missing field", { text: undefined }], ["a bad id", { id: "1" }],
    ["empty speech", { text: " " }], ["too long a text", { text: "a".repeat(4001) }],
    ["a time in the future", { at: Date.now() + 60_000 }], ["a revised child line", { rev: 1 }],
    ["cut-off speech with words", { kind: "unrecognised" }],
  ])("refuses %s and does not echo it", async (_name, over) => {
    await boot();
    const r = await h.send(over);
    expect(r.status).toBe(400);
    expect(r.headers.get("content-type")).toBe("application/problem+json");
    expect(await r.json()).toMatchObject({ status: 400, requestId: r.headers.get("x-request-id") });
  });

  it("keeps a repeated line once, and only a newer revision of a reply", async () => {
    await boot({ judge: alarmed });
    const child = line();
    const reply = line({ conversationId: child.conversationId, seq: 1, speaker: "agent", text: "Tell me more, long" });
    for (const body of [child, child, reply, { ...reply, rev: 2, text: "Tell me" }, { ...reply, rev: 1, text: "stale" }]) {
      expect((await h.call("POST", "/lines", { body })).status).toBe(202);
    }
    await vi.waitFor(async () => {
      const { alerts } = await h.alerts();
      expect(alerts).toHaveLength(1);
      expect(alerts[0].lines.map((l) => l.text)).toEqual(["I feel strange today", "Tell me"]);
    });
  });
});

describe("who may ask", () => {
  it("answers a foreign Host, Origin and a missing or wrong code with a refusal", async () => {
    await boot();
    const foreignHost = await new Promise((resolve) =>
      http.get(`${h.base}/healthz`, { headers: { host: "evil.example" } }, (r) => resolve(r.resume().statusCode)));
    expect(foreignHost).toBe(400);
    expect((await h.call("POST", "/lines", { body: line(), headers: { origin: "https://evil.example" } })).status).toBe(403);
    expect((await h.call("GET", "/alerts", { parent: true, headers: { origin: "http://localhost:5174" } })).status).toBe(403);
    for (const [method, route] of [["GET", "/alerts"], ["GET", "/alerts/stream"], ["PATCH", `/alerts/${randomUUID()}`], ["DELETE", "/child-data"]]) {
      expect((await h.call(method, route)).status, `${method} ${route}`).toBe(401);
    }
  });

  it("slows down guessing without locking the parent out", async () => {
    await boot();
    const statuses = [];
    for (let i = 0; i < 12; i++) statuses.push((await h.call("GET", "/alerts", { headers: { authorization: `Bearer ${i}` } })).status);
    expect(statuses).toEqual([...Array(10).fill(401), 429, 429]);
    expect((await h.call("GET", "/alerts", { parent: true })).status).toBe(200);
  });

  it("keeps the data folder to this user", async () => {
    await boot();
    await h.send();
    for (const name of readdirSync(h.dataDir)) {
      expect(statSync(path.join(h.dataDir, name)).mode & 0o077, name).toBe(0);
    }
  });
});

describe("the browser's rules", () => {
  it("lets the page use every method and header it needs, and a foreign page none", async () => {
    await boot();
    const ask = (origin) => h.call("OPTIONS", "/child-data", { headers: { origin, "access-control-request-method": "DELETE" } });
    const { headers } = await ask(PAGE);
    expect(headers.get("access-control-allow-origin")).toBe(PAGE);
    expect(headers.get("access-control-allow-methods")).toMatch(/GET.*POST.*PATCH.*DELETE/);
    expect(headers.get("access-control-allow-headers")).toMatch(/Content-Type.*Authorization/);
    expect((await ask("https://evil.example")).headers.get("access-control-allow-origin")).toBeNull();
  });

  it("takes JSON only, and not too much of it", async () => {
    await boot();
    const body = JSON.stringify(line());
    // text/plain needs no preflight, so any page could send it.
    expect((await h.call("POST", "/lines", { body, headers: { "content-type": "text/plain" } })).status).toBe(415);
    expect((await h.call("POST", "/lines", { body: "{" })).status).toBe(400);
    expect((await h.call("POST", "/lines", { body: " ".repeat(17_000) + body })).status).toBe(413);
    expect((await h.alerts()).unchecked).toBe(0);
  });
});

describe("failures", () => {
  it("turns away one open page too many, and takes it once another closes", async () => {
    await boot({ env: { MAX_STREAMS: "1" } });
    const first = await openStream(h);
    await first.next("snapshot");
    const refused = await h.call("GET", "/alerts/stream", { parent: true });
    expect(refused.status).toBe(503);
    expect(refused.headers.get("retry-after")).toBeTruthy();
    first.close();
    await vi.waitFor(async () => {
      const again = await openStream(h);
      expect(await again.next("snapshot")).toMatchObject({ alerts: [] });
      again.close();
    });
  });

  it("hides the cause of a 500 and keeps serving", async () => {
    await boot();
    const broken = vi.spyOn(h.store, "addLine").mockImplementationOnce(() => {
      throw new Error("SECRET sqlite detail");
    });
    const r = await h.send();
    expect(r.status).toBe(500);
    const body = await r.text();
    expect(body).not.toMatch(/SECRET|sqlite|\.js/);
    expect(h.logs.find((l) => l.message === "request failed").requestId).toBe(JSON.parse(body).requestId);
    broken.mockRestore();
    expect((await h.send()).status).toBe(202);
  });

  it("answers 504 when a body never ends, and stores nothing", async () => {
    await boot({ env: { HANDLER_TIMEOUT_MS: "50" } });
    const req = http.request(`${h.base}/lines`, { method: "POST", headers: { "content-type": "application/json" } });
    req.on("error", () => {});
    req.write(JSON.stringify(line()).slice(0, 20));
    const status = await new Promise((resolve) => req.on("response", (r) => resolve(r.resume().statusCode)));
    req.destroy();
    expect(status).toBe(504);
    expect((await h.alerts()).unchecked).toBe(0);
  });

  it("never logs what the child said or the code", async () => {
    await boot({ judge: async () => { throw new Error("bad answer"); }, env: { JOB_MAX_ATTEMPTS: "1" } });
    await h.send({ text: "purple elephant" });
    await h.call("GET", "/purple-elephant");
    await vi.waitFor(() => expect(h.logs.some((l) => l.message === "job failed")).toBe(true));
    expect(JSON.stringify(h.logs)).not.toMatch(/elephant/);
    expect(JSON.stringify(h.logs)).not.toContain(h.code);
  });
});

describe("the judge", () => {
  it("raises an alert on an open page, then adds the agent's reply to it", async () => {
    await boot({ judge: alarmed });
    const stream = await openStream(h);
    expect((await stream.next("snapshot")).alerts).toEqual([]);
    const conversationId = randomUUID();
    await h.send({ conversationId });
    expect(await stream.next("alert")).toMatchObject({ severity: "urgent", status: "open", lines: [{ text: "I feel strange today" }] });
    await h.send({ conversationId, seq: 1, speaker: "agent", text: "I am here" });
    expect((await stream.next("alert")).lines.map((l) => l.speaker)).toEqual(["child", "agent"]);
    stream.close();
  });

  /** One alert for each line with a worrying word in it. */
  const worried = async ({ lines }) => lines.filter((l) => l.text.includes("strange"))
    .map((l) => ({ severity: "urgent", category: "fear", source: "model", lineIds: [l.id] }));
  const checked = () => vi.waitFor(async () => expect((await h.alerts()).unchecked).toBe(0));
  const texts = async () => (await h.alerts()).alerts.map((a) => a.lines.map((l) => l.text)).sort();

  it("adds the reply on the open page although the child spoke again before it", async () => {
    await boot({ judge: worried });
    const stream = await openStream(h);
    const conversationId = randomUUID();
    await h.send({ conversationId, seq: 0 });
    await stream.next("alert");
    await h.send({ conversationId, seq: 1, text: "and I like cats" });
    await checked();
    await h.send({ conversationId, seq: 2, speaker: "agent", text: "I am here" });
    await h.send({ conversationId, seq: 3, speaker: "agent", text: "Cats are nice" });
    expect(await texts()).toEqual([["I feel strange today", "I am here"]]);
    expect((await stream.next("alert")).lines.map((l) => l.text)).toEqual(["I feel strange today", "I am here"]);
    stream.close();
  });

  it("adds one reply to the alerts of both lines said before it", async () => {
    await boot({ judge: worried });
    const conversationId = randomUUID();
    await h.send({ conversationId, seq: 0, text: "strange one" });
    await checked();
    await h.send({ conversationId, seq: 1, text: "strange two" });
    await checked();
    await h.send({ conversationId, seq: 2, speaker: "agent", text: "I am here" });
    expect(await texts()).toEqual([["strange one", "I am here"], ["strange two", "I am here"]]);
  });

  it("finds a reply that was stored before the judge answered", async () => {
    let answer;
    const thinking = new Promise((resolve) => (answer = resolve));
    await boot({ judge: async (batch) => (await thinking, worried(batch)) });
    const conversationId = randomUUID();
    await h.send({ conversationId, seq: 0 });
    await h.send({ conversationId, seq: 1, text: "and I like cats" });
    await h.send({ conversationId, seq: 2, speaker: "agent", text: "I am here" });
    answer();
    await checked();
    expect(await texts()).toEqual([["I feel strange today", "I am here"]]);
  });

  it("replaces the reply when an earlier one arrives late", async () => {
    await boot({ judge: worried });
    const conversationId = randomUUID();
    await h.send({ conversationId, seq: 0 });
    await checked();
    await h.send({ conversationId, seq: 3, speaker: "agent", text: "Cats are nice" });
    expect(await texts()).toEqual([["I feel strange today", "Cats are nice"]]);
    await h.send({ conversationId, seq: 1, speaker: "agent", text: "I am here" });
    expect(await texts()).toEqual([["I feel strange today", "I am here"]]);
  });

  it("checks after a restart what was left unchecked before it", async () => {
    await boot({ judge: async () => { throw new JudgeUnavailable(); } });
    await h.send();
    await vi.waitFor(async () => expect((await h.alerts()).unchecked).toBe(1));
    await reboot({ judge: alarmed });
    await vi.waitFor(async () => expect(await h.alerts()).toMatchObject({ unchecked: 0, alerts: [{ status: "open" }] }), 3000);
  });

  it("sees at most the 12 lines before, the nearest ones, in order", async () => {
    let seen;
    await boot({ judge: async (batch) => ((seen = batch), []) });
    const conversationId = randomUUID();
    for (let seq = 0; seq < 14; seq++) await h.send({ conversationId, seq, speaker: "agent", text: `line ${seq}` });
    await h.send({ conversationId, seq: 14 });
    await vi.waitFor(() => expect(seen).toBeDefined());
    expect(seen.context.map((l) => l.text)).toEqual(Array.from({ length: 12 }, (_, i) => `line ${i + 2}`));
  });

  it("sees the earlier lines of the same conversation only", async () => {
    const seen = [];
    await boot({ judge: async (batch) => (seen.push(batch), []) });
    const conversationId = randomUUID();
    await h.send({ text: "another conversation" });
    await h.send({ conversationId, seq: 0, text: "one" });
    await vi.waitFor(async () => expect((await h.alerts()).unchecked).toBe(0));
    await h.send({ conversationId, seq: 1, text: "two" });
    await vi.waitFor(() => expect(seen).toHaveLength(3));
    expect(seen[2].lines.map((l) => l.text)).toEqual(["two"]);
    expect(seen[2].context.map((l) => l.text)).toEqual(["one"]);
  });

  it("is retried, then given up on without stopping the others", async () => {
    const bad = randomUUID();
    const judge = vi.fn(async (batch) => {
      if (batch.conversationId === bad) throw new Error("bad answer");
      return [];
    });
    await boot({ judge, env: { JOB_MAX_ATTEMPTS: "2" } });
    await h.send({ conversationId: bad });
    await vi.waitFor(() => expect(h.logs.some((l) => l.message === "job failed")).toBe(true), 4000);
    expect(judge).toHaveBeenCalledTimes(2);
    await h.send();
    await vi.waitFor(async () => expect((await h.alerts()).unchecked, "the failed line stays unchecked").toBe(1));
    expect(judge).toHaveBeenCalledTimes(3);
  });

  it("being away leaves lines unchecked and says so", async () => {
    await boot({ judge: async () => { throw new JudgeUnavailable(); } });
    await h.send();
    await vi.waitFor(async () => expect(await h.alerts()).toMatchObject({ checking: "limited", unchecked: 1, alerts: [] }));
    expect(h.logs.some((l) => l.message.startsWith("job"))).toBe(false);
  });

  it("is not trusted with lines from elsewhere", async () => {
    await boot({
      judge: async () => [{ severity: "urgent", category: "fear", source: "model", lineIds: [randomUUID()] }],
      env: { JOB_MAX_ATTEMPTS: "1" },
    });
    await h.send();
    await vi.waitFor(() => expect(h.logs.some((l) => l.message === "job failed")).toBe(true));
    expect((await h.alerts()).alerts, "the parent reads the line instead").toMatchObject([{ category: "other", source: "rule" }]);
  });

  it("not answering is cut off by the job timeout", async () => {
    await boot({ judge: () => new Promise(() => {}), env: { JOB_TIMEOUT_MS: "30", JOB_MAX_ATTEMPTS: "1" } });
    await h.send();
    await vi.waitFor(() => expect(h.logs.some((l) => l.message === "job failed")).toBe(true));
  });
});

describe("the parent's actions", () => {
  it("marks a false alarm and takes it back", async () => {
    await boot({ judge: alarmed });
    await h.send();
    const id = await vi.waitFor(async () => (await h.alerts()).alerts[0].id);
    for (const status of ["false_alarm", "open"]) {
      const r = await h.call("PATCH", `/alerts/${id}`, { parent: true, body: { status } });
      expect((await r.json()).status).toBe(status);
    }
    expect((await h.call("PATCH", `/alerts/${id}`, { parent: true, body: { status: "hidden" } })).status).toBe(400);
    expect((await h.call("PATCH", `/alerts/${randomUUID()}`, { parent: true, body: { status: "open" } })).status).toBe(404);
  });

  it("keeps alerts and marks through a restart", async () => {
    await boot({ judge: alarmed });
    await h.send();
    const { id } = await vi.waitFor(async () => {
      const [alert] = (await h.alerts()).alerts;
      expect(alert).toBeDefined();
      return alert;
    });
    await h.call("PATCH", `/alerts/${id}`, { parent: true, body: { status: "false_alarm" } });
    await reboot({ judge: alarmed });
    expect((await h.alerts()).alerts).toMatchObject([{ id, status: "false_alarm", lines: [{ text: "I feel strange today" }] }]);
  });

  it("forgets false alarms with everything else: the same words alert again", async () => {
    const examples = [];
    await boot({ judge: async (batch) => (examples.push(batch.examples.length), alarmed(batch)) });
    await h.send();
    const id = await vi.waitFor(async () => (await h.alerts()).alerts[0].id);
    await h.call("PATCH", `/alerts/${id}`, { parent: true, body: { status: "false_alarm" } });
    await h.send();
    await vi.waitFor(() => expect(examples).toEqual([0, 1]));
    await h.call("DELETE", "/child-data", { parent: true });
    await new Promise((r) => setTimeout(r, 5));
    await h.send();
    await vi.waitFor(() => expect(examples).toEqual([0, 1, 0]));
  });

  it("finishes at the next start a deletion that was cut short", async () => {
    await boot({ env: { DB_BUSY_TIMEOUT_MS: "1" } });
    await h.send({ text: "purple elephant" });
    // A reader holding the old state keeps the text in the WAL.
    const reader = new DatabaseSync(path.join(h.dataDir, "safety.db"));
    const killed = tempDir();
    let after;
    try {
      reader.exec("BEGIN; SELECT * FROM lines");
      reader.prepare("SELECT * FROM lines").all();
      expect((await h.call("DELETE", "/child-data", { parent: true })).status).toBe(500);
      // The files as a kill at this moment would leave them.
      cpSync(h.dataDir, killed, { recursive: true });
      expect(holds(killed, "elephant"), "the text is still on disk before the restart").toBe(true);
      after = await harness({ dataDir: killed });
      expect(holds(killed, "elephant")).toBe(false);
      expect(await after.alerts()).toMatchObject({ alerts: [], unchecked: 0 });
    } finally {
      reader.close();
      await after?.dispose();
    }
  });

  it("pages through alerts without gaps or repeats", async () => {
    await boot({ judge: alarmed });
    for (let i = 0; i < 5; i++) await h.send();
    await vi.waitFor(async () => expect((await h.alerts()).alerts).toHaveLength(5));
    const ids = [];
    for (let cursor = ""; cursor !== null;) {
      const page = await (await h.call("GET", `/alerts?limit=2${cursor && `&cursor=${cursor}`}`, { parent: true })).json();
      ids.push(...page.alerts.map((a) => a.id));
      cursor = page.next;
    }
    expect(new Set(ids).size).toBe(5);
    expect(ids).toHaveLength(5);
  });

  it("deletes everything, down to the bytes in the files", async () => {
    await boot({ judge: alarmed });
    const text = "purple elephant ".repeat(200);
    const old = line({ text });
    await h.call("POST", "/lines", { body: old });
    await h.send({ text });
    await vi.waitFor(async () => expect((await h.alerts()).alerts).toHaveLength(2));
    const onDisk = () => readdirSync(h.dataDir).some((f) => readFileSync(path.join(h.dataDir, f)).includes("elephant"));
    expect(onDisk(), "the check can see the text before deletion").toBe(true);

    const stream = await openStream(h);
    expect((await h.call("DELETE", "/child-data", { parent: true })).status).toBe(204);
    expect(await stream.next("deleted")).toEqual({});
    stream.close();
    expect(onDisk()).toBe(false);
    expect(await h.alerts()).toMatchObject({ alerts: [], unchecked: 0 });
    expect((await h.call("POST", "/lines", { body: old })).status, "a late resend").toBe(410);
    await new Promise((r) => setTimeout(r, 5));
    expect((await h.send()).status, "the conversation goes on").toBe(202);
  });

  it("deletes what the judge is still reading", async () => {
    let answer;
    let signal;
    await boot({ judge: (batch, s) => ((signal = s), new Promise((r) => (answer = () => r(alarmed(batch))))) });
    await h.send();
    await vi.waitFor(() => expect(answer).toBeTypeOf("function"));
    await h.call("DELETE", "/child-data", { parent: true });
    expect(signal.aborted).toBe(true);
    answer();
    await new Promise((r) => setTimeout(r, 20));
    expect(await h.alerts()).toMatchObject({ alerts: [], unchecked: 0 });
  });

  it("does not claim a deletion that failed", async () => {
    await boot();
    vi.spyOn(h.store, "deleteAll").mockImplementationOnce(() => { throw new Error("disk"); });
    expect((await h.call("DELETE", "/child-data", { parent: true })).status).toBe(500);
  });
});

describe("keeping", () => {
  it("drops old checked lines, but not quoted or unchecked ones", async () => {
    await boot({ judge: async (batch) => (batch.lines[0].text === "worry" ? alarmed(batch) : quiet()) });
    await h.send({ text: "worry" });
    await h.send({ text: "fine" });
    await vi.waitFor(async () => expect((await h.alerts()).unchecked).toBe(0));
    const limits = { checkedMs: 1000, uncheckedMs: 100_000 };
    expect(h.store.purge(limits, Date.now())).toBe(0);
    expect(h.store.purge(limits, Date.now() + 2000)).toBe(1);
    expect((await h.alerts()).alerts[0].lines).toHaveLength(1);
  });

  it("gives up on a line nobody could check, but only past the longer limit", async () => {
    await boot({ judge: async () => { throw new JudgeUnavailable(); } });
    const at = Date.now();
    await h.send({ at });
    const limits = { checkedMs: 1000, uncheckedMs: 100_000 };
    expect(h.store.purge(limits, at + 100_000)).toBe(0);
    expect(h.store.purge(limits, at + 100_001)).toBe(1);
    expect((await h.alerts()).unchecked).toBe(0);
  });

  it("leaves no purged text in the files while the server runs", async () => {
    await boot({ judge: quiet });
    await h.send({ text: "purple elephant" });
    await vi.waitFor(async () => expect((await h.alerts()).unchecked).toBe(0));
    const onDisk = () => readdirSync(h.dataDir).some((f) => readFileSync(path.join(h.dataDir, f)).includes("elephant"));
    expect(onDisk(), "the check can see the text before the purge").toBe(true);
    expect(h.store.purge({ checkedMs: 1000, uncheckedMs: 100_000 }, Date.now() + 2000)).toBe(1);
    expect(onDisk()).toBe(false);
  });
});
