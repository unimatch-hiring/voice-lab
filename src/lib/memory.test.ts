import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  changePriority,
  createMemory,
  listFacts,
  parseUpdate,
  pickForPrompt,
  removeFact,
  withMemory,
  type KnownFact,
} from "./memory";

beforeEach(() => {
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const url = "https://memory.test";
const factsUrl = "https://memory.test/children/mia%20rose/facts";

function memory(fetchImpl: typeof fetch, reply = '{"add": [], "remove": []}') {
  const chat = vi.fn().mockResolvedValue(reply);
  return {
    chat,
    memory: createMemory({ url, childId: "mia rose", transport: { chat }, fetchImpl }),
  };
}

const turns = [
  { source: "ai" as const, text: "Hi! What's your name?" },
  { source: "user" as const, text: "I'm Mia and I have a cat called Biscuit" },
];

const known: KnownFact[] = [
  { id: 3, text: "Is seven years old", priority: 1, core: true },
  { id: 8, text: "Has a dog named Rex", priority: 1, core: false },
];

const calls = (fetchImpl: ReturnType<typeof vi.fn>, method: string) =>
  fetchImpl.mock.calls.filter(([, init]) => init?.method === method);

test("the prompt is untouched when nothing is remembered", () => {
  expect(withMemory("You are a helper.", [])).toBe("You are a helper.");
});

test("remembered facts are added after the prompt", () => {
  const out = withMemory("You are a helper.", ["Is called Mia", "Has a cat named Biscuit"]);

  expect(out.startsWith("You are a helper.")).toBe(true);
  expect(out).toContain("Is called Mia");
  expect(out).toContain("Has a cat named Biscuit");
});

test("the agent is told to agree when the child asks it to forget", () => {
  // Otherwise it tends to say it cannot forget, while the removal happens after the chat.
  expect(withMemory("You are a helper.", ["Is called Mia"])).toMatch(/asks you to forget/);
});

test("loads the child's facts from the server, with the ids a removal needs", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(
    Response.json([
      { id: 1, text: "Is called Mia", priority: 4, core: true, createdAt: "2026-01-01T00:00:00Z" },
      { id: 2, text: "Likes owls", priority: "high" },
      { id: "x", text: "no usable id" },
    ]),
  );

  expect(await memory(fetchImpl).memory.load()).toEqual([
    { id: 1, text: "Is called Mia", priority: 4, core: true },
    { id: 2, text: "Likes owls", priority: 1, core: false },
  ]);
  expect(String(fetchImpl.mock.calls[0][0])).toBe(factsUrl);
});

test("a server error loads nothing", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(new Response("boom", { status: 500 }));
  expect(await memory(fetchImpl).memory.load()).toEqual([]);
});

test("an unreachable server loads nothing", async () => {
  const fetchImpl = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
  expect(await memory(fetchImpl).memory.load()).toEqual([]);
});

test("a server that does not answer in time loads nothing, so the conversation still starts", async () => {
  vi.useFakeTimers();
  // Like the real fetch: never settles on its own, rejects when aborted.
  const fetchImpl = vi.fn(
    (_url: unknown, init?: RequestInit) =>
      new Promise<Response>((_, reject) =>
        init?.signal?.addEventListener("abort", () => reject(new DOMException("", "AbortError"))),
      ),
  ) as unknown as typeof fetch;

  const loaded = memory(fetchImpl).memory.load();
  await vi.advanceTimersByTimeAsync(1500);

  expect(await loaded).toEqual([]);
});

test("new facts the model finds are saved for this child", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(Response.json([], { status: 201 }));
  const { memory: m, chat } = memory(
    fetchImpl,
    '```json\n{"add": [{"text": "Is called Mia", "core": true}, "Has a cat named Biscuit"], "remove": []}\n```',
  );

  await m.remember(turns, known);

  const prompt = JSON.stringify(chat.mock.calls[0][0]);
  expect(prompt, "the model sees what the child said").toContain("cat called Biscuit");
  expect(prompt, "and what is already known, so it can skip it").toContain("Is seven years old");

  const [post] = calls(fetchImpl, "POST");
  expect(String(post[0])).toBe(factsUrl);
  expect(JSON.parse(post[1].body), "the name is marked core so it is always in the prompt").toEqual({
    facts: [
      { text: "Is called Mia", core: true },
      { text: "Has a cat named Biscuit", core: false },
    ],
  });
  expect(calls(fetchImpl, "DELETE")).toEqual([]);
  expect(calls(fetchImpl, "PATCH")).toEqual([]);
});

