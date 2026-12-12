import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  AiRunStats,
  AnalystInputResponse,
  Conversation,
  MessageResponse,
  ForgetTarget,
  Id,
  IdGen,
  Kid,
  KidProfile,
  KidView,
  LinkInfoResponse,
  Parent,
  ParentView,
  SentimentInfo,
  Speaker,
  SubInstruction,
  Target,
  TopicLabel,
} from "./contract.ts";
import { API_PREFIX } from "./contract.ts";
import type { Data, Store } from "./store.ts";
import { hashPassword, newToken, sha256Hex, verifyPassword } from "./identity.ts";
import { clientIp, deviceId } from "./fingerprint.ts";
import { HttpError, applyCors, handlePreflight, readJson, sendError, sendJson } from "./http.ts";
import {
  NotFoundError,
  appendUtterance,
  deleteMarked,
  describeNode,
  forget,
  kidView,
  markForDeletion,
  newConversation,
  unmark,
} from "./processing/tree.ts";
import { buildKidInstructions, deriveSubInstruction } from "./processing/instructions.ts";
import { compress } from "./processing/compress.ts";
import { reanalyzeConversation, reanalyzeSummary } from "./processing/reanalyze.ts";
import { analystPrompt, buildBatchInputs, buildLiveInput, kidBatches, parseLabels } from "./processing/analyst.ts";

export const PARENT_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const KID_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const MIN_AGE = 6;
export const MAX_AGE = 12;
export const MIN_PARENT_PASSWORD = 4;
export const MIN_LINK_PASSWORD = 4;

export interface AppDeps {
  store: Store;
  now: () => number;
  ids: IdGen;
  /** One line per kid message on how it was analysed. */
  log?: (line: string) => void;
}

interface Ctx {
  req: IncomingMessage;
  params: Record<string, string>;
  query: URLSearchParams;
  body: unknown;
  data: Data;
  now: number;
  ids: IdGen;
  /** Set when the handler changed data; non-GET routes start dirty. */
  dirty: boolean;
}

interface Route {
  method: string;
  parts: string[];
  handle: (ctx: Ctx) => unknown;
}

// ---------- validation ----------

function bad(message: string): HttpError {
  return new HttpError(400, { error: "bad-request", message });
}

function unauthorized(message = "sign in again"): HttpError {
  return new HttpError(401, { error: "unauthorized", message });
}

function notFound(message: string): HttpError {
  return new HttpError(404, { error: "not-found", message });
}

function obj(value: unknown, field = "body"): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw bad(`${field} must be an object`);
  return value as Record<string, unknown>;
}

function str(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) throw bad(`${field} is required`);
  return value.trim();
}

function password(value: unknown, field: string, min: number): string {
  if (typeof value !== "string" || value.length < min) throw bad(`${field} needs at least ${min} characters`);
  return value;
}

function strList(value: unknown, field: string): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) throw bad(`${field} must be a list of strings`);
  return (value as string[]).map((v) => v.trim()).filter(Boolean);
}

function parseProfile(value: unknown): KidProfile {
  const p = obj(value, "profile");
  const name = str(p.name, "profile.name");
  const age = p.age;
  if (typeof age !== "number" || !Number.isInteger(age) || age < MIN_AGE || age > MAX_AGE) {
    throw new HttpError(400, { error: "bad-age", message: `age must be a whole number from ${MIN_AGE} to ${MAX_AGE}` });
  }
  const s = p.sentiment === undefined ? {} : obj(p.sentiment, "profile.sentiment");
  const sentiment: SentimentInfo = {
    likes: strList(s.likes, "sentiment.likes"),
    dislikes: strList(s.dislikes, "sentiment.dislikes"),
    sensitiveTopics: strList(s.sensitiveTopics, "sentiment.sensitiveTopics"),
  };
  if (typeof s.moodNotes === "string" && s.moodNotes.trim()) sentiment.moodNotes = s.moodNotes.trim();
  const profile: KidProfile = { name, age, sentiment };
  if (p.language !== undefined && p.language !== null) {
    if (p.language !== "en" && p.language !== "ru") throw bad('profile.language must be "en" or "ru"');
    profile.language = p.language;
  }
  if (typeof p.notes === "string" && p.notes.trim()) profile.notes = p.notes.trim();
  return profile;
}

