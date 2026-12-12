// Talk to Kids: the shared contract between the server (server/), its processing
// (server/processing/) and the two pages (src/kids/, src/guardian/). Erasable TypeScript
// only: Node runs server/ by stripping types, so no enums, namespaces or parameter properties.

export type Id = string;
/** Returns a fresh unique id. Injected so tests are deterministic. */
export type IdGen = () => Id;

// ---------- people ----------

export interface SentimentInfo {
  likes: string[];
  dislikes: string[];
  /** Topics the parent wants handled gently or avoided. */
  sensitiveTopics: string[];
  moodNotes?: string;
}

export interface KidProfile {
  name: string;
  /** 6..12 inclusive; the server rejects anything else with 400 bad-age. */
  age: number;
  notes?: string;
  sentiment: SentimentInfo;
  /** The language the kid talks in; the agent, the kid page and the analysis follow it. Absent = follow the kid. */
  language?: KidLanguage;
}

export type KidLanguage = "en" | "ru";

export interface Parent {
  id: Id;
  email: string;
  /** scrypt, "salt:hash" hex. */
  passwordHash: string;
  createdAt: number;
}

export interface SubInstruction {
  id: Id;
  /** Appended to the kid's instructions, e.g. "Avoid bringing up scary movies; if the child raises it, gently move to another subject." */
  text: string;
  topics: string[];
  createdAt: number;
}

export interface Kid {
  id: Id;
  parentId: Id;
  profile: KidProfile;
  /** URL-safe random; the kid's page is <site>?kid=<linkToken>. */
  linkToken: string;
  /** scrypt "salt:hash"; null until the parent sets the link password. */
  linkPasswordHash: string | null;
  subInstructions: SubInstruction[];
  createdAt: number;
}

/** Sent by the browser on every kid request, in the x-device header as JSON. */
export interface DeviceAttributes {
  userAgent: string;
  platform: string;
  language: string;
  timeZone: string;
  /** "1920x1080" */
  screen: string;
  hardwareConcurrency: number;
}

export interface ParentSession {
  /** sha256 hex of the bearer token; the token itself is never stored. */
  tokenHash: string;
  parentId: Id;
  createdAt: number;
  expiresAt: number;
}

export interface KidSession {
  tokenHash: string;
  kidId: Id;
  /** sha256 hex of the normalised DeviceAttributes + IP prefix; see server/fingerprint.ts. */
  deviceId: string;
  createdAt: number;
  expiresAt: number;
}

// ---------- conversation ----------

export type Speaker = "kid" | "agent";
export type SentimentLabel = "positive" | "neutral" | "negative";

export interface Sentiment {
  label: SentimentLabel;
  /** -1..1 */
  score: number;
}

export interface ConversationNode {
  id: Id;
  conversationId: Id;
  /** The node this one follows; null for the first node of the conversation. */
  parentNodeId: Id | null;
  branchId: Id;
  speaker: Speaker;
  text: string;
  at: number;
  sentiment: Sentiment;
  /** Lower-case keywords. */
  topics: string[];
  /** Strong sentiment, a profile topic, or repeated: pinned through compression. */
  important: boolean;
  /** R4.2.1: the kid asked to forget it. Kept for the guardian, gone from the agent's memory. */
  forgottenByKid?: { at: number };
  /** R4.2.1 by voice: this kid utterance asked to forget these topics ("let's forget about storms"). */
  forgetRequest?: string[];
  /** Who classified this utterance: the AI model, or the keyword rules when the model was off, slow or wrong. */
  analyzedBy?: AnalyzedBy;
  /** Set on the first node after the talk moved: why it opened a new branch or came back to an earlier one. */
  shift?: BranchShift;
}

export type AnalyzedBy = "ai" | "rules";

export interface BranchShift {
  kind: "new-branch" | "return";
  fromBranchId: Id;
  toBranchId: Id;
  /** One short sentence for the guardian, e.g. "Moved from dinosaurs to a scary storm". */
  why: string;
}

export type BranchReason = "root" | "topic-shift" | "sentiment-shift";

