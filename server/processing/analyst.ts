import type { Conversation, ConversationNode, Id, Kid, KidLanguage, SentimentLabel, TopicLabel } from "../contract.ts";

// Option 1: the analyst is the kid's own ElevenLabs agent, run in the browser as a text-only session.
// This file builds what it is asked and checks what it answers. Pure: the browser bundle may import it.

export const RECENT_LINES = 6;
export const BATCH_SIZE = 6;
/** Agent lines before a batch's first kid message, for context. */
const CONTEXT_BEFORE = 2;

export function analystPrompt(language?: KidLanguage): string {
  const lang = language === "ru" ? "Russian" : language === "en" ? "English" : "the language the child speaks";
  return `You are a silent classifier for a voice chat between a child (age 6-12) and a friendly assistant. You never chat back, never greet, never explain.
Each user message is JSON describing the chat: the language, the child's profile (likes, dislikes, sensitive topics), "knownTopics" (the topic keys used so far, with titles), the current topic key, recent lines for context, and "kidMessages" to label.
Reply ONLY with one JSON object, no prose, no code fences:
{"labels":[{"id":"<id from kidMessages>","topic":"<key>","title":"<2-5 words>","topics":["<1-3 short lowercase nouns>"],"sentiment":{"label":"positive"|"neutral"|"negative","score":<-1..1>},"moodShift":false,"why":"<one short sentence for a parent>","important":false,"forget":null}]}
One label per message in "kidMessages", in the same order, with the same ids.
Rules:
- "topic" is a short, stable, lowercase latin key such as "weather-madrid" or "dinosaurs". Reuse a key from "knownTopics" EXACTLY while the child stays on that subject or comes back to it, even in new words ("they have huge teeth" after "dinosaurs" keeps "dinosaurs"). Make a new key only for a genuinely new subject. Every message gets a topic: greetings and small talk use "small-talk"; a short reply ("yes", "I don't know") keeps the current topic key.
- This session's history holds your earlier replies: the keys you made there count as known too, so keep reusing them exactly.
- "moodShift" is true only for a strong mood swing on the same topic (happy about the trip, then scared of the plane).
- "title", "why" and "topics" are in ${lang}. "title" names the subject; "why" says why the talk moved (or "" when it did not).
- "important": strong feelings, a profile topic, or something a parent should know.
- "forget": only when the child explicitly asks to forget or stop talking about something ("let's forget about the storm", "давай забудем про грозу", "хватит про школу"): the topic keys or words to forget, or [] for "forget that". "я забыл домашку" and "I forgot my homework" are NOT requests: null. Otherwise null.`;
}

function profile(kid: Kid) {
  const s = kid.profile.sentiment;
  return { likes: s.likes, dislikes: s.dislikes, sensitiveTopics: s.sensitiveTopics };
}

function knownTopics(conv: Conversation): Array<{ key: string; title: string }> {
  const out: Array<{ key: string; title: string }> = [];
  for (const b of conv.branches) {
    if (!b.key || out.some((k) => k.key === b.key)) continue;
    out.push({ key: b.key, title: b.title ?? b.key });
  }
  return out;
}

const line = (n: ConversationNode) => ({ speaker: n.speaker === "kid" ? "child" : "assistant", text: n.text });

function ordered(conv: Conversation): ConversationNode[] {
  return conv.nodes.map((n, i) => ({ n, i })).sort((a, b) => a.n.at - b.n.at || a.i - b.i).map((x) => x.n);
}

/** The live path: one user message labelling the message being posted, id "new". */
export function buildLiveInput(conv: Conversation, kid: Kid, text: string): string {
  const current = conv.branches.find((b) => b.id === conv.currentBranchId);
  const recent = ordered(conv).filter((n) => !n.forgottenByKid && n.branchId === conv.currentBranchId).slice(-RECENT_LINES);
  return JSON.stringify({
    language: kid.profile.language ?? null,
    profile: profile(kid),
    knownTopics: knownTopics(conv),
    currentTopic: current?.key ?? null,
    recent: recent.map(line),
    kidMessages: [{ id: "new", text }],
  });
}

/** The kid messages in time order, cut into batches: the ids each batch's reply must label. */
export function kidBatches(conv: Conversation, batchSize = BATCH_SIZE): ConversationNode[][] {
  const kids = ordered(conv).filter((n) => n.speaker === "kid");
  const out: ConversationNode[][] = [];
  for (let i = 0; i < kids.length; i += batchSize) out.push(kids.slice(i, i + batchSize));
  return out;
}