test("facts the child asked to forget are removed from this child's memory", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
  const { memory: m, chat } = memory(fetchImpl, '{"add": [], "remove": [8]}');

  await m.remember([{ source: "user", text: "Forget about my dog" }], known);

  const [, userMessage] = chat.mock.calls[0][0];
  expect(userMessage.content, "the model can only name a fact by an id it was shown").toContain(
    '"id":8',
  );
  expect(calls(fetchImpl, "DELETE").map(([u]) => String(u))).toEqual([`${factsUrl}/8`]);
  expect(calls(fetchImpl, "POST"), "nothing new to save").toEqual([]);
});

test("forgetting everything removes every known fact", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
  await memory(fetchImpl, '{"add": [], "remove": [3, 8]}').memory.remember(
    [{ source: "user", text: "Forget everything about me" }],
    known,
  );

  expect(calls(fetchImpl, "DELETE").map(([u]) => String(u))).toEqual([
    `${factsUrl}/3`,
    `${factsUrl}/8`,
  ]);
});

test("a removal naming a fact the model was not shown is ignored", async () => {
  // Ids are per server, not per child; an invented one could belong to nobody or be reused later.
  expect(parseUpdate('{"remove": [8, 99]}', known).remove).toEqual([8]);
});

test("one conversation can both add and forget", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
  await memory(fetchImpl, '{"add": ["Has a hamster"], "remove": [8]}').memory.remember(
    [{ source: "user", text: "Forget my dog. I have a hamster now" }],
    known,
  );

  expect(calls(fetchImpl, "DELETE")).toHaveLength(1);
  expect(JSON.parse(calls(fetchImpl, "POST")[0][1].body)).toEqual({
    facts: [{ text: "Has a hamster", core: false }],
  });
});

test("facts are asked for in the child's language, not translated", async () => {
  // A child speaking Russian should not have their facts shown to the parent in English.
  const { memory: m, chat } = memory(vi.fn());
  await m.remember(turns, []);

  const prompt = JSON.stringify(chat.mock.calls[0][0]);
  expect(prompt).toContain("in the language the child spoke");
  expect(prompt).not.toMatch(/in English/i);
});

test.each([
  ["prose", "Mia likes cats."],
  ["a bare list", '["Likes cats"]'],
  ["non-string facts", '{"add": ["Likes cats", 3], "remove": []}'],
  ["non-integer ids", '{"add": ["Likes cats"], "remove": ["8"]}'],
  ["non-integer mentions", '{"add": ["Likes cats"], "remove": [], "mentioned": ["8"]}'],
  ["a fact with a non-boolean core", '{"add": [{"text": "Likes cats", "core": "yes"}]}'],
  ["nothing to change", '{"add": [], "remove": []}'],
])("a reply that is %s changes nothing", async (_, reply) => {
  // A malformed reply must never delete a fact, so it is not partly trusted either.
  const fetchImpl = vi.fn();
  await memory(fetchImpl, reply).memory.remember(turns, known);
  expect(fetchImpl).not.toHaveBeenCalled();
});

test("a failing model or server is swallowed", async () => {
  const chat = vi.fn().mockRejectedValue(new Error("402"));
  const m = createMemory({ url, childId: "mia", transport: { chat }, fetchImpl: vi.fn() });
  await expect(m.remember(turns, [])).resolves.toBeUndefined();

  const down = memory(
    vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    '{"add": ["Likes cats"], "remove": [8]}',
  );
  await expect(down.memory.remember(turns, known)).resolves.toBeUndefined();
});

test("only as many facts as the server takes in one batch are sent, so the batch is not refused", () => {
  const many = Array.from({ length: 60 }, (_, i) => `Fact ${i}`);
  expect(parseUpdate(JSON.stringify({ add: many }), []).add).toHaveLength(50);
  expect(parseUpdate(JSON.stringify({ add: ["x".repeat(301), "Likes cats"] }), []).add).toEqual([
    { text: "Likes cats", core: false },
  ]);
});