function parseTarget(value: unknown): Target {
  const t = obj(value, "target");
  if (t.type === "node" && typeof t.nodeId === "string" && t.nodeId) return { type: "node", nodeId: t.nodeId };
  if (t.type === "branch" && typeof t.branchId === "string" && t.branchId) return { type: "branch", branchId: t.branchId };
  throw bad('target must be { type: "node", nodeId } or { type: "branch", branchId }');
}

function parseForgetTarget(value: unknown): ForgetTarget {
  const t = obj(value, "target");
  if (t.type !== "topic") return parseTarget(t);
  if (typeof t.topic !== "string" || !t.topic.trim()) throw bad('target must be { type: "topic", topic } with a non-empty topic');
  return { type: "topic", topic: t.topic.trim() };
}

function parseSpeaker(value: unknown): Speaker {
  if (value === "kid" || value === "agent") return value;
  throw bad('speaker must be "kid" or "agent"');
}

function header(req: IncomingMessage, name: string): string | undefined {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
}

/** The x-device header is JSON; URI-encoded JSON is accepted too, since headers cannot carry non-Latin-1 text. */
function parseDeviceHeader(raw: string | undefined): unknown {
  if (!raw) return null;
  for (const candidate of [raw, safeDecode(raw)]) {
    try {
      return JSON.parse(candidate);
    } catch {
      // try the next form
    }
  }
  return null;
}

function safeDecode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

// ---------- views ----------

function parentView(p: Parent): ParentView {
  return { id: p.id, email: p.email };
}

function toKidView(k: Kid): KidView {
  return {
    id: k.id,
    profile: k.profile,
    linkToken: k.linkToken,
    hasPassword: k.linkPasswordHash !== null,
    subInstructions: k.subInstructions,
    createdAt: k.createdAt,
  };
}

// ---------- sessions and auth ----------

function openParentSession(ctx: Ctx, parentId: Id): string {
  const token = newToken();
  ctx.data.parentSessions = ctx.data.parentSessions.filter((s) => s.expiresAt > ctx.now);
  ctx.data.parentSessions.push({ tokenHash: sha256Hex(token), parentId, createdAt: ctx.now, expiresAt: ctx.now + PARENT_SESSION_TTL_MS });
  return token;
}

function requireParent(ctx: Ctx): Parent {
  const m = /^Bearer\s+(\S+)$/i.exec(header(ctx.req, "authorization")?.trim() ?? "");
  if (!m) throw unauthorized();
  const tokenHash = sha256Hex(m[1]);
  const session = ctx.data.parentSessions.find((s) => s.tokenHash === tokenHash && s.expiresAt > ctx.now);
  const parent = session && ctx.data.parents.find((p) => p.id === session.parentId);
  if (!parent) throw unauthorized();
  return parent;
}

/** Only the parent's own kids exist for them: anyone else's kid is 404, not 403. */
function ownKid(ctx: Ctx, parent: Parent): Kid {
  const kid = ctx.data.kids.find((k) => k.id === ctx.params.kidId && k.parentId === parent.id);
  if (!kid) throw notFound("no such kid");
  return kid;
}

function kidConversation(ctx: Ctx, kid: Kid, id: unknown): Conversation {
  const conv = ctx.data.conversations.find((c) => c.id === id && c.kidId === kid.id);
  if (!conv) throw notFound("no such conversation");
  return conv;
}

function latestConversation(data: Data, kidId: Id): Conversation | null {
  let latest: Conversation | null = null;
  for (const c of data.conversations) {
    if (c.kidId === kidId && (!latest || c.updatedAt > latest.updatedAt)) latest = c;
  }
  return latest;
}

