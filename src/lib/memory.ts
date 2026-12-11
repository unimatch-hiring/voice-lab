import type { LlmMessage, Transport } from "./transport";

/** One line of the conversation, as the agent session saw it. */
export interface Turn {
  source: "user" | "ai";
  text: string;
}

/** A saved fact; the id is what a removal or a mention names. */
export interface KnownFact {
  id: number;
  text: string;
  /** Higher goes into the prompt first; the parent and the child's mentions move it. */
  priority: number;
  /** The child's name or age: always in the prompt. */
  core: boolean;
}

/** What the agent knows about the child between sessions. Never throws. */
export interface Memory {
  /** The facts saved so far, or none if the server is slow or unreachable. */
  load(): Promise<KnownFact[]>;
  /**
   * Saves new facts from a finished conversation, forgets those the child asked to, and
   * raises the priority of those the child talked about.
   */
  remember(turns: Turn[], known: KnownFact[]): Promise<void>;
}

export interface MemoryOptions {
  /** Base URL of the memory server (server/), without a trailing slash. */
  url: string;
  childId: string;
  transport: Pick<Transport, "chat">;
  fetchImpl?: typeof fetch;
  /** The conversation waits for this before starting, so it is kept short. */
  timeoutMs?: number;
}

export const MEMORY_MODEL = "openai/gpt-4o-mini";

/** How many facts besides name and age go into the agent's prompt. */
export const PROMPT_FACTS = 10;

const byPriority = (a: KnownFact, b: KnownFact) => b.priority - a.priority || b.id - a.id;

/**
 * The facts the agent gets: every core one, then the `limit` highest-priority others,
 * the newest first between equals.
 */
export function pickForPrompt<F extends KnownFact>(facts: F[], limit = PROMPT_FACTS): F[] {
  const sorted = [...facts].sort(byPriority);
  return [...sorted.filter((f) => f.core), ...sorted.filter((f) => !f.core).slice(0, limit)];
}

/** The persona prompt with the remembered facts appended; unchanged when there are none. */
export function withMemory(prompt: string, facts: string[]): string {
  if (facts.length === 0) return prompt;
  return `${prompt}

What you remember about this child from earlier conversations. Use it naturally when it
fits; do not recite it. If the child asks what you remember, you may tell them. If the child
asks you to forget something, just agree and stop mentioning it:
${facts.map((f) => `- ${f}`).join("\n")}`;
}

const EXTRACT_PROMPT = `You keep the long-term memory of a voice assistant that talks with a child.
Read the conversation and decide what to add to that memory and what to remove from it.

Add: facts about the child worth remembering next time: name, age, family, pets, friends,
likes and dislikes, hobbies, plans, worries.
- Only facts the child said or clearly confirmed; nothing about the assistant.
- Only facts that are NEW: skip anything already in the known facts, even reworded.
- Skip anything the child asked to forget in this conversation.
- Each fact is one short third-person sentence, e.g. "Has a dog named Rex".
- Write each fact in the language the child spoke, never translated.
- The child's name (or what they like to be called) and their age are each their own fact,
  saying nothing else, e.g. "Is called Mia", "Is seven years old". Mark only these two
  "core": true; a fact that merely mentions the name, like "Mia likes football", is not core.
  When adding a new name or age, also remove the known fact it replaces.

Remove: known facts the child asked to forget, e.g. "forget that", "don't remember my...".
- Match what the child meant, not the exact words: "forget about my dog" removes the facts
  about the dog.
- "Forget everything" removes every known fact.
- If it is unclear which fact the child meant, remove nothing.
- Name them by the ids of the known facts.

Mentioned: known facts the child talked about in this conversation, e.g. the child talks
about their dog again. Only what the child said counts, not what the assistant brought up.
Name them by their ids; leave out facts you remove.

Reply with JSON and nothing else:
{"add": [{"text": "...", "core": false}], "remove": [1, 2], "mentioned": [3]}.
Nothing to change: {"add": [], "remove": [], "mentioned": []}.`;

export interface NewFact {
  text: string;
  core: boolean;
}

export interface MemoryUpdate {
  add: NewFact[];
  remove: number[];
  mentioned: number[];
}

const NOTHING: MemoryUpdate = { add: [], remove: [], mentioned: [] };

/** A bare string is accepted as a fact that is not core. */
function toNewFact(f: unknown): NewFact | null {
  if (typeof f === "string") return { text: f, core: false };
  if (!f || typeof f !== "object") return null;
  const { text, core = false } = f as { text?: unknown; core?: unknown };
  return typeof text === "string" && typeof core === "boolean" ? { text, core } : null;
}

const isIdList = (ids: unknown): ids is number[] =>
  Array.isArray(ids) && ids.every((id) => Number.isInteger(id));

/**
 * Anything other than the expected object is treated as "change nothing": a malformed
 * reply must never delete a fact. Removals are limited to the facts the model was shown.
 */