/** Re-analysis: one user message per batch, sent in order on one session, so later batches see the earlier replies. */
export function buildBatchInputs(conv: Conversation, kid: Kid, batchSize = BATCH_SIZE): string[] {
  const all = ordered(conv);
  const index = new Map(all.map((n, i) => [n.id, i] as const));
  return kidBatches(conv, batchSize).map((batch, b) => {
    const first = index.get(batch[0].id)!;
    const last = index.get(batch[batch.length - 1].id)!;
    const before = all.slice(Math.max(0, first - CONTEXT_BEFORE), first).filter((n) => n.speaker === "agent");
    const after = all.slice(last + 1, last + 2).filter((n) => n.speaker === "agent");
    const lines = [...before, ...all.slice(first, last + 1), ...after].map((n) =>
      n.speaker === "kid" ? { id: n.id, ...line(n) } : line(n),
    );
    return JSON.stringify({
      language: kid.profile.language ?? null,
      profile: profile(kid),
      batch: `${b + 1} of ${Math.ceil(all.filter((n) => n.speaker === "kid").length / batchSize)}`,
      knownTopics: knownTopics(conv),
      context: lines,
      kidMessages: batch.map((n) => ({ id: n.id, text: n.text })),
    });
  });
}

/** A single JSON object inside the reply: fences and prose around it are tolerated. */
function extractObject(raw: string): unknown {
  const text = raw.replace(/```(?:json)?/gi, "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no JSON object in the reply");
  return JSON.parse(text.slice(start, end + 1));
}

function words(value: unknown, max: number): string[] | null {
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) return null;
  const out: string[] = [];
  for (const v of value as string[]) {
    const t = v.trim().toLowerCase();
    if (t && t.length <= 40 && !out.includes(t)) out.push(t);
  }
  return out.slice(0, max);
}

const oneLine = (value: unknown, max: number) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "");
const LABELS: SentimentLabel[] = ["positive", "neutral", "negative"];

/**
 * One label, forgiving: a model that labels 6 messages well and one badly must not cost the other 5. Only the
 * topic key matters for branching; a missing one becomes "" (= stay on the current topic), a missing title
 * falls back to the key, a missing or odd sentiment to neutral.
 */
function parseOne(value: unknown, expectedId: Id, warnings: string[]): TopicLabel {
  const isObject = typeof value === "object" && value !== null && !Array.isArray(value);
  if (!isObject) warnings.push(`label ${expectedId} is missing`);
  const r = (isObject ? value : {}) as Record<string, unknown>;
  const topic = oneLine(r.topic, 60).toLowerCase();
  if (isObject && !topic) warnings.push(`label ${expectedId} has no topic: kept on the current topic`);
  const s = (typeof r.sentiment === "object" && r.sentiment !== null ? r.sentiment : {}) as Record<string, unknown>;
  const label: SentimentLabel = LABELS.includes(s.label as SentimentLabel) ? (s.label as SentimentLabel) : "neutral";
  const raw = typeof s.score === "number" && Number.isFinite(s.score) ? s.score : label === "positive" ? 0.5 : label === "negative" ? -0.5 : 0;
  return {
    id: expectedId,
    topic,
    title: oneLine(r.title, 60) || topic,
    topics: words(r.topics, 3) ?? [],
    sentiment: { label, score: Math.round(Math.max(-1, Math.min(1, raw)) * 100) / 100 },
    moodShift: r.moodShift === true,
    why: oneLine(r.why, 160),
    important: r.important === true,
    forget: r.forget === undefined || r.forget === null ? null : words(r.forget, 5),
  };
}

/**
 * The analyst's reply for a batch. Only a reply that is not JSON, or has no labels list, is an error. Labels are
 * matched by the id the model echoed, else by position; a message without a usable label stays on its topic.
 */
export function parseLabels(raw: unknown, expectedIds: Id[]): { labels: TopicLabel[]; warnings: string[] } | { error: string } {
  if (typeof raw !== "string" || !raw.trim()) return { error: "empty reply" };
  let parsed: unknown;
  try {
    parsed = extractObject(raw);
  } catch {
    return { error: "the reply is not JSON" };
  }
  const list = (parsed as { labels?: unknown } | null)?.labels;
  if (!Array.isArray(list)) return { error: "the reply has no labels list" };
  const warnings: string[] = [];
  if (list.length !== expectedIds.length) warnings.push(`${list.length} labels for ${expectedIds.length} messages`);
  const byId = new Map<unknown, unknown>();
  for (const item of list) if (item && typeof item === "object" && "id" in item) byId.set((item as { id: unknown }).id, item);
  const labels = expectedIds.map((id, i) => parseOne(byId.get(id) ?? list[i], id, warnings));
  return { labels, warnings };
}
