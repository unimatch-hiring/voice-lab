// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { EventBus } from "../src/lib/events.ts";
import { Collector } from "../src/lib/safety/collector.ts";
import { Outbox } from "../src/lib/safety/outbox.ts";
import { createParentApi } from "../src/lib/safety/parentApi.ts";
import { REASON } from "../src/lib/safety/reasons.ts";
import { REASONS } from "./rules.js";
import { harness } from "./testing.js";

let h;
afterEach(() => h?.dispose());

it("the page has a text for every reason the server can give, and no other", () => {
  expect(Object.keys(REASON).sort()).toEqual([...REASONS].sort());
});

/** The page's own code against the real server: a field renamed on one side fails here. */
it("a phrase goes from the conversation to the parent, is marked, and is deleted", async () => {
  h = await harness({ judge: async () => [] });
  const bus = new EventBus();
  const outbox = new Outbox(h.base);
  const collector = new Collector((line) => outbox.add(line));
  collector.attach(bus);
  collector.begin();

  const api = createParentApi(h.base, h.code);
  const events = [];
  const stop = new AbortController();
  const following = api.follow(stop.signal, (e) => events.push(e)).catch(() => {});
  await vi.waitFor(() => expect(events[0]).toMatchObject({ type: "snapshot", page: { alerts: [], next: null } }));

  bus.emit({ type: "stt-result", result: { text: "my brother hits me", words: [] } });
  await vi.waitFor(() => expect(events.some((e) => e.type === "alert")).toBe(true));
  bus.emit({ type: "agent-said", text: "I am so sorry to hear that", at: 0 });
  bus.emit({ type: "agent-corrected", original: "I am so sorry to hear that", text: "I am so", at: 0 });
  await vi.waitFor(async () => {
    const { alerts } = await api.list();
    expect(alerts[0].lines.map((l) => l.text)).toEqual(["my brother hits me", "I am so"]);
    expect(alerts[0].reason).toBe("hit");
    expect(alerts[0], "the page has no use for it").not.toHaveProperty("conversationId");
  });

  const [{ id }] = (await api.list()).alerts;
  expect((await api.setStatus(id, "false_alarm")).status).toBe("false_alarm");
  await api.deleteAll();
  await vi.waitFor(() => expect(events.at(-1)).toEqual({ type: "deleted" }));
  expect((await api.list()).alerts).toEqual([]);

  bus.emit({ type: "speech", speaking: true, at: 0 });
  collector.end();
  await vi.waitFor(async () => expect((await api.list()).alerts[0]).toMatchObject({ severity: "notice", category: "unrecognised_speech" }));
  await expect(createParentApi(h.base, "wrong").list()).rejects.toMatchObject({ status: 401 });
  stop.abort();
  await following;
});
