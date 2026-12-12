import type {
  Analysis,
  Branch,
  BranchDecision,
  BranchShift,
  Conversation,
  ConversationNode,
  DeletionMark,
  ForgetTarget,
  Id,
  IdGen,
  Kid,
  KidConversationView,
  Speaker,
  Target,
  TopicLabel,
} from "../contract.ts";
import { STRONG, analyzeUtterance, extractTopics, rulesTitle } from "./analyze.ts";
import { compactBranch, compress, rankTopics, timeOrdered } from "./compress.ts";
import { detectForgetRequest } from "./intent.ts";

export class NotFoundError extends Error {
  name = "NotFoundError";
}

export function newConversation(kidId: Id, deviceId: string, now: number, ids: IdGen): Conversation {
  const id = ids();
  const root: Branch = { id: ids(), parentBranchId: null, forkNodeId: null, reason: "root", topics: [], createdAt: now };
  return {
    id,
    kidId,
    deviceId,
    nodes: [],
    branches: [root],
    currentBranchId: root.id,
    marks: [],
    summary: { text: "", pinned: [], foldedNodeIds: [], updatedAt: now },
    createdAt: now,
    updatedAt: now,
  };
}

function lastNodeOf(conv: Conversation, branchId: Id): ConversationNode | undefined {
  for (let i = conv.nodes.length - 1; i >= 0; i--) if (conv.nodes[i].branchId === branchId) return conv.nodes[i];
  return undefined;
}

function findBranch(conv: Conversation, branchId: Id): Branch {
  const b = conv.branches.find((x) => x.id === branchId);
  if (!b) throw new NotFoundError(`branch ${branchId} not found`);
  return b;
}

function findNode(conv: Conversation, nodeId: Id): ConversationNode {
  const n = conv.nodes.find((x) => x.id === nodeId);
  if (!n) throw new NotFoundError(`node ${nodeId} not found`);
  return n;
}

/** The branch and every branch below it. */
function subtree(conv: Conversation, branchId: Id): Set<Id> {
  const out = new Set<Id>([branchId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const b of conv.branches) {
      if (b.parentBranchId !== null && out.has(b.parentBranchId) && !out.has(b.id)) { out.add(b.id); grew = true; }
    }
  }
  return out;
}

function targetNodes(conv: Conversation, target: Target): ConversationNode[] {
  if (target.type === "node") return [findNode(conv, target.nodeId)];
  findBranch(conv, target.branchId);
  const branches = subtree(conv, target.branchId);
  return conv.nodes.filter((n) => branches.has(n.branchId));
}

/** A replayed node's forget state, kept as it was instead of being detected again. */
export type KeptForget = Pick<ConversationNode, "forgottenByKid" | "forgetRequest">;

/**
 * The analyst's label as an Analysis: the topic key decides. The current branch's key continues (a mood swing
 * forks a sentiment-shift branch with the same key), another branch's key returns to it, a new key opens a branch.
 */
export function labelAnalysis(conv: Conversation, label: TopicLabel): Analysis {
  const current = conv.branches.find((b) => b.id === conv.currentBranchId);
  let decision: BranchDecision;
  // No key from the analyst means "still the same topic".
  if (!label.topic || current?.key === label.topic) {
    decision = label.topic && label.moodShift ? { kind: "new-branch", reason: "sentiment-shift" } : { kind: "continue" };
  } else {
    const back = [...conv.branches].reverse().find((b) => b.key === label.topic && b.id !== conv.currentBranchId);
    if (back) decision = { kind: "return", branchId: back.id };
    // A new key is a new topic, also on a branch without a key: appendUtterance lets an EMPTY branch take the
    // key instead of forking, but a branch that already has messages about something else must not absorb it.
    else decision = { kind: "new-branch", reason: "topic-shift" };
  }
  const analysis: Analysis = {
    sentiment: label.sentiment,
    topics: label.topics,
    important: label.important || Math.abs(label.sentiment.score) >= STRONG,
    decision,
    branchTitle: label.title,
    forget: label.forget,
    analyzedBy: "ai",
  };
  if (label.why) analysis.why = label.why;
  return analysis;
}

/**
 * `label` is the analyst's (the kid's voice agent) for a kid utterance; without it, or for an agent
 * reply, the keyword rules decide. Only the child opens, leaves or returns to a branch.
 * `input.id` and `kept` are for a replay (reanalyze): the node keeps its id and its forget state.
 */