function requireKid(ctx: Ctx): { kid: Kid; deviceId: string } {
  const token = header(ctx.req, "x-kid-session");
  if (!token) throw unauthorized("enter the password again");
  const tokenHash = sha256Hex(token);
  const session = ctx.data.kidSessions.find((s) => s.tokenHash === tokenHash && s.expiresAt > ctx.now);
  const kid = session && ctx.data.kids.find((k) => k.id === session.kidId);
  if (!session || !kid) throw unauthorized("enter the password again");
  const current = deviceId(parseDeviceHeader(header(ctx.req, "x-device")), clientIp(ctx.req));
  if (current !== session.deviceId) {
    throw new HttpError(401, { error: "device-changed", message: "this device looks different; enter the password again" });
  }
  return { kid, deviceId: session.deviceId };
}

function deviceConversation(ctx: Ctx, kid: Kid, device: string, create: boolean): Conversation | null {
  const found = ctx.data.conversations.find((c) => c.kidId === kid.id && c.deviceId === device);
  if (found || !create) return found ?? null;
  const conv = newConversation(kid.id, device, ctx.now, ctx.ids);
  ctx.data.conversations.push(conv);
  ctx.dirty = true;
  return conv;
}

function pickNode(n: Conversation["nodes"][number]) {
  return { id: n.id, speaker: n.speaker, text: n.text, at: n.at, branchId: n.branchId };
}

// ---------- routes ----------

function messageInput(ctx: Ctx): { speaker: Speaker; text: string; at: number } {
  const body = obj(ctx.body);
  const speaker = parseSpeaker(body.speaker);
  const text = str(body.text, "text");
  const at = typeof body.at === "number" && Number.isFinite(body.at) ? body.at : ctx.now;
  return { speaker, text, at };
}

/** The analyst's reply for a kid message, checked; null with the reason when the rules have to decide. */
function liveLabel(body: Record<string, unknown>): { label: TopicLabel | null; error?: string } {
  if (typeof body.analystReply === "string" && body.analystReply.trim()) {
    const parsed = parseLabels(body.analystReply, ["new"]);
    if ("labels" in parsed) return { label: parsed.labels[0] };
    return { label: null, error: `the voice agent's answer was unusable (${parsed.error})` };
  }
  if (typeof body.analystError === "string" && body.analystError.trim()) return { label: null, error: body.analystError.trim().slice(0, 200) };
  return { label: null, error: "the page sent no analyst answer" };
}

