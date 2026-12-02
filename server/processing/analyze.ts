import type {
  Analysis,
  AnalysisContext,
  BranchDecision,
  Conversation,
  ConversationNode,
  Id,
  Kid,
  Sentiment,
} from "../contract.ts";

/** |score| at or above this is strong sentiment: important, pinned, and a possible branch swing. */
export const STRONG = 0.6;
/** Share of the utterance's topics found in another branch needed to return to it. */
export const RETURN_OVERLAP = 0.5;
export const MAX_TOPICS = 5;
/** A topic carried by this many live nodes counts as repeated. */
export const REPEATED = 3;

const LEXICON: Record<string, number> = {
  love: 0.8, loved: 0.8, amazing: 0.8, awesome: 0.8, best: 0.7, excited: 0.7, wonderful: 0.7,
  happy: 0.6, great: 0.6, yay: 0.6, favorite: 0.5, favourite: 0.5, fun: 0.5, glad: 0.5,
  enjoy: 0.5, laugh: 0.4, funny: 0.4, like: 0.4, liked: 0.4, good: 0.4, cool: 0.4, nice: 0.4,
  proud: 0.5, brave: 0.4, beautiful: 0.5,
  hate: -0.8, hated: -0.8, terrible: -0.8, awful: -0.8, worst: -0.7, scared: -0.7,
  afraid: -0.7, scary: -0.6, sad: -0.6, angry: -0.6, upset: -0.6, cry: -0.6, crying: -0.6,
  cried: -0.6, lonely: -0.6, hurt: -0.6, mad: -0.5, worried: -0.5, mean: -0.4, bad: -0.4,
  boring: -0.4, bored: -0.4, sick: -0.4, nightmare: -0.6, stupid: -0.5,
  // Russian, the forms a child says most.
  люблю: 0.8, обожаю: 0.8, нравится: 0.5, нравятся: 0.5, классно: 0.6, круто: 0.6, здорово: 0.6,
  весело: 0.5, интересно: 0.4, рад: 0.5, рада: 0.5, ура: 0.6, хорошо: 0.4, отлично: 0.6, смешно: 0.4,
  красиво: 0.5, любимый: 0.5, любимая: 0.5,
  ненавижу: -0.8, боюсь: -0.7, страшно: -0.7, страшный: -0.6, страшная: -0.6, испугался: -0.7,
  испугалась: -0.7, грустно: -0.6, плохо: -0.5, скучно: -0.4, злюсь: -0.6, обидно: -0.6, плачу: -0.6,
  плакал: -0.6, плакала: -0.6, больно: -0.6, одиноко: -0.6, ужасно: -0.8, кошмар: -0.6,
};

const NEGATIONS = new Set([
  "not", "no", "never", "don't", "dont", "didn't", "didnt", "doesn't", "doesnt", "isn't",
  "isnt", "wasn't", "wasnt", "aren't", "arent", "can't", "cant", "won't", "wont",
  "не", "нет", "ни", "никогда",
]);

const INTENSIFIERS = new Set(["very", "really", "so", "super", "too", "extremely", "totally", "очень", "так", "сильно", "супер", "совсем"]);
const INTENSITY = 1.5;

const STOP = new Set([
  "about", "after", "again", "also", "always", "because", "been", "before", "being", "both",
  "came", "come", "could", "does", "doing", "done", "down", "each", "even", "every", "from",
  "gave", "give", "goes", "going", "gonna", "have", "having", "here", "into", "just", "kind",
  "know", "lets", "little", "look", "lots", "make", "many", "maybe", "more", "most", "much",
  "must", "only", "other", "over", "play", "said", "same", "says", "should", "some",
  "something", "sometimes", "still", "such", "sure", "take", "talk", "talking", "tell", "than",
  "that", "their", "them", "then", "there", "these", "they", "thing", "things", "think", "this",
  "those", "today", "tomorrow", "very", "want", "wanna", "well", "went", "were", "what", "when",
  "where", "which", "while", "will", "with", "would", "yeah", "yesterday", "okay", "your",
  "yours", "feel", "felt", "getting", "really", "please", "thanks", "thank", "hello", "sound",
  "seem",
  // Russian: pronouns, linking words and the verbs of talking, so they never become topics.
  "это", "этот", "эта", "эти", "этого", "этом", "того", "тоже", "также", "просто", "когда", "потому", "почему",
  "какой", "какая", "какие", "какое", "который", "которая", "которые", "сегодня", "вчера", "завтра", "сейчас",
  "потом", "тогда", "здесь", "только", "всегда", "может", "можно", "нужно", "надо", "хочу", "хочешь",
  "хотел", "хотела", "будет", "было", "была", "были", "быть", "есть", "меня", "мной", "твой", "твоя",
  "тебя", "тебе", "тобой", "него", "нему", "неё", "нее", "ними", "наш", "наша", "наши", "ваш", "ваша",
  "себя", "свой", "своя", "свои", "чтобы", "если", "давай", "давайте", "говорить", "говорили", "говорим",
  "поговорить", "поговорим", "рассказать", "расскажи", "знаю", "знаешь", "думаю", "думаешь", "кажется",
  "всё", "все", "весь", "вся", "всех", "много", "немного", "мало", "привет", "пока", "спасибо", "пожалуйста",
  "ладно", "здравствуйте", "здравствуй", "вообще", "вот", "ещё", "еще", "уже", "очень", "тоже", "даже", "куда", "откуда", "где", "там",
  "тут", "сказал", "сказала", "сказать", "скажи", "знать", "делать", "делал", "делала", "сделал",
  "сделала", "давно", "правда", "конечно", "просто", "потомучто", "тебе", "мамой", "папой",
  // Fillers and interjections (words of 3 letters or fewer are dropped by length anyway).
  "могу", "можешь", "могут", "можем", "хорошо", "ага", "угу", "эээ", "ммм", "нууу", "ладно", "окей", "понятно",
  "hmm", "hmmm", "okay", "yeah", "yeah", "uhh", "umm", "hey", "hello", "hi", "tell", "talk",
]);