export interface Branch {
  id: Id;
  parentBranchId: Id | null;
  /** The node the branch forks after; null for the root branch. */
  forkNodeId: Id | null;
  reason: BranchReason;
  /** Topics that characterise the branch; used to return to it (debranching). */
  topics: string[];
  /** A short human title, e.g. "Dinosaurs" or "The storm last night"; the AI names it, the rules fall back to topics. */
  title?: string;
  /**
   * Set when the talk left this branch (new branch or return elsewhere): the branch is folded to its topics
   * and a 1-2 sentence summary, and the agent remembers only that. The nodes stay for the guardian.
   * Coming back to the branch keeps the summary and adds new nodes after it.
   */
  compacted?: BranchCompaction;
  /** The analyst's stable topic key: the same key means the same topic, so the talk returns to this branch. */
  key?: string;
  createdAt: number;
}

/**
 * Option 1 (operator's choice): the kid's own ElevenLabs voice agent, opened in the browser as a second,
 * text-only session with the analyst prompt, labels each kid message. The server never calls an AI: it builds
 * the analyst's input, validates the labels it gets back, and maps topic keys to branches. Rules are the fallback.
 */
export interface TopicLabel {
  /** The node this labels; "new" for the message being posted. */
  id: string;
  /** Short stable key, e.g. "weather-madrid"; reused exactly while the kid stays on (or comes back to) that topic. */
  topic: string;
  /** 2-5 words in the kid's language, e.g. "Погода в Мадриде". */
  title: string;
  topics: string[];
  sentiment: Sentiment;
  /** Same topic, but the mood swung hard: opens a sentiment-shift branch. */
  moodShift: boolean;
  /** One short sentence for the parent, set when the topic changed. */
  why: string;
  important: boolean;
  /** The kid asked to forget these topics; [] = "forget that" (the previous kid message); null = no request. */
  forget: string[] | null;
}

/** What the browser needs to run the analyst: the session prompt (fixed per session) and the user message(s). */
export interface AnalystInputResponse {
  prompt: string;
  /** One user message per batch; the live path always has one. Each reply is a JSON object {"labels": TopicLabel[]}. */
  batches: string[];
}

export interface BranchCompaction {
  summary: string;
  topics: string[];
  /** Live nodes folded into the summary. */
  nodeIds: Id[];
  at: number;
}

export type Target = { type: "node"; nodeId: Id } | { type: "branch"; branchId: Id };
/** What a kid can forget: the kid page offers topics only; node and branch stay for completeness. */
export type ForgetTarget = Target | { type: "topic"; topic: string };

export interface DeletionMark {
  id: Id;
  target: Target;
  /** R4.3: deleting it derives a sub-instruction for the kid. */
  repeatable: boolean;
  at: number;
}

export type PinReason = "recent" | "strong-sentiment" | "repeated" | "profile";

export interface PinnedTopic {
  topic: string;
  reason: PinReason;
  lastSeenAt: number;
}

export interface Summary {
  /** A few sentences covering the folded (older) nodes; "" when nothing is folded. */
  text: string;
  /** Never dropped by compression; removed only when every node carrying it is deleted or forgotten. */
  pinned: PinnedTopic[];
  /** Ids of nodes folded into text; the rest are kept verbatim. */
  foldedNodeIds: Id[];
  updatedAt: number;
}

export interface Conversation {
  id: Id;
  kidId: Id;
  /** One conversation per kid and device (R2). */
  deviceId: string;
  nodes: ConversationNode[];
  branches: Branch[];
  currentBranchId: Id;
  marks: DeletionMark[];
  summary: Summary;
  createdAt: number;
  updatedAt: number;
}

/** What the analysis decides for one utterance. */
export type BranchDecision =
  | { kind: "continue" }
  | { kind: "new-branch"; reason: "topic-shift" | "sentiment-shift" }
  /** Debranching: the talk came back to an earlier branch. */
  | { kind: "return"; branchId: Id };

export interface Analysis {
  sentiment: Sentiment;
  topics: string[];
  important: boolean;
  decision: BranchDecision;
  /** Optional, from the AI: the new branch's title and one sentence on why the talk moved. */
  branchTitle?: string;
  why?: string;
  /** From the AI: the kid asked to forget these topics; [] = "forget that" (the previous kid utterance). */
  forget?: string[] | null;
  analyzedBy?: AnalyzedBy;
}

export interface AnalysisContext {
  conversation: Conversation;
  kid: Kid;
}

export interface CompressOptions {
  /** Live (not forgotten) nodes past this count are folded. Default 12. */
  threshold?: number;
  /** The most recent live nodes always kept verbatim. Default 6. */
  keepRecent?: number;
}