export function appendUtterance(
  conv: Conversation,
  kid: Kid,
  input: { speaker: Speaker; text: string; at: number; id?: Id },
  ids: IdGen,
  label?: TopicLabel | null,
  kept?: KeptForget,
): ConversationNode {
  const ai = input.speaker === "kid" && label ? label : null;
  const analysis = ai ? labelAnalysis(conv, ai) : analyzeUtterance(input.text, { conversation: conv, kid });
  // The analyst's forget (null = not a request) replaces the phrase rules whenever it answered.
  const forgetTopics = kept || input.speaker !== "kid" ? null : ai ? ai.forget : detectForgetRequest(input.text);
  const isForget = forgetTopics !== null || kept?.forgetRequest !== undefined;
  const previous = conv.nodes[conv.nodes.length - 1];
  let decision: BranchDecision = input.speaker === "agent" || isForget ? { kind: "continue" } : analysis.decision;
  const fromBranchId = conv.currentBranchId;
  const hasLive = (branchId: Id) => conv.nodes.some((n) => n.branchId === branchId && !n.forgottenByKid);
  // Nothing to fork from on an empty branch: it takes the new topic instead.
  if (decision.kind === "new-branch" && !hasLive(fromBranchId)) {
    decision = { kind: "continue" };
    if (ai && ai.topic) {
      const empty = findBranch(conv, fromBranchId);
      empty.key = ai.topic;
      empty.title = ai.title;
    }
  }
  if (decision.kind === "return") {
    const to = decision.branchId;
    if (to === fromBranchId || !conv.branches.some((b) => b.id === to)) decision = { kind: "continue" };
  }

  // Leaving a branch folds it, so the agent carries a summary of it rather than every line.
  if (decision.kind !== "continue") compactBranch(conv, fromBranchId, input.at);

  let parentNodeId: Id | null;
  let shift: BranchShift | undefined;
  if (decision.kind === "new-branch") {
    const fork = lastNodeOf(conv, conv.currentBranchId);
    const current = findBranch(conv, conv.currentBranchId);
    const forkNodeId = fork?.id ?? current.forkNodeId;
    const branch: Branch = {
      id: ids(),
      parentBranchId: current.id,
      forkNodeId,
      reason: decision.reason,
      topics: [],
      createdAt: input.at,
    };
    if (ai && ai.topic) branch.key = ai.topic;
    const title = analysis.branchTitle ?? rulesTitle(analysis.topics);
    if (title) branch.title = title;
    conv.branches.push(branch);
    conv.currentBranchId = branch.id;
    parentNodeId = forkNodeId;
    shift = {
      kind: "new-branch",
      fromBranchId,
      toBranchId: branch.id,
      why: analysis.why ?? `New topic: ${analysis.topics.join(", ")}`,
    };
  } else {
    if (decision.kind === "return") {
      conv.currentBranchId = decision.branchId;
      const back = findBranch(conv, decision.branchId);
      shift = {
        kind: "return",
        fromBranchId,
        toBranchId: back.id,
        why: analysis.why ?? `Back to ${back.title ?? back.topics.slice(0, 2).join(", ")}`,
      };
    }
    const current = findBranch(conv, conv.currentBranchId);
    parentNodeId = lastNodeOf(conv, current.id)?.id ?? current.forkNodeId;
  }

  const branch = findBranch(conv, conv.currentBranchId);
  if (ai && ai.topic && !isForget && !branch.key && !hasLive(branch.id)) {
    branch.key = ai.topic;
    if (!branch.title) branch.title = ai.title;
  }
  const node: ConversationNode = {
    id: input.id ?? ids(),
    conversationId: conv.id,
    parentNodeId,
    branchId: branch.id,
    speaker: input.speaker,
    text: input.text,
    at: input.at,
    sentiment: analysis.sentiment,
    topics: analysis.topics,
    important: analysis.important,
    analyzedBy: ai ? "ai" : "rules",
  };
  if (shift) node.shift = shift;
  if (kept) {
    if (kept.forgottenByKid) node.forgottenByKid = kept.forgottenByKid;
    if (kept.forgetRequest !== undefined) node.forgetRequest = kept.forgetRequest;
  } else if (forgetTopics !== null) {
    // R4.2.1 by voice: the request itself never feeds memory, and never creates a sub-instruction.
    node.forgottenByKid = { at: input.at };
    node.forgetRequest = forgetSpoken(conv, forgetTopics, input.at);
  } else if (input.speaker === "agent" && previous?.speaker === "kid" && previous.forgetRequest !== undefined) {
    // The acknowledgement ("okay, I will forget the storm") must not bring the topic back.
    node.forgottenByKid = { at: input.at };
  }
  if (!node.forgottenByKid) {
    for (const t of node.topics) if (!branch.topics.includes(t)) branch.topics.push(t);
    // The first branch has no shift to name it: the child's first words on it do.
    if (!branch.title && input.speaker === "kid") {
      const title = analysis.branchTitle ?? rulesTitle(analysis.topics);
      if (title) branch.title = title;
    }
  }
  conv.nodes.push(node);
  conv.updatedAt = input.at;
  conv.summary = compress(conv, kid, input.at);
  return node;
}

