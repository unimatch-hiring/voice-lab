// Regressions for the admin side of a security review: each test fails on the code before the fix.
import { beforeEach, describe, expect, it, vi } from "vitest";
import worker, { AddressGuard } from "./index.js";
import { issue, verify, MAX_TRIES, CODES_PER_DAY } from "./guard.js";

const ORIGIN = "https://unimatch-hiring.github.io";
const ADMIN = "admin-a@example.test";
const OTHER = "admin-b@example.test";
const ADMIN_IP = "203.0.113.7";

function fakeKv() {
  const store = new Map();
  return {
    store,
    get: async (k) => store.get(k) ?? null,
    put: async (k, v) => void store.set(k, v),
    delete: async (k) => void store.delete(k),
    list: async ({ prefix }) => ({
      keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })),
    }),
  };
}

/** Synchronous store, as Durable Object storage is. */
function store() {
  const data = new Map();
  return {
    get: (k) => (data.has(k) ? structuredClone(data.get(k)) : undefined),
    put: (k, v) => void data.set(k, structuredClone(v)),
    delete: (k) => data.delete(k),
  };
}

function fakeGuards() {
  const objects = new Map();
  return {
    idFromName: (n) => n,
    get: (name) => {
      if (!objects.has(name)) objects.set(name, new AddressGuard({ storage: { kv: store() } }));
      const o = objects.get(name);
      return { fetch: (url, init) => o.fetch(new Request(url, init)) };
    },
  };
}

async function twoAdmins() {
  const e = { ALLOWED_ORIGINS: ORIGIN, ADMIN_TOKEN: "bootstrap-secret", KEYS: fakeKv(), GUARD: fakeGuards() };
  await e.KEYS.put(`admin:${ADMIN}`, "U0AAAAAA");
  await e.KEYS.put(`admin:${OTHER}`, "U0BBBBBB");
  return e;
}

function req(path, { method = "POST", headers = {}, body, ip = ADMIN_IP } = {}) {
  return new Request(`https://worker.test${path}`, {
    method,
    headers: { origin: ORIGIN, "cf-connecting-ip": ip, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function stubSlack() {
  const sent = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_u, init) => {
    sent.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ ok: true }));
  });
  return sent;
}

/** Asks for a code and returns the one the bot DMed, or null. Without ctx the DM goes out inline. */
async function codeFor(e, email, sent) {
  const before = sent.length;
  await worker.fetch(req("/admin/signin", { body: { email } }), e);
  return sent.length > before ? sent.at(-1).text.match(/\d{8}/)[0] : null;
}

const verifyCode = (e, email, code) => worker.fetch(req("/admin/verify", { body: { email, code } }), e);

async function signIn(e, email, sent) {
  return (await (await verifyCode(e, email, await codeFor(e, email, sent))).json()).session;
}

const as = (session) => ({ "x-admin-session": session });
const listKeys = (e, session) => worker.fetch(req("/admin/keys", { method: "GET", headers: as(session) }), e);
const removeAs = (e, session, email) =>
  worker.fetch(req(`/admin/people/${encodeURIComponent(email)}`, { method: "DELETE", headers: as(session) }), e);
const addAs = (e, session, email, slack) =>
  worker.fetch(req("/admin/people", { headers: as(session), body: { email, slack } }), e);

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("taking someone off the admin list", () => {
  it("a session issued before the removal stays dead when the person is put back", async () => {
    const sent = stubSlack();
    const e = await twoAdmins();
    const old = await signIn(e, ADMIN, sent);
    const other = await signIn(e, OTHER, sent);

    await removeAs(e, other, ADMIN);
    await addAs(e, other, ADMIN, "U0AAAAAA");

    expect((await listKeys(e, old)).status).toBe(401);
  });

  it("a session dies when the Slack ID it was issued for is changed", async () => {
    const sent = stubSlack();
    const e = await twoAdmins();
    const session = await signIn(e, ADMIN, sent);

    await e.KEYS.put(`admin:${ADMIN}`, "U0SOMEONEELSE");

    expect((await listKeys(e, session)).status).toBe(401);
  });

  it("a code sent before the person left the list no longer buys a session", async () => {
    const sent = stubSlack();
    const e = await twoAdmins();
    const code = await codeFor(e, ADMIN, sent);

    await e.KEYS.delete(`admin:${ADMIN}`);

    expect((await verifyCode(e, ADMIN, code)).status).toBe(401);
  });

  it("removing a person erases their live code, so putting them back does not revive it", async () => {
    const sent = stubSlack();
    const e = await twoAdmins();
    const other = await signIn(e, OTHER, sent);
    const code = await codeFor(e, ADMIN, sent);

    await removeAs(e, other, ADMIN);
    await addAs(e, other, ADMIN, "U0AAAAAA");

    expect((await verifyCode(e, ADMIN, code)).status).toBe(401);
  });
});