// ---------- processing: what S1 calls in S2 (exact files and exports) ----------
// server/processing/analyze.ts
//   export function analyzeUtterance(text: string, ctx: AnalysisContext): Analysis
// server/processing/compress.ts
//   export function compress(conv: Conversation, kid: Kid, now: number, opts?: CompressOptions): Summary
// server/processing/tree.ts
//   export function newConversation(kidId: Id, deviceId: string, now: number, ids: IdGen): Conversation
//   export function appendUtterance(conv: Conversation, kid: Kid, input: { speaker: Speaker; text: string; at: number }, ids: IdGen): ConversationNode
//     (mutates conv: analyses, branches or returns, appends the node, recompresses the summary)
//   export function markForDeletion(conv: Conversation, target: Target, repeatable: boolean, now: number, ids: IdGen): DeletionMark   (throws NotFoundError)
//   export function unmark(conv: Conversation, markId: Id): void   (throws NotFoundError)
//   export function deleteMarked(conv: Conversation, kid: Kid, now: number): { deleted: ConversationNode[]; repeatableDeleted: ConversationNode[] }
//     (node target: the node goes, its children re-parent to its parent; branch target: the branch, its nodes and its descendant branches go; recompresses)
//   export function forget(conv: Conversation, kid: Kid, target: ForgetTarget, now: number): ConversationNode[]
//     (R4.2.1; sets forgottenByKid, recompresses; a topic target forgets every live node carrying the topic; throws NotFoundError)
//   appendUtterance also handles a spoken forget request: a kid utterance such as "let's forget about storms" sets
//     node.forgetRequest to the topics, forgets every live node carrying them, forgets the request node itself and the
//     agent reply that follows it (so the topic does not come straight back), and never creates a sub-instruction.
//   export function kidView(conv: Conversation): KidConversationView
//   export class NotFoundError extends Error {}
// server/processing/instructions.ts
//   export function buildKidInstructions(kid: Kid, conv: Conversation | null): string
//   export function deriveSubInstruction(deleted: ConversationNode[], now: number, ids: IdGen): SubInstruction

// ---------- HTTP API (server/app.ts) ----------

export interface ApiError {
  error:
    | "bad-request"
    | "bad-age"
    | "unauthorized"
    | "bad-password"
    | "device-changed"
    | "no-password"
    | "not-found"
    | "email-taken";
  message?: string;
}

export interface ParentView {
  id: Id;
  email: string;
}

export interface KidView {
  id: Id;
  profile: KidProfile;
  linkToken: string;
  hasPassword: boolean;
  subInstructions: SubInstruction[];
  createdAt: number;
}

export interface KidConversationView {
  id: Id;
  /** Not forgotten, in time order. */
  nodes: Array<Pick<ConversationNode, "id" | "speaker" | "text" | "at" | "branchId">>;
  branches: Array<Pick<Branch, "id" | "parentBranchId" | "topics">>;
  /**
   * What the kid page lists to forget: one row per TOPIC (branch key), most recent first, shown by its title.
   * `topic` is what POST /api/kid/forget {type:"topic"} takes: a branch key forgets every live node of the
   * branches with that key; a plain keyword (rules data) still forgets the nodes carrying it.
   */
  topics: Array<{ topic: string; title: string; lastSeenAt: number }>;
}

// Parent (authorization: Bearer <token>)
export interface SignupRequest { email: string; password: string }
export interface AuthResponse { token: string; parent: ParentView }
export interface CreateKidRequest { profile: KidProfile; linkPassword?: string }
export interface UpdateProfileRequest { profile: KidProfile }
export interface KidResponse { kid: KidView }
export interface KidsResponse { kids: KidView[] }
export interface SetPasswordRequest { password: string }
export interface ConversationsResponse { conversations: Conversation[] }
export interface MarkRequest { conversationId: Id; target: Target; repeatable: boolean }
export interface ConversationResponse { conversation: Conversation }
export interface DeleteMarkedRequest { conversationId: Id }
export interface DeleteMarkedResponse {
  conversation: Conversation;
  deletedNodeIds: Id[];
  subInstructionsAdded: SubInstruction[];
}
export interface InstructionsResponse { instructions: string }

