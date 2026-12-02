import type {
  BranchCompaction,
  CompressOptions,
  Id,
  Conversation,
  ConversationNode,
  Kid,
  PinReason,
  PinnedTopic,
  Summary,
} from "../contract.ts";
import { REPEATED, STRONG, displayTopic, liveNodes, phraseTopics, rulesSummary } from "./analyze.ts";

export const DEFAULT_THRESHOLD = 10;
/** Topics a branch compaction keeps. */
export const COMPACT_TOPICS = 5;
export const DEFAULT_KEEP_RECENT = 6;

/** Live nodes in time order; array order breaks ties so equal timestamps stay stable. */
export function timeOrdered(nodes: ConversationNode[]): ConversationNode[] {
  return nodes.map((n, i) => ({ n, i })).sort((a, b) => a.n.at - b.n.at || a.i - b.i).map((x) => x.n);
}

function listJoin(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** Topics by how many nodes carry them, then by most recent, then alphabetically. */
export function rankTopics(nodes: ConversationNode[]): string[] {
  const count = new Map<string, number>();
  const last = new Map<string, number>();
  for (const n of nodes) {
    for (const t of n.topics) {
      count.set(t, (count.get(t) ?? 0) + 1);
      last.set(t, Math.max(last.get(t) ?? -Infinity, n.at));
    }
  }
  return [...count.keys()].sort(
    (a, b) => count.get(b)! - count.get(a)! || last.get(b)! - last.get(a)! || a.localeCompare(b),
  );
}

function pinTopics(live: ConversationNode[], kid: Kid, keepRecent: number): PinnedTopic[] {
  const lastSeen = new Map<string, number>();
  const carriers = new Map<string, number>();
  for (const n of live) {
    for (const t of n.topics) {
      lastSeen.set(t, Math.max(lastSeen.get(t) ?? -Infinity, n.at));
      carriers.set(t, (carriers.get(t) ?? 0) + 1);
    }
  }
  const reasons = new Map<string, PinReason>();
  const pin = (t: string, r: PinReason) => { if (!reasons.has(t)) reasons.set(t, r); };

  // Insertion order is the priority order: recent, strong-sentiment, repeated, profile.
  for (const n of live.slice(-keepRecent)) for (const t of n.topics) pin(t, "recent");
  for (const n of live) if (Math.abs(n.sentiment.score) >= STRONG) for (const t of n.topics) pin(t, "strong-sentiment");
  for (const [t, c] of carriers) if (c >= REPEATED) pin(t, "repeated");
  const s = kid.profile.sentiment;
  const profile = phraseTopics([...s.likes, ...s.sensitiveTopics]);
  for (const t of lastSeen.keys()) if (profile.has(t)) pin(t, "profile");

  return [...reasons]
    .map(([topic, reason]) => ({ topic, reason, lastSeenAt: lastSeen.get(topic)! }))
    .sort((a, b) => b.lastSeenAt - a.lastSeenAt || a.topic.localeCompare(b.topic));
}

export function foldText(folded: ConversationNode[]): string {
  const kidNodes = folded.filter((n) => n.speaker === "kid");
  const source = kidNodes.length > 0 ? kidNodes : folded;
  const top = rankTopics(source).slice(0, 3);
  const first = top.length > 0
    ? `Earlier the child talked about ${listJoin(top)}.`
    : "Earlier the child chatted about everyday things.";

  const mean = kidNodes.length > 0
    ? kidNodes.reduce((sum, n) => sum + n.sentiment.score, 0) / kidNodes.length
    : 0;
  const mood = mean >= 0.2 ? "happy" : mean <= -0.2 ? "upset" : "calm";
  const second = `The mood was mostly ${mood}.`;

  let strongest: ConversationNode | null = null;
  for (const n of kidNodes) {
    if (n.topics.length === 0 || Math.abs(n.sentiment.score) < STRONG) continue;
    if (!strongest || Math.abs(n.sentiment.score) > Math.abs(strongest.sentiment.score)) strongest = n;
  }
  const third = strongest
    ? strongest.sentiment.score > 0
      ? `They were especially happy about ${strongest.topics[0]}.`
      : `They felt upset about ${strongest.topics[0]}.`
    : `That covered ${folded.length} earlier messages.`;
  return `${first} ${second} ${third}`;
}

export function compress(conv: Conversation, kid: Kid, now: number, opts?: CompressOptions): Summary {
  const threshold = opts?.threshold ?? DEFAULT_THRESHOLD;
  const keepRecent = opts?.keepRecent ?? DEFAULT_KEEP_RECENT;
  const live = timeOrdered(liveNodes(conv));
  // Pinned comes from every live node, not just the folded ones, so folding never drops it.
  const pinned = pinTopics(live, kid, keepRecent);
  if (live.length <= threshold) return { text: "", pinned, foldedNodeIds: [], updatedAt: now };
  const folded = live.slice(0, live.length - keepRecent);
  return { text: foldText(folded), pinned, foldedNodeIds: folded.map((n) => n.id), updatedAt: now };
}

/** The child's topics, most carried first: the agent's replies wander, and the branch is about what the child said. */
function kidTopics(nodes: ConversationNode[]): string[] {
  return rankTopics(nodes.some((n) => n.speaker === "kid") ? nodes.filter((n) => n.speaker === "kid") : nodes);
}

/** The rules' branch summary, in the topics' language: "Говорили про погода и Мадрид", "Start of the talk". */
export function rulesBranchSummary(nodes: ConversationNode[], isRoot = false): string {
  return rulesSummary(kidTopics(nodes), isRoot);
}

/**
 * Folds a branch the talk is leaving: its live nodes become a short summary and its topics. A branch
 * left again after a return is compacted again, covering the old nodes and the new ones. A branch the
 * analyst named reads "<title>: <topics>".
 */
export function compactBranch(conv: Conversation, branchId: Id, now: number): BranchCompaction | undefined {
  const branch = conv.branches.find((b) => b.id === branchId);
  if (!branch) return undefined;
  const live = timeOrdered(liveNodes(conv).filter((n) => n.branchId === branchId));
  const done = new Set(branch.compacted?.nodeIds ?? []);
  if (live.length === 0 || live.every((n) => done.has(n.id))) return branch.compacted;
  const topics = kidTopics(live);
  const shown = topics.slice(0, 3).map(displayTopic).join(", ");
  branch.compacted = {
    summary: branch.key && branch.title
      ? (shown ? `${branch.title}: ${shown}` : branch.title)
      : rulesSummary(topics, branch.reason === "root"),
    topics: topics.slice(0, COMPACT_TOPICS),
    nodeIds: live.map((n) => n.id),
    at: now,
  };
  return branch.compacted;
}