/** Unicode letters, so Russian (and any other script) tokenizes too; ё folds into е. */
export function tokenize(text: string): string[] {
  return (text.toLowerCase().replace(/[‘’]/g, "'").replace(/ё/g, "е").match(/\p{L}+(?:'\p{L}+)?/gu) ?? [])
    .map((t) => (t.endsWith("'s") ? t.slice(0, -2) : t));
}

const RU_ENDING = /(?:ой|ей|ом|ам|ям|ах|ях|ов|ев|а|я|ы|и|у|ю|е|о)$/;

function singular(word: string): string {
  // Crude, on purpose: "грозу", "грозы" and "гроза" all meet at "гроз".
  if (/[а-я]/.test(word)) return word.length > 4 ? word.replace(RU_ENDING, "") : word;
  if (word.endsWith("ies") && word.length > 4) return word.slice(0, -3) + "y";
  if (word.endsWith("s") && !/(ss|us|is)$/.test(word) && word.length > 3) return word.slice(0, -1);
  return word;
}

function isContent(token: string): boolean {
  return !token.includes("'") && !STOP.has(token) && !NEGATIONS.has(token)
    && !INTENSIFIERS.has(token) && !(token in LEXICON);
}

// The stem is only for matching; titles show the most frequent whole word seen for it.
const FORMS = new Map<string, Map<string, number>>();

function noteForm(stem: string, word: string): void {
  let forms = FORMS.get(stem);
  if (!forms) FORMS.set(stem, (forms = new Map()));
  forms.set(word, (forms.get(word) ?? 0) + 1);
}

/** "погод" -> "погода": the most frequent original form seen for a stem (ties: first seen). */
export function displayTopic(stem: string): string {
  const forms = FORMS.get(stem);
  if (!forms) return stem;
  let best = stem;
  let n = 0;
  for (const [w, c] of forms) if (c > n) { best = w; n = c; }
  return best;
}

const CYRILLIC = /[Ѐ-ӿ]/;

function joinAnd(items: string[], ru: boolean): string {
  if (items.length <= 1) return items.join("");
  return items.slice(0, -1).join(", ") + (ru ? " и " : " and ") + items[items.length - 1];
}

/** The rules' branch summary, in the language of the topics: "Говорили про погода и Мадрид". */
export function rulesSummary(topics: string[], isRoot = false): string {
  const shown = topics.slice(0, 3).map(displayTopic);
  const ru = shown.some((t) => CYRILLIC.test(t));
  if (shown.length === 0) return isRoot ? (ru ? "Начало разговора" : "Start of the talk") : (ru ? "Говорили о разном" : "Chatted about everyday things");
  return `${ru ? "Говорили про" : "Talked about"} ${joinAnd(shown, ru)}`;
}

/** Lower-case content words, plural-stripped, first occurrence first, at most MAX_TOPICS. */
export function extractTopics(text: string): string[] {
  const out: string[] = [];
  for (const token of tokenize(text)) {
    if (token.length < 4 || !isContent(token)) continue;
    const topic = singular(token);
    if (STOP.has(topic)) continue;
    noteForm(topic, token);
    if (!out.includes(topic)) out.push(topic);
    if (out.length === MAX_TOPICS) break;
  }
  return out;
}

/** Profile entries are short phrases ("scary movies", "dog"), so the length floor is lower. */
export function phraseTopics(phrases: string[]): Set<string> {
  const out = new Set<string>();
  for (const phrase of phrases) {
    for (const token of tokenize(phrase)) {
      if (token.length >= 3 && isContent(token) && !STOP.has(singular(token))) out.add(singular(token));
    }
  }
  return out;
}

export function scoreSentiment(text: string): Sentiment {
  let sum = 0;
  let negate = false;
  let boost = 1;
  for (const token of tokenize(text)) {
    if (NEGATIONS.has(token)) { negate = true; continue; }
    if (INTENSIFIERS.has(token)) { boost *= INTENSITY; continue; }
    const value = LEXICON[token];
    if (value !== undefined) sum += value * boost * (negate ? -1 : 1);
    negate = false;
    boost = 1;
  }
  const score = Math.round(Math.max(-1, Math.min(1, sum)) * 100) / 100;
  const label = score >= 0.2 ? "positive" : score <= -0.2 ? "negative" : "neutral";
  return { label, score };
}

export function liveNodes(conv: Conversation): ConversationNode[] {
  return conv.nodes.filter((n) => !n.forgottenByKid);
}

/** What the agent may still know about a branch: forgotten nodes no longer characterise it. */
function branchTopicSet(conv: Conversation, branchId: Id): Set<string> {
  const set = new Set<string>();
  for (const n of conv.nodes) {
    if (n.branchId === branchId && !n.forgottenByKid) for (const t of n.topics) set.add(t);
  }
  return set;
}

/**
 * Containment rather than plain Jaccard: a branch's topic set only grows, so Jaccard against
 * it decays towards zero and a long branch would split on every utterance.
 */
function overlap(topics: string[], set: Set<string>): number {
  if (topics.length === 0) return 0;
  return topics.filter((t) => set.has(t)).length / topics.length;
}

/** A mood swing of at least this much between two utterances on the same topics opens a branch. */
export const SWING = 1.0;
/** The rules open a new branch only for an utterance with at least this many content topics. */
export const MIN_SHIFT_TOPICS = 2;

/** "storm, thunder" -> "Storm, thunder": the rules' branch title, from the top two topics, in any language. */
export function rulesTitle(topics: string[]): string | undefined {
  const top = topics.slice(0, 2).map(displayTopic);
  if (top.length === 0) return undefined;
  const text = top.join(", ");
  return text[0].toUpperCase() + text.slice(1);
}

function decide(topics: string[], sentiment: Sentiment, conv: Conversation): BranchDecision {
  if (topics.length === 0) return { kind: "continue" };
  const current = conv.currentBranchId;
  const branchLive = conv.nodes.filter((n) => n.branchId === current && !n.forgottenByKid);
  const recentKid = branchLive.filter((n) => n.speaker === "kid").slice(-3);
  const near = branchTopicSet(conv, current);
  for (const n of recentKid) for (const t of n.topics) near.add(t);

  // Any shared topic keeps the talk on the branch; only a big mood swing on those topics splits it.
  if (topics.some((t) => near.has(t))) {
    const swung = recentKid.some(
      (n) => n.topics.some((t) => topics.includes(t)) && Math.abs(n.sentiment.score - sentiment.score) >= SWING,
    );
    return swung ? { kind: "new-branch", reason: "sentiment-shift" } : { kind: "continue" };
  }

  let best: { id: Id; score: number } | null = null;
  for (const b of conv.branches) {
    if (b.id === current) continue;
    const score = overlap(topics, branchTopicSet(conv, b.id));
    // >= so that, on a tie, the later (more recent) branch wins.
    if (score >= RETURN_OVERLAP && (best === null || score >= best.score)) best = { id: b.id, score };
  }
  if (best) return { kind: "return", branchId: best.id };

  // One stray noun is not a change of subject; two new ones with nothing shared are.
  if (topics.length >= MIN_SHIFT_TOPICS && branchLive.length >= 2) return { kind: "new-branch", reason: "topic-shift" };
  return { kind: "continue" };
}

function profileWatch(kid: Kid): Set<string> {
  const s = kid.profile.sentiment;
  return phraseTopics([...s.likes, ...s.dislikes, ...s.sensitiveTopics]);
}

export function analyzeUtterance(text: string, ctx: AnalysisContext): Analysis {
  const { conversation: conv, kid } = ctx;
  const sentiment = scoreSentiment(text);
  const topics = extractTopics(text);
  const watch = profileWatch(kid);
  const live = liveNodes(conv);
  const repeated = topics.some((t) => live.filter((n) => n.topics.includes(t)).length + 1 >= REPEATED);
  const important = Math.abs(sentiment.score) >= STRONG || topics.some((t) => watch.has(t)) || repeated;
  const decision = decide(topics, sentiment, conv);
  const analysis: Analysis = { sentiment, topics, important, decision, analyzedBy: "rules" };
  if (decision.kind === "new-branch") {
    analysis.branchTitle = rulesTitle(topics);
    analysis.why = decision.reason === "sentiment-shift"
      ? `Mood changed: ${topics.join(", ")}`
      : `New topic: ${topics.join(", ")}`;
  } else if (decision.kind === "return") {
    const back = conv.branches.find((b) => b.id === decision.branchId);
    analysis.why = `Back to ${back?.title ?? topics.join(", ")}`;
  }
  return analysis;
}