function routes(deps: AppDeps): Route[] {
  const r = (method: string, path: string, handle: (ctx: Ctx) => unknown): Route => ({
    method,
    parts: `${API_PREFIX}${path}`.split("/").filter(Boolean),
    handle,
  });
  const log = deps.log ?? (() => {});

  return [
    r("POST", "/parents/signup", (ctx) => {
      const body = obj(ctx.body);
      const email = str(body.email, "email").toLowerCase();
      const pw = password(body.password, "password", MIN_PARENT_PASSWORD);
      if (ctx.data.parents.some((p) => p.email === email)) {
        throw new HttpError(409, { error: "email-taken", message: "that email already has an account" });
      }
      const parent: Parent = { id: ctx.ids(), email, passwordHash: hashPassword(pw), createdAt: ctx.now };
      ctx.data.parents.push(parent);
      return { token: openParentSession(ctx, parent.id), parent: parentView(parent) };
    }),

    r("POST", "/parents/signin", (ctx) => {
      const body = obj(ctx.body);
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      const pw = typeof body.password === "string" ? body.password : "";
      const parent = ctx.data.parents.find((p) => p.email === email);
      if (!parent || !verifyPassword(pw, parent.passwordHash)) throw unauthorized("wrong email or password");
      return { token: openParentSession(ctx, parent.id), parent: parentView(parent) };
    }),

    r("GET", "/parents/me", (ctx) => ({ parent: parentView(requireParent(ctx)) })),

    r("POST", "/kids", (ctx) => {
      const parent = requireParent(ctx);
      const body = obj(ctx.body);
      const profile = parseProfile(body.profile);
      const linkPassword = body.linkPassword === undefined ? null : password(body.linkPassword, "linkPassword", MIN_LINK_PASSWORD);
      const kid: Kid = {
        id: ctx.ids(),
        parentId: parent.id,
        profile,
        linkToken: newToken(),
        linkPasswordHash: linkPassword === null ? null : hashPassword(linkPassword),
        subInstructions: [],
        createdAt: ctx.now,
      };
      ctx.data.kids.push(kid);
      return { kid: toKidView(kid) };
    }),

    r("GET", "/kids", (ctx) => {
      const parent = requireParent(ctx);
      return { kids: ctx.data.kids.filter((k) => k.parentId === parent.id).map(toKidView) };
    }),

    r("PUT", "/kids/:kidId/password", (ctx) => {
      const kid = ownKid(ctx, requireParent(ctx));
      kid.linkPasswordHash = hashPassword(password(obj(ctx.body).password, "password", MIN_LINK_PASSWORD));
      // A new password signs out every device that used the old one.
      ctx.data.kidSessions = ctx.data.kidSessions.filter((s) => s.kidId !== kid.id);
      return { kid: toKidView(kid) };
    }),

    r("PUT", "/kids/:kidId/profile", (ctx) => {
      const kid = ownKid(ctx, requireParent(ctx));
      kid.profile = parseProfile(obj(ctx.body).profile);
      return { kid: toKidView(kid) };
    }),

    r("GET", "/kids/:kidId/conversations", (ctx) => {
      const kid = ownKid(ctx, requireParent(ctx));
      const conversations = ctx.data.conversations
        .filter((c) => c.kidId === kid.id)
        .sort((a, b) => b.updatedAt - a.updatedAt);
      return { conversations };
    }),

    r("POST", "/kids/:kidId/marks", (ctx) => {
      const kid = ownKid(ctx, requireParent(ctx));
      const body = obj(ctx.body);
      const conv = kidConversation(ctx, kid, body.conversationId);
      markForDeletion(conv, parseTarget(body.target), body.repeatable === true, ctx.now, ctx.ids);
      return { conversation: conv };
    }),

    r("DELETE", "/kids/:kidId/marks/:markId", (ctx) => {
      const kid = ownKid(ctx, requireParent(ctx));
      const markId = ctx.params.markId;
      const conversationId = ctx.query.get("conversationId");
      // Without conversationId, look the mark up across the kid's conversations.
      const conv = conversationId
        ? kidConversation(ctx, kid, conversationId)
        : ctx.data.conversations.find((c) => c.kidId === kid.id && c.marks.some((m) => m.id === markId));
      if (!conv) throw notFound("no such mark");
      unmark(conv, markId);
      return { conversation: conv };
    }),

    r("POST", "/kids/:kidId/delete-marked", (ctx) => {
      const kid = ownKid(ctx, requireParent(ctx));
      const conv = kidConversation(ctx, kid, obj(ctx.body).conversationId);
      const { deleted, repeatableDeleted } = deleteMarked(conv, kid, ctx.now);
      const subInstructionsAdded: SubInstruction[] = [];
      if (repeatableDeleted.length > 0) {
        const sub = deriveSubInstruction(repeatableDeleted, ctx.now, ctx.ids);
        kid.subInstructions.push(sub);
        subInstructionsAdded.push(sub);
      }
      return { conversation: conv, deletedNodeIds: deleted.map((n) => n.id), subInstructionsAdded };
    }),

    r("POST", "/kids/:kidId/analyst-input", (ctx): AnalystInputResponse => {
      const kid = ownKid(ctx, requireParent(ctx));
      const conv = kidConversation(ctx, kid, obj(ctx.body).conversationId);
      ctx.dirty = false;
      return { prompt: analystPrompt(kid.profile.language), batches: buildBatchInputs(conv, kid) };
    }),

    r("POST", "/kids/:kidId/reanalyze", (ctx) => {
      const kid = ownKid(ctx, requireParent(ctx));
      const body = obj(ctx.body);
      const stored = kidConversation(ctx, kid, body.conversationId);
      const replies: unknown = body.analystReplies === undefined ? [] : body.analystReplies;
      if (!Array.isArray(replies) || replies.some((x) => typeof x !== "string")) throw bad("analystReplies must be a list of strings");
      // The same batches the analyst was given: each reply must label exactly its batch's kid messages.
      const batches = kidBatches(stored);
      const labels = new Map<Id, TopicLabel>();
      let aiError = typeof body.analystError === "string" && body.analystError.trim() ? body.analystError.trim().slice(0, 200) : undefined;
      for (const [i, batch] of batches.entries()) {
        if (i >= replies.length) {
          aiError ??= `the voice agent answered ${replies.length} of ${batches.length} batches`;
          break;
        }
        const parsed = parseLabels(replies[i], batch.map((n) => n.id));
        if ("error" in parsed) aiError ??= `batch ${i + 1}: the voice agent's answer was unusable (${parsed.error})`;
        else for (const l of parsed.labels) labels.set(l.id, l);
      }
      const result = reanalyzeConversation(stored, kid, { labels, aiError, ids: ctx.ids, log });
      ctx.data.conversations = ctx.data.conversations.map((c) => (c.id === stored.id ? result.conversation : c));
      log(`reanalyze: ${reanalyzeSummary(result)}`);
      const ai: AiRunStats = { used: result.aiMessages, total: result.kidMessages };
      if (result.aiError) ai.error = result.aiError;
      return { conversation: result.conversation, ai };
    }),

    r("GET", "/kids/:kidId/instructions", (ctx) => {
      const kid = ownKid(ctx, requireParent(ctx));
      return { instructions: buildKidInstructions(kid, latestConversation(ctx.data, kid.id)) };
    }),

    r("GET", "/kid/link/:linkToken", (ctx) => {
      const kid = ctx.data.kids.find((k) => k.linkToken === ctx.params.linkToken);
      if (!kid) throw notFound("no such link");
      const info: LinkInfoResponse = { kidName: kid.profile.name, hasPassword: kid.linkPasswordHash !== null };
      if (kid.profile.language) info.kidLanguage = kid.profile.language;
      return info;
    }),

    r("POST", "/kid/session", (ctx) => {
      const body = obj(ctx.body);
      const linkToken = str(body.linkToken, "linkToken");
      const device = obj(body.device, "device");
      const kid = ctx.data.kids.find((k) => k.linkToken === linkToken);
      if (!kid) throw notFound("no such link");
      if (kid.linkPasswordHash === null) {
        throw new HttpError(409, { error: "no-password", message: "ask your grown-up to set a password first" });
      }
      if (typeof body.password !== "string" || !verifyPassword(body.password, kid.linkPasswordHash)) {
        throw new HttpError(401, { error: "bad-password", message: "that password is not right" });
      }
      const sessionToken = newToken();
      ctx.data.kidSessions = ctx.data.kidSessions.filter((s) => s.expiresAt > ctx.now);
      ctx.data.kidSessions.push({
        tokenHash: sha256Hex(sessionToken),
        kidId: kid.id,
        deviceId: deviceId(device, clientIp(ctx.req)),
        createdAt: ctx.now,
        expiresAt: ctx.now + KID_SESSION_TTL_MS,
      });
      return { sessionToken, kid: { name: kid.profile.name, age: kid.profile.age } };
    }),

    r("GET", "/kid/instructions", (ctx) => {
      const { kid, deviceId: device } = requireKid(ctx);
      return { instructions: buildKidInstructions(kid, deviceConversation(ctx, kid, device, false)) };
    }),

    r("POST", "/kid/analyst-input", (ctx): AnalystInputResponse => {
      const { kid, deviceId: device } = requireKid(ctx);
      const text = str(obj(ctx.body).text, "text");
      // Read-only: a first message builds its input against an empty conversation that is not stored.
      const conv = deviceConversation(ctx, kid, device, false) ?? newConversation(kid.id, device, ctx.now, () => "new");
      ctx.dirty = false;
      return { prompt: analystPrompt(kid.profile.language), batches: [buildLiveInput(conv, kid, text)] };
    }),

    r("POST", "/kid/messages", (ctx) => {
      const { kid, deviceId: device } = requireKid(ctx);
      const input = messageInput(ctx);
      // Agent replies never branch: the agent follows the child's lead.
      const live = input.speaker === "kid" ? liveLabel(obj(ctx.body)) : null;
      const conv = deviceConversation(ctx, kid, device, true) as Conversation;
      const node = appendUtterance(conv, kid, input, ctx.ids, live?.label ?? null);
      if (live) log(`analysis ${live.label ? `ai [${live.label.topic}]` : `rules (${live.error})`} → ${describeNode(conv, node)}`);
      // A spoken forget request: forgetRequest holds the topics now forgotten (for "forget that", the previous utterance's).
      const res: MessageResponse = { node: pickNode(node), conversationId: conv.id };
      if (node.forgetRequest !== undefined) res.forgot = node.forgetRequest;
      if (live) res.ai = live.label ? { used: true } : { used: false, error: live.error };
      return res;
    }),

    r("GET", "/kid/conversation", (ctx) => {
      const { kid, deviceId: device } = requireKid(ctx);
      return { conversation: kidView(deviceConversation(ctx, kid, device, true) as Conversation) };
    }),

    r("POST", "/kid/forget", (ctx) => {
      const { kid, deviceId: device } = requireKid(ctx);
      const target = parseForgetTarget(obj(ctx.body).target);
      const conv = deviceConversation(ctx, kid, device, true) as Conversation;
      // A kid's forget never derives a sub-instruction (AC8); only the guardian's repeatable delete does.
      forget(conv, kid, target, ctx.now);
      return { conversation: kidView(conv) };
    }),
  ];
}

