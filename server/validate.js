/** An answer the caller may read: `detail` names the field and the rule, never the value. */
export class Problem extends Error {
  constructor(status, detail, headers = {}) {
    super(detail);
    this.status = status;
    this.detail = detail;
    this.headers = headers;
  }
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const MAX_TEXT = 4000;
const CLOCK_SLACK_MS = 5000;

function fields(body, names) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) throw new Problem(400, "The body must be an object.");
  if (Object.keys(body).some((key) => !names.includes(key))) {
    throw new Problem(400, `Unknown field. Allowed: ${names.join(", ")}.`);
  }
}
const must = (ok, detail) => {
  if (!ok) throw new Problem(400, detail);
};
const whole = (value, max) => Number.isSafeInteger(value) && value >= 0 && value <= max;

export function parseLine(body, now = Date.now()) {
  fields(body, ["id", "conversationId", "seq", "speaker", "kind", "text", "rev", "at"]);
  const { id, conversationId, seq, speaker, kind, text, rev, at } = body;
  must(typeof id === "string" && UUID.test(id), "id must be a lower-case UUID.");
  must(typeof conversationId === "string" && UUID.test(conversationId), "conversationId must be a lower-case UUID.");
  must(whole(seq, 1_000_000), "seq must be a whole number from 0 to 1000000.");
  must(speaker === "child" || speaker === "agent", "speaker must be child or agent.");
  must(kind === "speech" || (kind === "unrecognised" && speaker === "child"), "kind must be speech, or unrecognised for the child.");
  must(typeof text === "string" && text.length <= MAX_TEXT, `text must be a string of at most ${MAX_TEXT} characters.`);
  must(kind === "speech" ? text.trim() !== "" : text === "", "text must be non-empty for speech and empty for unrecognised.");
  must(whole(rev, speaker === "agent" ? 1_000_000 : 0), "rev must be a whole number, and 0 for the child.");
  must(whole(at, now + CLOCK_SLACK_MS), "at must be a time in epoch milliseconds, not in the future.");
  return { id, conversationId, seq, speaker, kind, text, rev, at };
}

export function parseStatus(body) {
  fields(body, ["status"]);
  must(body.status === "open" || body.status === "false_alarm", "status must be open or false_alarm.");
  return body.status;
}

export const toCursor = ({ createdAt, id }) => `${createdAt}_${id}`;

export function parseCursor(params, max) {
  must([...params.keys()].every((key) => key === "cursor" || key === "limit"), "Unknown parameter. Allowed: cursor, limit.");
  const limit = params.get("limit") ?? String(max);
  must(/^\d{1,3}$/.test(limit) && Number(limit) >= 1 && Number(limit) <= max, `limit must be from 1 to ${max}.`);
  const cursor = params.get("cursor");
  if (cursor === null) return { limit: Number(limit), before: null };
  const [createdAt, id] = /^\d{1,15}_/.test(cursor) ? cursor.split("_") : [];
  must(id !== undefined && UUID.test(id), "cursor is not valid.");
  return { limit: Number(limit), before: { createdAt: Number(createdAt), id } };
}