describe("a session's own expiry", () => {
  it("a session row KV still serves past four hours is refused", async () => {
    const sent = stubSlack();
    const e = await twoAdmins();
    const session = await signIn(e, ADMIN, sent);

    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 5 * 3600_000);

    expect((await listKeys(e, session)).status).toBe(401);
  });
});

describe("sign-in codes under attack from another source", () => {
  const T0 = 1_000_000_000_000;

  it("a request from another source does not replace the admin's live code", () => {
    const s = store();
    issue(s, { hash: "code-A", source: "ip-admin", now: T0 });
    issue(s, { hash: "code-B", source: "ip-stranger", now: T0 + 1000 });

    expect(verify(s, { hash: "code-A", source: "ip-admin", now: T0 + 2000 }).ok).toBe(true);
  });

  it(`${MAX_TRIES} wrong guesses from a stranger do not burn the admin's live code`, () => {
    const s = store();
    issue(s, { hash: "real", source: "ip-admin", now: T0 });
    for (let i = 0; i < MAX_TRIES; i++) verify(s, { hash: `guess-${i}`, source: "ip-stranger", now: T0 + i });

    expect(verify(s, { hash: "real", source: "ip-admin", now: T0 + 100 }).ok).toBe(true);
  });

  it("strangers spending the address's daily cap do not lock out a source the admin signed in from", () => {
    const s = store();
    let t = T0;
    issue(s, { hash: "first", source: "ip-admin", now: t });
    expect(verify(s, { hash: "first", source: "ip-admin", now: t + 1000 }).ok).toBe(true);
    for (const src of ["ip-1", "ip-2", "ip-3", "ip-4"]) {
      for (let i = 0; i < CODES_PER_DAY; i++) {
        t += 16 * 60_000;
        issue(s, { hash: "x", source: src, now: t });
      }
    }

    expect(issue(s, { hash: "fresh", source: "ip-never-seen", now: t + 1000 })).toMatchObject({ issued: false, reason: "address" });
    expect(issue(s, { hash: "admin", source: "ip-admin", now: t + 1000 }).issued).toBe(true);
  });
});

describe("answers to a wrong code", () => {
  it("say the same for a listed and an unlisted address", async () => {
    const sent = stubSlack();
    const e = await twoAdmins();
    await codeFor(e, ADMIN, sent);
    await codeFor(e, "nobody@example.test", sent);

    const listed = await verifyCode(e, ADMIN, "00000000");
    const unlisted = await verifyCode(e, "nobody@example.test", "00000000");

    expect([listed.status, await listed.json()]).toEqual([unlisted.status, await unlisted.json()]);
  });
});

describe("the old shared bootstrap password", () => {
  it("opens nothing, even on an empty allowlist", async () => {
    const e = { ALLOWED_ORIGINS: ORIGIN, ADMIN_TOKEN: "bootstrap-secret", KEYS: fakeKv(), GUARD: fakeGuards() };
    const headers = { "x-admin-token": "bootstrap-secret" };

    const read = await worker.fetch(req("/admin/people", { method: "GET", headers }), e);
    const write = await worker.fetch(req("/admin/people", { headers, body: { email: "x@example.test", slack: "U0XXXXXX" } }), e);

    expect([read.status, write.status]).toEqual([401, 401]);
    expect(e.KEYS.store.size).toBe(0);
  });
});
