// Regressions for the voice relay side of a security review: each test fails on the code before the fix.
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker, { LlmBudget } from "./index.js";
import { ENGINE_MISMATCH_REASON } from "./agent.js";
import {
  EXPIRED_KEY_GRACE_MS, KEY_EXPIRED_REASON, MAX_ELEVENLABS_CONVERSATION_MINUTES, openVoiceSession,
} from "./voice.js";

const ORIGIN = "http://localhost:5173";
const keyName = (token) => `key2:${createHash("sha256").update(token).digest("hex")}`;

function fakeBudgets() {
  const objects = new Map();
  return {
    idFromName: (n) => n,
    get: (name) => {
      if (!objects.has(name)) {
        const data = new Map();
        objects.set(name, new LlmBudget({
          storage: {
            kv: { get: (k) => data.get(k), put: (k, v) => void data.set(k, v) },
            getAlarm: async () => null,
            setAlarm: async () => {},
            deleteAll: async () => data.clear(),
          },
        }));
      }
      const o = objects.get(name);
      return { fetch: (url, init) => o.fetch(new Request(url, init)) };
    },
  };
}

function env(record) {
  const keys = new Map([[keyName("vibe_k"), JSON.stringify(record)]]);
  return {
    ALLOWED_ORIGINS: ORIGIN,
    ELEVENLABS_AGENT_ID: "agent_test",
    ELEVENLABS_API_KEY: "el-test",
    AGENT_TICKET_SECRET: "ticket-secret",
    DEEPGRAM_API_KEY: "dg-test",
    KEYS: {
      store: keys,
      get: async (k) => keys.get(k) ?? null,
      list: async ({ prefix }) => ({ keys: [...keys.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) }),
    },
    LLM_BUDGET: fakeBudgets(),
  };
}

class FakeSocket extends EventTarget {
  closed = null;
  accept() {}
  send() {}
  close(code, reason) {
    if (this.closed) throw new Error("closed");
    this.closed = { code, reason };
  }
}

/** Node refuses status 101; the Workers runtime answers an upgrade with it. */
class WorkersResponse extends Response {
  constructor(body, init = {}) {
    super(body, init.status === 101 ? { ...init, status: 200 } : init);
    if (init.status === 101) Object.defineProperties(this, { status: { value: 101 }, webSocket: { value: init.webSocket } });
  }
}

function stubSockets() {
  const server = new FakeSocket();
  const upstream = new FakeSocket();
  vi.stubGlobal("WebSocketPair", function WebSocketPair() { return { 0: new FakeSocket(), 1: server }; });
  vi.stubGlobal("Response", WorkersResponse);
  const fetchSpy = vi.fn(async () => ({ status: 101, webSocket: upstream }));
  const signed = "wss://api.elevenlabs.io/v1/convai/conversation?agent_id=agent_test&conversation_signature=sig";
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) =>
    String(url).includes("/get-signed-url") ? new Response(JSON.stringify({ signed_url: signed })) : fetchSpy(url, init),
  );
  return { server, upstream, fetchSpy };
}

async function agentSocketUrl(e) {
  const r = await worker.fetch(new Request("https://worker.test/agent/token", {
    method: "POST", headers: { origin: ORIGIN, "x-vibe-token": "vibe_k" },
  }), e);
  return (await r.json()).url;
}

const upgrade = (url) => new Request(url.replace(/^ws/, "http"), {
  headers: { origin: ORIGIN, upgrade: "websocket", "sec-websocket-protocol": "convai" },
});

beforeEach(() => vi.spyOn(console, "log").mockImplementation(() => {}));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("switching a key's engine", () => {
  it("an ElevenLabs ticket issued before the switch to Deepgram no longer opens a call", async () => {
    const e = env({ engine: "elevenlabs", expiresAt: Date.now() + 3600_000 });
    const url = await agentSocketUrl(e);
    e.KEYS.store.set(keyName("vibe_k"), JSON.stringify({ engine: "deepgram", expiresAt: Date.now() + 3600_000 }));

    const { server, fetchSpy } = stubSockets();
    const r = await worker.fetch(upgrade(url), e);

    expect(fetchSpy).not.toHaveBeenCalled();
    // A refused handshake reaches the page as a bare 1006; a 1008 carries the reason.
    expect(r.status).toBe(101);
    expect(server.closed).toEqual({ code: 1008, reason: ENGINE_MISMATCH_REASON });
  });
});

describe("a ticket at the moment it expires", () => {
  const kv = () => {
    const data = new Map();
    return { get: (k) => data.get(k), put: (k, v) => void data.set(k, v) };
  };
  const session = (id) => ({ id, engine: "elevenlabs", startedAt: 0 });

  it("cannot open a second session by arriving at its expiry millisecond", () => {
    const s = kv();
    const E = 1_000_000;
    expect(openVoiceSession(s, { session: session("a"), nonce: "n1", nonceExpires: E }, E - 1).ok).toBe(true);

    expect(openVoiceSession(s, { session: session("b"), nonce: "n1", nonceExpires: E }, E)).toMatchObject({ ok: false });
  });
});

describe("an ElevenLabs call that outlives its key", () => {
  it("is ended a few minutes after the key expires", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const e = env({ engine: "elevenlabs", expiresAt: Date.now() + 2 * 60_000 });
    const url = await agentSocketUrl(e);
    const { server, upstream } = stubSockets();
    expect((await worker.fetch(upgrade(url), e)).status, "the call really opened").toBe(101);

    await vi.advanceTimersByTimeAsync(3 * 60_000);
    e.KEYS.store.delete(keyName("vibe_k")); // KV's TTL fires; the admin can no longer revoke it
    await vi.advanceTimersByTimeAsync(EXPIRED_KEY_GRACE_MS);

    expect(server.closed).toEqual({ code: 1008, reason: KEY_EXPIRED_REASON });
    expect(upstream.closed?.code).toBe(1000);
  });

  it(`is ended at ${MAX_ELEVENLABS_CONVERSATION_MINUTES} minutes even on a key that lives for hours`, async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const e = env({ engine: "elevenlabs", expiresAt: Date.now() + 24 * 3600_000 });
    const url = await agentSocketUrl(e);
    const { server } = stubSockets();
    await worker.fetch(upgrade(url), e);

    await vi.advanceTimersByTimeAsync(MAX_ELEVENLABS_CONVERSATION_MINUTES * 60_000);

    expect(server.closed?.code).toBe(1008);
  });
});