/** For the logs: "continue", "new-branch 'The storm' (topic-shift)", "return 'Dinosaurs'", "forget [storm]". */
export function describeNode(conv: Conversation, node: ConversationNode): string {
  if (node.forgetRequest !== undefined) return `forget [${node.forgetRequest.join(", ")}]`;
  const shift = node.shift;
  if (!shift) return "continue";
  const to = conv.branches.find((b) => b.id === shift.toBranchId);
  if (shift.kind === "return") return `return '${to?.title ?? "?"}'`;
  return `new-branch '${to?.title ?? "?"}' (${to?.reason ?? "?"})`;
}

export function markForDeletion(conv: Conversation, target: Target, repeatable: boolean, now: number, ids: IdGen): DeletionMark {
  if (target.type === "node") findNode(conv, target.nodeId);
  else findBranch(conv, target.branchId);
  const mark: DeletionMark = { id: ids(), target, repeatable, at: now };
  conv.marks.push(mark);
  return mark;
}

export function unmark(conv: Conversation, markId: Id): void {
  const i = conv.marks.findIndex((m) => m.id === markId);
  if (i < 0) throw new NotFoundError(`mark ${markId} not found`);
  conv.marks.splice(i, 1);
}

export function deleteMarked(
  conv: Conversation,
  kid: Kid,
  now: number,
): { deleted: ConversationNode[]; repeatableDeleted: ConversationNode[] } {
  const goneNodes = new Set<Id>();
  const repeatableNodes = new Set<Id>();
  const goneBranches = new Set<Id>();

  for (const mark of conv.marks) {
    const t = mark.target;
    // A mark whose target an earlier mark already covered, or that vanished, has nothing left to do.
    if (t.type === "node" ? !conv.nodes.some((n) => n.id === t.nodeId) : !conv.branches.some((b) => b.id === t.branchId)) continue;
    if (t.type === "branch") for (const b of subtree(conv, t.branchId)) goneBranches.add(b);
    for (const n of targetNodes(conv, t)) {
      goneNodes.add(n.id);
      if (mark.repeatable) repeatableNodes.add(n.id);
    }
  }

  const parentOf = new Map(conv.nodes.map((n) => [n.id, n.parentNodeId] as const));
  const survivor = (id: Id | null): Id | null => {
    while (id !== null && goneNodes.has(id)) id = parentOf.get(id) ?? null;
    return id;
  };

  const deleted = conv.nodes.filter((n) => goneNodes.has(n.id));
  const repeatableDeleted = deleted.filter((n) => repeatableNodes.has(n.id));
  conv.nodes = conv.nodes.filter((n) => !goneNodes.has(n.id));
  for (const n of conv.nodes) n.parentNodeId = survivor(n.parentNodeId);

  const branchById = new Map(conv.branches.map((b) => [b.id, b] as const));
  const root = conv.branches.find((b) => b.parentBranchId === null);
  conv.branches = conv.branches.filter((b) => !goneBranches.has(b.id));
  for (const b of conv.branches) {
    b.forkNodeId = survivor(b.forkNodeId);
    b.topics = [];
    for (const n of conv.nodes) {
      if (n.branchId === b.id) for (const t of n.topics) if (!b.topics.includes(t)) b.topics.push(t);
    }
  }

  if (goneBranches.has(conv.currentBranchId)) {
    let id: Id | null = branchById.get(conv.currentBranchId)?.parentBranchId ?? null;
    while (id !== null && goneBranches.has(id)) id = branchById.get(id)?.parentBranchId ?? null;
    const fallback = id ?? conv.branches.find((b) => b.parentBranchId === null)?.id;
    if (fallback !== undefined) {
      conv.currentBranchId = fallback;
    } else {
      // deleteMarked gets no IdGen, so the recreated root reuses the deleted root's id.
      const rootId = root?.id ?? conv.currentBranchId;
      conv.branches.push({ id: rootId, parentBranchId: null, forkNodeId: null, reason: "root", topics: [], createdAt: now });
      conv.currentBranchId = rootId;
    }
  }

  conv.marks = [];
  conv.updatedAt = now;
  conv.summary = compress(conv, kid, now);
  return { deleted, repeatableDeleted };
}

/**
 * Forgets what a spoken request names; returns the topics now forgotten. With topics: every live node
 * carrying one. With []: the kid's previous live utterance and the agent reply after it.
 */
