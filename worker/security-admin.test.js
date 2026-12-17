// Regressions for the admin side of a security review: each test fails on the code before the fix.
import { beforeEach, describe, expect, it, vi } from "vitest";
import worker, { AddressGuard } from "./index.js";
import { CODES_PER_DAY_PER_ADDRESS, MAX_TRIES } from "./guard.js";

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
    dump: () => Object.fromEntries(data),
  };
}

function fakeGuards() {
  const objects = new Map();
  return {
    peek: (name) => objects.get(name)?.store.dump() ?? null,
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

/**
 * Asks for a code: the request token and label the page gets, and the code the bot DMed (or
 * null). Without ctx the DM goes out inline.
 */
async function ask(e, email, sent, { ip = ADMIN_IP, device } = {}) {
  const before = sent.length;
  const r = await worker.fetch(req("/admin/signin", { body: device ? { email, device } : { email }, ip }), e);
  const { request, label } = await r.json();
  const dm = sent.slice(before).find((m) => /\b\d{8}\b/.test(m.text));
  return { request, label, code: dm?.text.match(/\b\d{8}\b/)[0] ?? null, dm: dm?.text };
}

const verifyCode = (e, email, code, request, { ip = ADMIN_IP } = {}) =>
  worker.fetch(req("/admin/verify", { body: { email, code, request }, ip }), e);

async function codeFor(e, email, sent) {
  const { code, request } = await ask(e, email, sent);
  return { code, request };
}

async function signIn(e, email, sent) {
  const { code, request } = await codeFor(e, email, sent);
  return (await (await verifyCode(e, email, code, request)).json()).session;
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
    const { code, request } = await codeFor(e, ADMIN, sent);

    await e.KEYS.delete(`admin:${ADMIN}`);

    expect((await verifyCode(e, ADMIN, code, request)).status).toBe(401);
  });

  it("removing a person erases their live code, so putting them back does not revive it", async () => {
    const sent = stubSlack();
    const e = await twoAdmins();
    const other = await signIn(e, OTHER, sent);
    const { code, request } = await codeFor(e, ADMIN, sent);

    await removeAs(e, other, ADMIN);
    await addAs(e, other, ADMIN, "U0AAAAAA");

    expect((await verifyCode(e, ADMIN, code, request)).status).toBe(401);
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

describe("a sign-in code bound to its request, not to an IP", () => {
  const STRANGER_IP = "198.51.100.66";

  it("still signs the admin in when their IP changes between asking and typing the code", async () => {
    const sent = stubSlack();
    const e = await twoAdmins();
    const { code, request } = await ask(e, ADMIN, sent);

    const r = await verifyCode(e, ADMIN, code, request, { ip: "2001:db8::7" });

    expect(r.status).toBe(200);
  });

  it("a stranger's request after the admin's leaves the admin's code working, under another label", async () => {
    const sent = stubSlack();
    const e = await twoAdmins();
    const mine = await ask(e, ADMIN, sent);
    const theirs = await ask(e, ADMIN, sent, { ip: STRANGER_IP });

    expect(theirs.label).not.toBe(mine.label);
    expect(mine.dm).toContain(mine.label);
    expect(theirs.dm).toContain(theirs.label);
    expect((await verifyCode(e, ADMIN, mine.code, mine.request)).status).toBe(200);
  });

  it(`${MAX_TRIES} wrong guesses on a stranger's own request do not burn the admin's code`, async () => {
    const sent = stubSlack();
    const e = await twoAdmins();
    const mine = await ask(e, ADMIN, sent);
    const theirs = await ask(e, ADMIN, sent, { ip: STRANGER_IP });
    const wrong = mine.code === "00000000" ? "00000001" : "00000000";
    for (let i = 0; i < MAX_TRIES; i++) await verifyCode(e, ADMIN, wrong, theirs.request, { ip: STRANGER_IP });

    expect((await verifyCode(e, ADMIN, mine.code, mine.request)).status).toBe(200);
  });

  it("strangers spending the address's daily ceiling and its rate limit do not stop the admin's known device", async () => {
    const sent = stubSlack();
    const e = await twoAdmins();
    const limiter = { open: true, limit: async () => ({ success: limiter.open }) };
    e.SIGNIN_LIMIT = limiter;
    const first = await ask(e, ADMIN, sent);
    const { device } = await (await verifyCode(e, ADMIN, first.code, first.request)).json();

    for (let i = 0; i < CODES_PER_DAY_PER_ADDRESS; i++) await ask(e, ADMIN, sent, { ip: `198.51.100.${i + 1}` });
    limiter.open = false;

    expect((await ask(e, ADMIN, sent, { ip: STRANGER_IP })).code, "a new device is still limited").toBeNull();
    const again = await ask(e, ADMIN, sent, { ip: "2001:db8::9", device });
    expect(again.code).not.toBeNull();
    expect((await verifyCode(e, ADMIN, again.code, again.request, { ip: "2001:db8::9" })).status).toBe(200);
  });

  it("a device token stolen and used from another IP does not cut the admin off on their own device", async () => {
    const sent = stubSlack();
    const e = await twoAdmins();
    const first = await ask(e, ADMIN, sent);
    const { device } = await (await verifyCode(e, ADMIN, first.code, first.request)).json();

    for (let i = 0; i < 12; i++) await ask(e, ADMIN, sent, { ip: STRANGER_IP, device });
    for (let i = 0; i < CODES_PER_DAY_PER_ADDRESS; i++) await ask(e, ADMIN, sent, { ip: `198.51.100.${i + 1}` });
    e.SIGNIN_LIMIT = { limit: async () => ({ success: false }) };

    expect((await ask(e, ADMIN, sent, { ip: STRANGER_IP, device })).code, "the thief's IP is spent").toBeNull();
    const mine = await ask(e, ADMIN, sent, { device });
    expect(mine.code).not.toBeNull();
    expect((await verifyCode(e, ADMIN, mine.code, mine.request)).status).toBe(200);
  });
});

describe("a change of an admin's Slack ID", () => {
  it("a code sent to the old Slack ID buys no session", async () => {
    const sent = stubSlack();
    const e = await twoAdmins();
    const other = await signIn(e, OTHER, sent);
    const { code, request } = await codeFor(e, ADMIN, sent);

    expect((await addAs(e, other, ADMIN, "U0NEWSLACK")).status).toBe(200);

    expect((await verifyCode(e, ADMIN, code, request)).status).toBe(401);
    const fresh = await codeFor(e, ADMIN, sent);
    expect(sent.at(-1).channel, "the next code goes to the new ID").toBe("U0NEWSLACK");
    expect((await verifyCode(e, ADMIN, fresh.code, fresh.request)).status).toBe(200);
  });
});

describe("verifying a code for something that is not an address", () => {
  it.each(["admins", "alerts"])("leaves the %s guard untouched", async (name) => {
    const sent = stubSlack();
    const e = await twoAdmins();
    const other = await signIn(e, OTHER, sent);
    await removeAs(e, other, ADMIN);
    const before = JSON.stringify(e.GUARD.peek(name));

    const r = await verifyCode(e, name, "12345678", "x");

    expect(r.status).toBe(401);
    expect(JSON.stringify(e.GUARD.peek(name))).toBe(before);
  });
});

describe("answers to a wrong code", () => {
  it("say the same for a listed and an unlisted address", async () => {
    const sent = stubSlack();
    const e = await twoAdmins();
    const listedAsk = await codeFor(e, ADMIN, sent);
    const unlistedAsk = await codeFor(e, "nobody@example.test", sent);

    const listed = await verifyCode(e, ADMIN, "00000000", listedAsk.request);
    const unlisted = await verifyCode(e, "nobody@example.test", "00000000", unlistedAsk.request);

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