export function parseUpdate(reply: string, known: KnownFact[]): MemoryUpdate {
  const body = reply
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return NOTHING;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return NOTHING;
  const {
    add = [],
    remove = [],
    mentioned = [],
  } = parsed as { add?: unknown; remove?: unknown; mentioned?: unknown };
  if (!Array.isArray(add)) return NOTHING;
  const facts = add.map(toNewFact);
  if (facts.some((f) => f === null)) return NOTHING;
  if (!isIdList(remove) || !isIdList(mentioned)) return NOTHING;

  const knownIds = new Set(known.map((f) => f.id));
  const removed = new Set(remove.filter((id) => knownIds.has(id)));
  return {
    // The server refuses the whole batch past these limits (server/src/app.ts).
    add: (facts as NewFact[])
      .map((f) => ({ ...f, text: f.text.trim() }))
      .filter((f) => f.text && f.text.length <= 300)
      .slice(0, 50),
    remove: [...removed],
    mentioned: [...new Set(mentioned)].filter((id) => knownIds.has(id) && !removed.has(id)),
  };
}

const factsUrlFor = (url: string, childId: string) =>
  `${url}/children/${encodeURIComponent(childId)}/facts`;

export function createMemory({
  url,
  childId,
  transport,
  fetchImpl = fetch,
  timeoutMs = 1500,
}: MemoryOptions): Memory {
  const factsUrl = factsUrlFor(url, childId);

  return {
    async load() {
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), timeoutMs);
      try {
        const r = await fetchImpl(factsUrl, { signal: abort.signal });
        const body: unknown = await r.json();
        if (!Array.isArray(body)) return [];
        return body
          .map((f) => f as Partial<KnownFact> | null)
          .filter(
            (f): f is KnownFact =>
              Number.isInteger(f?.id) && typeof f?.text === "string" && f.text.trim() !== "",
          )
          .map(({ id, text, priority, core }) => ({
            id,
            text,
            priority: Number.isInteger(priority) ? priority : 1,
            core: core === true,
          }));
      } catch {
        return [];
      } finally {
        clearTimeout(timer);
      }
    },

    async remember(turns, known) {
      if (!turns.some((t) => t.source === "user" && t.text.trim())) return;
      try {
        const transcript = turns
          .map((t) => `${t.source === "user" ? "Child" : "Assistant"}: ${t.text}`)
          .join("\n");
        const messages: LlmMessage[] = [
          { role: "system", content: EXTRACT_PROMPT },
          {
            role: "user",
            content: `Known facts:\n${JSON.stringify(known.map(({ id, text }) => ({ id, text })))}\n\nConversation:\n${transcript}`,
          },
        ];
        const reply = await transport.chat(messages, MEMORY_MODEL);
        const update = parseUpdate(reply, known);
        // Nothing reaches the screen after a session ends, so the console is the only trace.
        console.info("[memory] extractor replied", reply, "→", update);
        const { add, remove, mentioned } = update;

        const responses = await Promise.all([
          ...remove.map((id) => fetchImpl(`${factsUrl}/${id}`, { method: "DELETE" })),
          // +1 per conversation, however often the child brought it up in it.
          ...mentioned.map((id) => patchPriority(factsUrl, id, 1, fetchImpl)),
          ...(add.length > 0
            ? [
                fetchImpl(factsUrl, {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ facts: add }),
                }),
              ]
            : []),
        ]);
        for (const r of responses) {
          // A 404 on a removal means the parent already removed it, which is the same outcome.
          if (!r.ok && r.status !== 404) console.warn("[memory] server refused", r.status, r.url);
        }
      } catch (err) {
        // Losing one session's changes is better than surfacing an error after it ended.
        console.warn("[memory] nothing saved from this conversation:", err);
      }
    },
  };
}

/** A saved fact as the memory server returns it. */
export interface SavedFact extends KnownFact {
  createdAt: string;
}

/** For the parent page: unlike `Memory`, these throw, because a parent has to see failures. */
export async function listFacts(
  url: string,
  childId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SavedFact[]> {
  const r = await fetchImpl(factsUrlFor(url, childId));
  if (!r.ok) throw new Error(`memory server answered ${r.status}`);
  const body: unknown = await r.json();
  if (!Array.isArray(body)) throw new Error("memory server sent something other than a list");
  return body as SavedFact[];
}

const patchPriority = (factsUrl: string, id: number, delta: number, fetchImpl: typeof fetch) =>
  fetchImpl(`${factsUrl}/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ delta }),
  });

/** For the parent page: moves a fact up or down; returns it as saved. */
export async function changePriority(
  url: string,
  childId: string,
  id: number,
  delta: number,
  fetchImpl: typeof fetch = fetch,
): Promise<SavedFact> {
  const r = await patchPriority(factsUrlFor(url, childId), id, delta, fetchImpl);
  if (!r.ok) throw new Error(`memory server answered ${r.status}`);
  return (await r.json()) as SavedFact;
}

export async function removeFact(
  url: string,
  childId: string,
  id: number,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const r = await fetchImpl(`${factsUrlFor(url, childId)}/${id}`, { method: "DELETE" });
  if (!r.ok) throw new Error(`memory server answered ${r.status}`);
}