test("the parent page's removal goes to that child's fact, and a refusal is an error", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
  await removeFact(url, "mia rose", 7, fetchImpl);
  expect(fetchImpl).toHaveBeenCalledWith(`${factsUrl}/7`, { method: "DELETE" });

  fetchImpl.mockResolvedValue(new Response("{}", { status: 404 }));
  await expect(removeFact(url, "mia rose", 7, fetchImpl)).rejects.toThrow(/404/);
  await expect(listFacts(url, "mia rose", fetchImpl)).rejects.toThrow(/404/);
});

const fact = (id: number, priority: number, core = false): KnownFact => ({
  id,
  text: `Fact ${id}`,
  priority,
  core,
});

test("the prompt gets name and age, then the ten highest-priority facts, newest first between equals", () => {
  const facts = [
    fact(1, 1, true),
    ...Array.from({ length: 12 }, (_, i) => fact(i + 2, 1)),
    fact(20, 5),
    fact(21, -3, true),
  ];

  const picked = pickForPrompt(facts).map((f) => f.id);

  expect(picked.slice(0, 2), "core facts whatever their priority").toEqual([1, 21]);
  expect(picked.slice(2), "the top ten others").toEqual([20, 13, 12, 11, 10, 9, 8, 7, 6, 5]);
});

test("facts the child talked about again go up by one, once per conversation", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(Response.json({}));
  await memory(fetchImpl, '{"add": [], "remove": [], "mentioned": [8, 8]}').memory.remember(
    [{ source: "user", text: "Rex chased a cat today, and Rex barked" }],
    known,
  );

  const patches = calls(fetchImpl, "PATCH");
  expect(patches.map(([u]) => String(u))).toEqual([`${factsUrl}/8`]);
  expect(JSON.parse(patches[0][1].body)).toEqual({ delta: 1 });
});

test("a mention of a fact not shown, or of one being removed, raises nothing", () => {
  expect(parseUpdate('{"remove": [8], "mentioned": [3, 8, 99]}', known).mentioned).toEqual([3]);
});

test("the extractor is told to mark only name and age as core", async () => {
  const { memory: m, chat } = memory(vi.fn());
  await m.remember(turns, known);
  const [system, user] = chat.mock.calls[0][0];

  expect(system.content).toMatch(/Mark only these two\s+"core": true/);
  // Seen live: "David likes doing different things" was marked core instead of the name.
  expect(system.content).toMatch(/merely mentions the name.*is not core/s);
  expect(user.content, "the model sees ids and text only").toContain('{"id":3,"text":"Is seven years old"}');
});

test("the parent page moves a fact up or down, and a refusal is an error", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(Response.json({ id: 7, text: "x", priority: 0 }));
  expect((await changePriority(url, "mia rose", 7, -1, fetchImpl)).priority).toBe(0);
  expect(fetchImpl.mock.calls[0][0]).toBe(`${factsUrl}/7`);
  expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toEqual({ delta: -1 });

  fetchImpl.mockResolvedValue(new Response("{}", { status: 404 }));
  await expect(changePriority(url, "mia rose", 7, 1, fetchImpl)).rejects.toThrow(/404/);
});

// Nothing reaches the screen after a session ends; without these a lost save leaves no trace.
test("a refused save and a failed extraction are reported in the console", async () => {
  const refused = vi.fn().mockResolvedValue(new Response("{}", { status: 400 }));
  await memory(refused, '{"add": ["Likes cats"]}').memory.remember(turns, []);
  expect(console.warn).toHaveBeenCalledWith("[memory] server refused", 400, expect.anything());

  const chat = vi.fn().mockRejectedValue(new Error("401"));
  await createMemory({ url, childId: "mia", transport: { chat }, fetchImpl: vi.fn() }).remember(turns, []);
  expect(console.warn).toHaveBeenLastCalledWith(
    "[memory] nothing saved from this conversation:",
    expect.any(Error),
  );
});

test("the extractor's reply is logged with what was made of it", async () => {
  await memory(vi.fn().mockResolvedValue(new Response(null, { status: 201 })), "Mia likes cats.").memory.remember(turns, []);
  expect(console.info).toHaveBeenCalledWith("[memory] extractor replied", "Mia likes cats.", "→", {
    add: [],
    remove: [],
    mentioned: [],
  });
});