// Kid (x-kid-session: <token>, x-device: JSON DeviceAttributes)
export interface LinkInfoResponse { kidName: string; hasPassword: boolean; kidLanguage?: KidLanguage }
export interface KidSessionRequest { linkToken: string; password: string; device: DeviceAttributes }
export interface KidSessionResponse { sessionToken: string; kid: { name: string; age: number } }
export interface MessageRequest {
  speaker: Speaker;
  text: string;
  at?: number;
  /** Kid messages: the analyst's raw JSON reply for this message; the server validates it. */
  analystReply?: string;
  /** Kid messages: why the analyst did not answer (session refused, timeout...), shown to the parent. */
  analystError?: string;
}
export interface AnalystInputRequest { text: string }
export interface ReanalyzeRequest {
  conversationId: Id;
  /** The analyst's raw JSON replies, one per batch from AnalystInputResponse, in order. */
  analystReplies?: string[];
  analystError?: string;
}
/** How many kid messages the AI analysed in a reanalyze run, and the first failure reason. */
export interface AiRunStats { used: number; total: number; error?: string }
export interface ReanalyzeResponse { conversation: Conversation; ai: AiRunStats }
export interface MessageResponse {
  node: Pick<ConversationNode, "id" | "speaker" | "text" | "at" | "branchId">;
  conversationId: Id;
  /** Set when the utterance was a spoken forget request: the topics now forgotten. */
  forgot?: string[];
  /** Kid utterances only: whether the AI analysed it, and why not. */
  ai?: { used: boolean; error?: string };
}
export interface KidConversationResponse { conversation: KidConversationView }
export interface ForgetRequest { target: ForgetTarget }

/**
 * Routes. Default port 8790 (env KIDS_PORT); store file server/data/store.json (env KIDS_DATA).
 * CORS: http://localhost:5173, http://localhost:4173, https://unimatch-hiring.github.io;
 * headers authorization, content-type, x-kid-session, x-device; methods GET POST PUT DELETE OPTIONS.
 *
 * POST   /api/parents/signup            SignupRequest        -> AuthResponse          400, 409 email-taken
 * POST   /api/parents/signin            SignupRequest        -> AuthResponse          401 unauthorized
 * GET    /api/parents/me                (parent)             -> { parent: ParentView }
 * POST   /api/kids                      (parent) CreateKidRequest -> KidResponse      400, 400 bad-age
 * GET    /api/kids                      (parent)             -> KidsResponse
 * PUT    /api/kids/:kidId/password      (parent) SetPasswordRequest -> KidResponse
 * PUT    /api/kids/:kidId/profile       (parent) UpdateProfileRequest -> KidResponse   (edit "about the kid"; age still 6..12)
 * POST   /api/kid/analyst-input         (kid)    AnalystInputRequest -> AnalystInputResponse   (live: one batch for the new message)
 * POST   /api/kids/:kidId/analyst-input (parent) { conversationId } -> AnalystInputResponse      (re-analyse: kid messages in batches of <= 6)
 * POST   /api/kids/:kidId/reanalyze     (parent) ReanalyzeRequest -> ReanalyzeResponse
 *        (replays every node through the analysis to rebuild branches, titles and compactions, with the analyst's
 *         labels by node id and the rules for the rest; keeps node ids, text, forgottenByKid and forgetRequest;
 *         drops marks that no longer resolve)
 * GET    /api/kids/:kidId/conversations (parent)             -> ConversationsResponse (forgotten nodes included, flagged)
 * POST   /api/kids/:kidId/marks         (parent) MarkRequest -> ConversationResponse
 * DELETE /api/kids/:kidId/marks/:markId?conversationId=..   (parent) -> ConversationResponse
 * POST   /api/kids/:kidId/delete-marked (parent) DeleteMarkedRequest -> DeleteMarkedResponse
 * GET    /api/kids/:kidId/instructions  (parent)             -> InstructionsResponse  (what the next session of any device gets)
 *
 * GET    /api/kid/link/:linkToken       (none)               -> LinkInfoResponse      404
 * POST   /api/kid/session               KidSessionRequest    -> KidSessionResponse    401 bad-password, 409 no-password
 * GET    /api/kid/instructions          (kid)                -> InstructionsResponse
 * POST   /api/kid/messages              (kid) MessageRequest -> MessageResponse
 * GET    /api/kid/conversation          (kid)                -> KidConversationResponse
 * POST   /api/kid/forget                (kid) ForgetRequest  -> KidConversationResponse
 *
 * Every kid route: 401 unauthorized when the session is unknown or expired; 401 device-changed
 * when the device id computed from x-device and the caller's IP differs from the session's.
 * The kid's conversation is the one for (kidId, session deviceId), created on first use.
 */
export const API_PREFIX = "/api";
export const DEFAULT_PORT = 8790;
