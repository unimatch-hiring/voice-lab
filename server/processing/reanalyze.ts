import type { Conversation, ConversationNode, Id, IdGen, Kid, TopicLabel } from "../contract.ts";
import { compress, timeOrdered } from "./compress.ts";
import { appendUtterance, describeNode, newConversation } from "./tree.ts";

export interface ReanalyzeResult {
  conversation: Conversation;
  /** Kid messages replayed, and how many of them carried a valid label (the rest fell back to the rules). */
  kidMessages: number;
  aiMessages: number;
  /** The first reason the analyst did not label a message, if any. */
  aiError?: string;
}

/**
 * Replays every node, in time order, through the same appendUtterance that live talk uses, into a
 * rebuilt conversation: branches, titles, shifts and compactions come out new. The conversation id,
 * node ids, text, `at`, forgottenByKid and forgetRequest are kept; marks that no longer resolve are
 * dropped. `labels` are the analyst's, by kid node id; a kid node without one goes to the rules.
 */
export function reanalyzeConversation(
  conv: Conversation,
  kid: Kid,
  opts: { labels?: Map<Id, TopicLabel>; aiError?: string; ids: IdGen; log?: (line: string) => void },
): ReanalyzeResult {
  const log = opts.log ?? (() => {});
  const labels = opts.labels ?? new Map<Id, TopicLabel>();
  const ordered = timeOrdered(conv.nodes);
  const rebuilt = newConversation(conv.kidId, conv.deviceId, conv.createdAt, opts.ids);
  rebuilt.id = conv.id;
  const original = new Map(ordered.map((n) => [n.id, n] as const));
  let kidMessages = 0;
  let aiMessages = 0;

  // A node forgotten later (a tap on the kid page, a spoken request) was live until then.
  const forgetUpTo = (at: number) => {
    for (const r of rebuilt.nodes) {
      const was = original.get(r.id)?.forgottenByKid;
      if (was && !r.forgottenByKid && was.at <= at) r.forgottenByKid = was;
    }
  };

  for (const [i, o] of ordered.entries()) {
    forgetUpTo(o.at);
    const label = o.speaker === "kid" ? labels.get(o.id) ?? null : null;
    if (o.speaker === "kid") {
      kidMessages++;
      if (label) aiMessages++;
    }
    const kept: Pick<ConversationNode, "forgottenByKid" | "forgetRequest"> = { forgetRequest: o.forgetRequest };
    if (o.forgottenByKid && o.forgottenByKid.at <= o.at) kept.forgottenByKid = o.forgottenByKid;
    const node = appendUtterance(rebuilt, kid, { speaker: o.speaker, text: o.text, at: o.at, id: o.id }, opts.ids, label, kept);
    if (o.speaker === "kid") log(`reanalyze ${i + 1}/${ordered.length} ${label ? `ai [${label.topic}]` : "rules"} → ${describeNode(rebuilt, node)}`);
  }
  forgetUpTo(Infinity);

  const nodeIds = new Set(rebuilt.nodes.map((n) => n.id));
  const branchIds = new Set(rebuilt.branches.map((b) => b.id));
  rebuilt.marks = conv.marks.filter((m) => (m.target.type === "node" ? nodeIds.has(m.target.nodeId) : branchIds.has(m.target.branchId)));
  rebuilt.createdAt = conv.createdAt;
  rebuilt.updatedAt = conv.updatedAt;
  rebuilt.summary = compress(rebuilt, kid, conv.updatedAt);
  const result: ReanalyzeResult = { conversation: rebuilt, kidMessages, aiMessages };
  const aiError = opts.aiError ?? (aiMessages < kidMessages ? "some kid messages had no label" : undefined);
  if (aiError) result.aiError = aiError;
  return result;
}

/** "26 nodes, 5 branches, ai 13/13 kid messages" */
export function reanalyzeSummary(r: ReanalyzeResult): string {
  return `${r.conversation.nodes.length} nodes, ${r.conversation.branches.length} branches, ai ${r.aiMessages}/${r.kidMessages} kid messages${r.aiError ? ` — ${r.aiError}` : ""}`;
}
