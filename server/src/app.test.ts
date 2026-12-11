import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openStore } from "./store.ts";
import { createApp } from "./app.ts";

let server: Server;
let base = "";

before(async () => {
  const app = createApp({ store: openStore(":memory:"), allowedOrigins: ["https://site.test"] });
  server = createServer(app);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => server.close());

const post = (path: string, body: string, headers: Record<string, string> = {}) =>
  fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body,
  });

test("what is posted for a child is what that child's GET returns", async () => {
  const r = await post("/children/mia/facts", JSON.stringify({ facts: ["Likes dinosaurs", "likes dinosaurs"] }));
  assert.equal(r.status, 201);
  const added = await r.json();
  assert.deepEqual(added.map((f: { text: string }) => f.text), ["Likes dinosaurs"]);

  const facts = await (await fetch(`${base}/children/mia/facts`)).json();
  assert.deepEqual(facts.map((f: { text: string }) => f.text), ["Likes dinosaurs"]);
  assert.deepEqual(await (await fetch(`${base}/children/leo/facts`)).json(), []);
});

test("the child id is decoded from the path, so any spelling of it is the same child", async () => {
  await post("/children/ana%20maria/facts", JSON.stringify({ facts: ["Speaks Spanish"] }));
  const facts = await (await fetch(`${base}/children/an%61%20maria/facts`)).json();
  assert.equal(facts[0]?.text, "Speaks Spanish");
  assert.equal((await fetch(`${base}/children/%E0%A4%A/facts`)).status, 400, "a broken escape");
});

test("a body that is not JSON, or not { facts: string[] }, is refused", async () => {
  for (const body of ["not json", "null", "{}", '{"facts":"x"}', '{"facts":[1]}', '{"facts":[{"core":true}]}', '{"facts":[{"text":"x","core":"yes"}]}']) {
    const r = await post("/children/mia/facts", body);
    assert.equal(r.status, 400, body);
  }
});

test("a child id that is too long is refused", async () => {
  const r = await fetch(`${base}/children/${"x".repeat(65)}/facts`);
  assert.equal(r.status, 400);
});

test("anything else is not found", async () => {
  assert.equal((await fetch(`${base}/children/mia`)).status, 404);
  assert.equal((await fetch(`${base}/`)).status, 404);
});

test("a listed origin and a local dev port may read; any other origin is refused", async () => {
  for (const origin of ["https://site.test", "http://localhost:5173", "http://127.0.0.1:4173"]) {
    const r = await fetch(`${base}/children/mia/facts`, { headers: { origin } });
    assert.equal(r.status, 200, origin);
    assert.equal(r.headers.get("access-control-allow-origin"), origin);
  }

  const refused = await fetch(`${base}/children/mia/facts`, { headers: { origin: "https://evil.test" } });
  assert.equal(refused.status, 403);
  assert.equal(refused.headers.get("access-control-allow-origin"), null);
});

test("a refused origin cannot write either", async () => {
  const r = await post("/children/mia/facts", JSON.stringify({ facts: ["Hates broccoli"] }), {
    origin: "http://localhost.evil.test",
  });
  assert.equal(r.status, 403);
  const facts = await (await fetch(`${base}/children/mia/facts`)).json();
  assert.ok(!facts.some((f: { text: string }) => f.text === "Hates broccoli"));
});

test("the preflight for a JSON POST or a DELETE is answered for an allowed origin only", async () => {
  const preflight = (origin: string, method = "POST") =>
    fetch(`${base}/children/mia/facts`, {
      method: "OPTIONS",
      headers: {
        origin,
        "access-control-request-method": method,
        "access-control-request-headers": "content-type",
      },
    });

  const ok = await preflight("http://localhost:5173");
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get("access-control-allow-origin"), "http://localhost:5173");
  assert.match(ok.headers.get("access-control-allow-methods") ?? "", /POST/);
  assert.match(ok.headers.get("access-control-allow-headers") ?? "", /content-type/);

  const refused = await preflight("https://evil.test");
  assert.equal(refused.headers.get("access-control-allow-origin"), null);

  const del = await preflight("http://localhost:5173", "DELETE");
  assert.match(del.headers.get("access-control-allow-methods") ?? "", /DELETE/);
  assert.match(del.headers.get("access-control-allow-methods") ?? "", /PATCH/);
});

const del = (path: string) => fetch(`${base}${path}`, { method: "DELETE" });
const textsOf = async (child: string) =>
  ((await (await fetch(`${base}/children/${child}/facts`)).json()) as { text: string }[]).map((f) => f.text);

test("a deleted fact is gone from that child's list, and only that one", async () => {
  const added = await (await post("/children/zoe/facts", JSON.stringify({ facts: ["Likes owls", "Has a bike"] }))).json();

  const r = await del(`/children/zoe/facts/${added[0].id}`);
  assert.equal(r.status, 204);
  assert.deepEqual(await textsOf("zoe"), ["Has a bike"]);

  assert.equal((await del(`/children/zoe/facts/${added[0].id}`)).status, 404, "already gone");
});

test("a fact cannot be deleted through another child's address", async () => {
  const [fact] = await (await post("/children/ivy/facts", JSON.stringify({ facts: ["Plays chess"] }))).json();

  assert.equal((await del(`/children/max/facts/${fact.id}`)).status, 404);
  assert.deepEqual(await textsOf("ivy"), ["Plays chess"]);
});

test("a fact id that is not a whole number is refused", async () => {
  for (const id of ["abc", "1.5", "-1", "1e3"]) {
    assert.equal((await del(`/children/zoe/facts/${id}`)).status, 400, id);
  }
});

const patch = (path: string, body: string) =>
  fetch(`${base}${path}`, { method: "PATCH", headers: { "content-type": "application/json" }, body });

test("a fact posted as core comes back core", async () => {
  const added = await (
    await post("/children/kim/facts", JSON.stringify({ facts: [{ text: "Is called Kim", core: true }, "Likes kites"] }))
  ).json();
  assert.deepEqual(
    added.map((f: { text: string; core: boolean; priority: number }) => [f.text, f.core, f.priority]),
    [["Is called Kim", true, 1], ["Likes kites", false, 1]],
  );
});

test("a PATCH changes a fact's priority and reorders the list", async () => {
  const [owls] = await (await post("/children/eva/facts", JSON.stringify({ facts: ["Likes owls", "Has a bike"] }))).json();

  const r = await patch(`/children/eva/facts/${owls.id}`, JSON.stringify({ delta: 2 }));
  assert.equal(r.status, 200);
  assert.equal((await r.json()).priority, 3);
  assert.deepEqual(await textsOf("eva"), ["Likes owls", "Has a bike"]);

  assert.equal((await patch(`/children/max/facts/${owls.id}`, '{"delta":1}')).status, 404, "another child's fact");
  for (const body of ["{}", '{"delta":1.5}', '{"delta":"1"}', '{"delta":1001}']) {
    assert.equal((await patch(`/children/eva/facts/${owls.id}`, body)).status, 400, body);
  }
});