function match(table: Route[], method: string, pathname: string): { route: Route; params: Record<string, string> } | null {
  const parts = pathname.split("/").filter(Boolean);
  for (const route of table) {
    if (route.method !== method || route.parts.length !== parts.length) continue;
    const params: Record<string, string> = {};
    let ok = true;
    for (let i = 0; i < parts.length && ok; i++) {
      const pattern = route.parts[i];
      if (pattern.startsWith(":")) {
        try {
          params[pattern.slice(1)] = decodeURIComponent(parts[i]);
        } catch {
          ok = false;
        }
      } else {
        ok = pattern === parts[i];
      }
    }
    if (ok) return { route, params };
  }
  return null;
}

export function createApp(deps: AppDeps): (req: IncomingMessage, res: ServerResponse) => void {
  const table = routes(deps);

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    applyCors(req, res);
    if (handlePreflight(req, res)) return;
    const method = req.method ?? "GET";
    const url = new URL(req.url ?? "/", "http://localhost");
    const found = match(table, method, url.pathname);
    if (!found) return sendError(res, 404, { error: "not-found", message: `no route for ${method} ${url.pathname}` });
    try {
      const body = method === "POST" || method === "PUT" ? await readJson(req) : undefined;
      // From the read to write() nothing awaits, so concurrent requests cannot interleave and lose updates.
      const data = deps.store.read();
      const ctx: Ctx = { req, params: found.params, query: url.searchParams, body, data, now: deps.now(), ids: deps.ids, dirty: method !== "GET" };
      const result = found.route.handle(ctx);
      if (ctx.dirty) deps.store.write(data);
      sendJson(res, 200, result);
    } catch (err) {
      if (err instanceof HttpError) return sendError(res, err.status, err.body);
      if (err instanceof NotFoundError) return sendError(res, 404, { error: "not-found", message: err.message });
      console.error(err);
      // ApiError has no server-error code; the 500 status carries the meaning.
      sendError(res, 500, { error: "bad-request", message: "internal error" });
    }
  }

  return (req, res) => {
    void handle(req, res);
  };
}
