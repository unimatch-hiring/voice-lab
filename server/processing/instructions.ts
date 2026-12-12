import type { Conversation, ConversationNode, IdGen, Kid, KidLanguage, SubInstruction } from "../contract.ts";
import { liveNodes } from "./analyze.ts";
import {
  COMPACT_TOPICS,
  DEFAULT_KEEP_RECENT,
  DEFAULT_THRESHOLD,
  compress,
  foldText,
  rankTopics,
  rulesBranchSummary,
  timeOrdered,
} from "./compress.ts";

/** Past branches the agent is told about, most recent first. */
const MAX_PAST_BRANCHES = 8;

const MAX_SUB_TOPICS = 5;

function listJoin(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

const PERSONA = [
  "You are a friendly voice companion talking with a child aged 6 to 12.",
  "- Be warm, kind and patient. Use simple words a young child understands.",
  "- Keep every reply to one or two short sentences: your words are spoken aloud.",
  "- Stay on safe, age-appropriate topics.",
  "- Never ask for personal details such as their full name, address, school, phone number, or where they are.",
  "- If the child mentions something scary, unsafe or upsetting, be gentle and suggest they talk to a parent or another trusted adult.",
  "- If the child asks you to forget something, say kindly that you will forget it, and do not bring it up again.",
].join("\n");

function languageLine(language: KidLanguage | undefined): string {
  if (language === "ru") {
    return "- Always speak Russian: simple, warm, child-friendly Russian, whatever language these instructions or your memory notes are in.";
  }
  if (language === "en") return "- Always speak English.";
  return "- Answer in the language the child uses.";
}

export function buildKidInstructions(kid: Kid, conv: Conversation | null): string {
  const p = kid.profile;
  const s = p.sentiment;
  const about = [`About the child`, `- Name: ${oneLine(p.name)}. Age: ${p.age} years old.`];
  if (s.likes.length > 0) about.push(`- Likes: ${s.likes.map(oneLine).join(", ")}.`);
  if (s.dislikes.length > 0) about.push(`- Dislikes: ${s.dislikes.map(oneLine).join(", ")}.`);
  if (s.sensitiveTopics.length > 0) {
    about.push(`- Handle these gently and do not bring them up yourself: ${s.sensitiveTopics.map(oneLine).join(", ")}.`);
  }
  if (s.moodNotes) about.push(`- Mood notes from the parent: ${oneLine(s.moodNotes)}`);
  if (p.notes) about.push(`- Notes from the parent: ${oneLine(p.notes)}`);

  const sections = [`${PERSONA}\n${languageLine(p.language)}`, about.join("\n")];

  if (conv) {
    // Recomputed rather than read from conv.summary, so a stale stored summary cannot leak forgotten talk.
    const summary = compress(conv, kid, conv.updatedAt);
    const avoided = new Set(kid.subInstructions.flatMap((x) => x.topics));
    const pinned = summary.pinned.map((x) => x.topic).filter((t) => !avoided.has(t));
    const live = timeOrdered(liveNodes(conv));
    const memory = ["What you remember (notes may be in the child's language)"];
    const past = pastBranches(conv, live, avoided);
    if (past.length > 0) {
      memory.push("- Earlier subjects, already summarised:");
      for (const line of past) memory.push(`  - ${line}`);
    }
    if (pinned.length > 0) memory.push(`- Topics that matter to them: ${pinned.join(", ")}.`);

    // The current subject verbatim; past 10 live nodes, all but the newest 6 fold into a line.
    const current = conv.branches.find((b) => b.id === conv.currentBranchId);
    const folded = new Set(current?.compacted?.nodeIds ?? []);
    const onBranch = live.filter((n) => n.branchId === conv.currentBranchId);
    const fresh = onBranch.filter((n) => !folded.has(n.id));
    if (current?.title) memory.push(`- The current subject: ${oneLine(current.title)}.`);
    if (current?.compacted && fresh.length < onBranch.length) {
      memory.push(`- Earlier on this subject: ${oneLine(cleanSummary(current.compacted.summary, onBranch.filter((n) => folded.has(n.id)), current.compacted.nodeIds, conv, current.reason === "root"))}`);
    }
    const verbatim = fresh.length > DEFAULT_THRESHOLD ? fresh.slice(-DEFAULT_KEEP_RECENT) : fresh;
    if (verbatim.length < fresh.length) memory.push(`- Before that: ${foldText(fresh.slice(0, fresh.length - verbatim.length))}`);
    // A brand-new branch has no lines yet: show the last few before it so the reply still connects.
    const shown = verbatim.length > 0 ? verbatim : live.slice(-DEFAULT_KEEP_RECENT);
    if (shown.length > 0) {
      memory.push("- Your last exchanges, word for word:");
      for (const n of shown) memory.push(`  ${n.speaker === "kid" ? "Child" : "You"}: ${oneLine(n.text)}`);
    }
    if (memory.length > 1) sections.push(memory.join("\n"));
  }

  if (kid.subInstructions.length > 0) {
    sections.push(["Parent's guidance", ...kid.subInstructions.map((x) => `- ${oneLine(x.text)}`)].join("\n"));
  }
  return sections.join("\n\n");
}

/** A stored summary, unless a node it covered has since been forgotten: then the rules redo it from what is left. */
function cleanSummary(summary: string, liveCovered: ConversationNode[], coveredIds: string[], conv: Conversation, isRoot: boolean): string {
  const forgotten = conv.nodes.some((n) => n.forgottenByKid && coveredIds.includes(n.id));
  return forgotten ? rulesBranchSummary(liveCovered, isRoot) : summary;
}

/** One line per earlier branch: its title, its summary and its topics, without forgotten or avoided talk. */
function pastBranches(conv: Conversation, live: ConversationNode[], avoided: Set<string>): string[] {
  const lastAt = new Map<string, number>();
  for (const n of live) lastAt.set(n.branchId, n.at);
  return conv.branches
    .filter((b) => b.id !== conv.currentBranchId && lastAt.has(b.id))
    .sort((a, b) => lastAt.get(b.id)! - lastAt.get(a.id)!)
    .slice(0, MAX_PAST_BRANCHES)
    .map((b) => {
      const nodes = live.filter((n) => n.branchId === b.id);
      const summary = b.compacted ? cleanSummary(b.compacted.summary, nodes, b.compacted.nodeIds, conv, b.reason === "root") : rulesBranchSummary(nodes, b.reason === "root");
      const topics = rankTopics(nodes).filter((t) => !avoided.has(t)).slice(0, COMPACT_TOPICS);
      const title = b.title ? `${oneLine(b.title)}: ` : "";
      return `${title}${oneLine(summary)}${topics.length > 0 ? ` Topics: ${topics.join(", ")}.` : ""}`;
    });
}

export function deriveSubInstruction(deleted: ConversationNode[], now: number, ids: IdGen): SubInstruction {
  const count = new Map<string, number>();
  for (const n of deleted) for (const t of n.topics) count.set(t, (count.get(t) ?? 0) + 1);
  // Map keeps first-seen order, and sort is stable, so ties go to the topic raised first.
  const topics = [...count.keys()].sort((a, b) => count.get(b)! - count.get(a)!).slice(0, MAX_SUB_TOPICS);
  const text = topics.length > 0
    ? `Do not bring up ${listJoin(topics)}. If the child raises it, answer briefly and gently move to another subject.`
    : "Do not bring up the subject the parent removed. If the child raises it, answer briefly and gently move to another subject.";
  return { id: ids(), text, topics, createdAt: now };
}