function forgetSpoken(conv: Conversation, topics: string[], now: number): string[] {
  const live = timeOrdered(conv.nodes.filter((n) => !n.forgottenByKid));
  if (topics.length > 0) {
    // The analyst may name a topic key, a word, or a word the rules stored as a stem ("гроза" -> "гроз").
    const keyed = new Set(conv.branches.filter((b) => b.key && topics.includes(b.key)).map((b) => b.id));
    const wanted = new Set([...topics, ...topics.flatMap((t) => extractTopics(t))]);
    for (const n of live) if (keyed.has(n.branchId) || n.topics.some((t) => wanted.has(t))) n.forgottenByKid = { at: now };
    return topics;
  }
  let k = live.length - 1;
  while (k >= 0 && live[k].speaker !== "kid") k--;
  if (k < 0) return [];
  live[k].forgottenByKid = { at: now };
  for (let i = k + 1; i < live.length && live[i].speaker === "agent"; i++) live[i].forgottenByKid = { at: now };
  return [...live[k].topics];
}

/** R4.2.1: hides from the agent, keeps for the guardian; never touches kid.subInstructions. */
export function forget(conv: Conversation, kid: Kid, target: ForgetTarget, now: number): ConversationNode[] {
  let nodes: ConversationNode[];
  if (target.type === "topic") {
    const raw = target.topic.trim();
    const topic = raw.toLowerCase();
    // A topic row from kidView is a branch key (or the id of a branch without one): forget all its branches.
    const keyed = new Set(conv.branches.filter((b) => (b.key !== undefined && b.key === topic) || b.id === raw).map((b) => b.id));
    nodes = keyed.size > 0
      ? conv.nodes.filter((n) => !n.forgottenByKid && keyed.has(n.branchId))
      : conv.nodes.filter((n) => !n.forgottenByKid && n.topics.includes(topic));
    if (nodes.length === 0) throw new NotFoundError(`topic ${topic} not found`);
  } else {
    nodes = targetNodes(conv, target);
  }
  for (const n of nodes) if (!n.forgottenByKid) n.forgottenByKid = { at: now };
  conv.updatedAt = now;
  conv.summary = compress(conv, kid, now);
  return nodes;
}

export function kidView(conv: Conversation): KidConversationView {
  const live = timeOrdered(conv.nodes.filter((n) => !n.forgottenByKid));
  const hasNodes = new Set(conv.nodes.map((n) => n.branchId));
  const hasLive = new Set(live.map((n) => n.branchId));
  // A branch the kid forgot entirely disappears from their view; empty branches stay.
  const visible = new Set(conv.branches.filter((b) => hasLive.has(b.id) || !hasNodes.has(b.id)).map((b) => b.id));
  const byId = new Map(conv.branches.map((b) => [b.id, b] as const));
  const visibleParent = (id: Id | null): Id | null => {
    while (id !== null && !visible.has(id)) id = byId.get(id)?.parentBranchId ?? null;
    return id;
  };
  return {
    id: conv.id,
    nodes: live.map((n) => ({ id: n.id, speaker: n.speaker, text: n.text, at: n.at, branchId: n.branchId })),
    branches: conv.branches
      .filter((b) => visible.has(b.id))
      .map((b) => {
        const liveTopics = new Set(live.filter((n) => n.branchId === b.id).flatMap((n) => n.topics));
        return { id: b.id, parentBranchId: visibleParent(b.parentBranchId), topics: b.topics.filter((t) => liveTopics.has(t)) };
      }),
    topics: liveTopicList(conv, live),
  };
}

/**
 * What the kid page lists to forget: one row per topic (branch key, or branch id without one) that still has
 * live talk, newest first. An untitled root is skipped: it has no subject yet to name.
 */
function liveTopicList(conv: Conversation, live: ConversationNode[]): KidConversationView["topics"] {
  const rows = new Map<string, { topic: string; title: string; lastSeenAt: number }>();
  for (const b of conv.branches) {
    if (b.reason === "root" && !b.title) continue;
    const nodes = live.filter((n) => n.branchId === b.id);
    if (nodes.length === 0) continue;
    const topic = b.key ?? b.id;
    const lastSeenAt = nodes[nodes.length - 1].at;
    const row = rows.get(topic);
    if (row) {
      row.lastSeenAt = Math.max(row.lastSeenAt, lastSeenAt);
      continue;
    }
    const title = b.title ?? rulesTitle(rankTopics(nodes.some((n) => n.speaker === "kid") ? nodes.filter((n) => n.speaker === "kid") : nodes));
    if (title) rows.set(topic, { topic, title, lastSeenAt });
  }
  return [...rows.values()].sort((a, b) => b.lastSeenAt - a.lastSeenAt || a.title.localeCompare(b.title));
}
