import { guard } from "./guard.js";
import { keysIssuedBy, revokeStoredKey } from "./keys.js";

/**
 * Admin sign-in by a code sent over Slack.
 *
 * Replaces the shared password: the interviewer types their work email, the bot DMs
 * them a code, they type it. Nothing to remember, nothing to pass between
 * people, and access is revoked one person at a time.
 *
 * The allowlist lives in KV rather than an environment variable — otherwise adding
 * someone would mean a deploy, and the whole point was to stop holding commands in
 * your head.
 */

/**
 * Eight digits, not the customary six: the try cap is per code, so the guess space is what
 * keeps a script that requests code after code from getting anywhere.
 */
const CODE_DIGITS = 8;
/**
 * Long enough for a block of back-to-back 80-minute interviews; past that a new Slack code
 * is cheap, and a session lifted from a laptop is worth less the sooner it dies.
 */
export const SESSION_TTL_SECONDS = 4 * 3600;
/**
 * Bump the suffix to sign everyone out with a deploy: sessions under the old prefix are
 * never read again and KV expires them on their own.
 */
const SESSION_PREFIX = "sess3:";
/** When a person was taken off the list; sessions issued before it stay dead if they are put back. */
const REMOVED_PREFIX = "removed:";

const sessionKey = async (token) => `${SESSION_PREFIX}${await sha256(token)}`;

function parseSession(raw) {
  try {
    const session = JSON.parse(raw);
    return typeof session?.email === "string" ? session : null;
  } catch {
    return null;
  }
}

/** One answer for every failed code, so it says nothing about who is on the list. */
const BAD_CODE = "invalid or expired code";

const normalise = (email) => String(email ?? "").trim().toLowerCase();

/**
 * The only page a code belongs on. Said in every DM because a pull request preview can draw
 * a convincing copy of the sign-in form, and the code is all it would need.
 */
export const ADMIN_PAGE_URL = "https://unimatch-hiring.github.io/voice-lab/?admin";

/** Guard instances that are not an address, so no code lives there: alert throttling and list removals. */
const ALERTS_GUARD = "alerts";
const ADMINS_GUARD = "admins";

/** No 0/O or 1/I: the admin compares it by eye with the one in Slack. 32 symbols keep the bytes unbiased. */
const LABEL_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

/** A short name for a sign-in request, shown on the page and in the DM, so the admin knows which code is theirs. */
export async function requestLabel(request) {
  const hex = await sha256(request);
  return [0, 1, 2, 3].map((i) => LABEL_ALPHABET[parseInt(hex.slice(i * 2, i * 2 + 2), 16) % 32]).join("");
}

/** Per address and IP: keyed by the address alone, anyone could spend the admin's share. */
const limitKey = async (email, ip) => `${email}:${await sha256(ip)}`;

const deviceHash = async (device) => (typeof device === "string" && device ? sha256(device) : undefined);

/**
 * How logs name an address: enough to match lines for one address, without writing down
 * whatever anyone typed into the form.
 */
const emailTag = async (email) => (await sha256(email)).slice(0, 12);

export const clientIp = (req) => req.headers.get("cf-connecting-ip") ?? "unknown";

/**
 * Cloudflare's rate limiter, when one is bound. It counts per location and is permissive
 * by design, so it raises the price of guessing rather than capping it. No binding means
 * `wrangler dev` and the tests.
 */
export async function withinLimit(limiter, key) {
  if (!limiter) return true;
  const { success } = await limiter.limit({ key });
  return success;
}

export async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * A code from a cryptographic source: Math.random is predictable.
 *
 * Values above the last whole multiple of the range are redrawn rather than folded with
 * `%`, which would make the low codes measurably likelier than the high ones.
 */
function digits(count) {
  const range = 10 ** count;
  const ceiling = Math.floor(0xffffffff / range) * range;
  let n;
  do {
    [n] = crypto.getRandomValues(new Uint32Array(1));
  } while (n >= ceiling);
  return String(n % range).padStart(count, "0");
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Posts to a Slack conversation: a person's DM by their user ID, or a channel by its ID.
 *
 * By ID rather than by address: resolving an address needs `users:read.email`, and this
 * token is shared with Hermes — addressing the DM directly keeps the only scope we depend
 * on down to `chat:write`.
 */
async function slackDm(env, channel, text) {
  const r = await fetch("https://slack.com/api/chat.postMessage", {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.SLACK_BOT_TOKEN}`,
      "content-type": "application/json; charset=utf-8",
    },
    body: JSON.stringify({ channel, text }),
  });
  const sent = await r.json();
  // Undelivered looks exactly like never-requested from the outside, so the reason has to
  // land somewhere. A missing scope cost us an afternoon of silence.
  if (!sent.ok) console.error("slack dm failed", sent.error);
  return sent.ok === true;
}

/** Every admin's Slack ID, read from KV's list; only to fill the alerts guard while it is empty. */
async function listedContacts(env) {
  const { keys } = await env.KEYS.list({ prefix: "admin:" });
  const ids = await Promise.all(keys.map(({ name }) => env.KEYS.get(name)));
  return Object.fromEntries(keys.map(({ name }, i) => [name.slice("admin:".length), ids[i]]).filter(([, id]) => id));
}

/**
 * Whom to alert: the admins the alerts guard knows, read again from KV one by one. Entries
 * deleted by hand drop out, and once none is left KV's list fills the guard again, so an
 * admin written into an emptied list (worker/README.md) is alerted too.
 */
async function alertContacts(env, known) {
  const emails = Object.keys(known);
  const ids = await Promise.all(emails.map((email) => env.KEYS.get(`admin:${email}`)));
  const gone = emails.filter((_, i) => ids[i] === null);
  if (gone.length) await guard(env, ALERTS_GUARD, "dropContacts", { emails: gone });
  if (gone.length < emails.length) return ids.filter(Boolean);
  const listed = await listedContacts(env);
  await guard(env, ALERTS_GUARD, "seedContacts", { contacts: listed });
  return Object.values(listed);
}

/**
 * One alert per window across all addresses: a script working through the list would
 * otherwise send each admin one DM per address it tries. SLACK_ALERT_CHANNEL, when set,
 * takes the alert instead of every admin's DMs. The Slack IDs come from the alerts guard,
 * not a KV list: an alert anyone can trigger must not spend the list quota.
 */
async function alertAdmins(env, email, text) {
  const slot = await guard(env, ALERTS_GUARD, "alertSlot");
  if (!slot.ok) return;
  await guard(env, email, "alerted");
  if (env.SLACK_ALERT_CHANNEL) {
    await slackDm(env, env.SLACK_ALERT_CHANNEL, text);
    return;
  }
  const ids = await alertContacts(env, slot.contacts);
  await Promise.all(ids.map((id) => slackDm(env, id, text)));
}

/** Runs after the response when the runtime allows, so the caller never waits on Slack. */
async function later(ctx, work) {
  if (ctx?.waitUntil) ctx.waitUntil(work);
  else await work;
}

/**
 * Issues a code if the address is on the list.
 *
 * The response is identical either way — different answers would let anyone enumerate who
 * holds admin access, and what leaks then is not passwords but people. Identical bodies
 * are not enough on their own: awaiting Slack would make the listed address answer
 * hundreds of milliseconds slower, so the DM goes out after the response.
 */
export async function requestCode(req, env, json, ctx) {
  const body = await req.json().catch(() => ({}));
  const email = normalise(body.email);
  const ip = clientIp(req);
  // Independent of the address, so answering it early discloses nothing about the list.
  if (!(await withinLimit(env.SIGNIN_IP_LIMIT, ip))) return json({ error: "too many requests" }, 429);
  // Every caller gets a request token, listed or not: the code is bound to it, not to the IP.
  const request = randomToken();
  const label = await requestLabel(request);
  const same = () => json({ ok: true, request, label });
  if (!email.includes("@")) return same();

  // Nothing is read before replying, not even the allowlist. A KV hit and a KV miss cost
  // measurably different amounts — 39ms against 102ms when this was measured — so a lookup
  // here hands out membership by the clock however identical the bodies are.
  const issue = async () => {
    const device = await deviceHash(body.device);
    // Keyed by address and IP, and a device the admin signed in from is exempt: a stranger
    // spending this limit cannot drop the admin's own requests.
    const known = device !== undefined && (await guard(env, email, "knows", { device })).known;
    if (!known && !(await withinLimit(env.SIGNIN_LIMIT, await limitKey(email, ip)))) return;

    const slackId = await env.KEYS.get(`admin:${email}`);
    if (!slackId) return;

    const code = digits(CODE_DIGITS);
    // The guard keeps hashes: reading its storage must not be enough to sign in.
    const result = await guard(env, email, "issue", {
      hash: await sha256(`${email}:${code}`),
      request: await sha256(request),
      slack: slackId,
      source: await sha256(ip),
      device,
    });
    if (!result.issued) console.warn("signin code refused", { email: await emailTag(email), ip, reason: result.reason });
    if (result.alert) {
      await alertAdmins(env, email, `voice-lab: ${result.alert} sign-in code requests for ${email} in 10 minutes, latest from ${ip}.`);
    }
    if (result.issued) {
      await slackDm(
        env,
        slackId,
        `voice-lab admin code: *${code}* for request *${label}*\n` +
          `Check that the sign-in page shows request ${label}. Good for 10 minutes.\n` +
          `Enter it only at ${ADMIN_PAGE_URL} — nowhere else.`,
      );
    }
  };

  if (ctx?.waitUntil) ctx.waitUntil(issue());
  else await issue();
  return same();
}

/**
 * Trades a correct code, with the request token it was sent for, for a session. The code is
 * single-use. The device token that comes with the session only lifts limits on asking for
 * codes next time; it opens nothing by itself.
 */
export async function verifyCode(req, env, json, ctx) {
  const body = await req.json().catch(() => ({}));
  const email = normalise(body.email);
  const code = String(body.code ?? "").trim();
  const ip = clientIp(req);

  if (!(await withinLimit(env.VERIFY_IP_LIMIT, ip)) || !(await withinLimit(env.VERIFY_LIMIT, await limitKey(email, ip)))) {
    console.warn("signin verify limited", { email: await emailTag(email), ip });
    return json({ error: "too many attempts" }, 429);
  }
  // Not an address, so no code was ever sent to it; and the guards that are not addresses stay untouched.
  if (!email.includes("@")) return json({ error: BAD_CODE }, 401);

  const device = randomToken();
  const result = await guard(env, email, "verify", {
    hash: await sha256(`${email}:${code}`),
    request: await sha256(String(body.request ?? "")),
    device: await sha256(device),
  });
  if (!result.ok) {
    console.warn("signin verify failed", { email: await emailTag(email), ip, reason: result.reason });
    if (result.alert) {
      await later(ctx, alertAdmins(env, email, `voice-lab: ${result.alert} wrong sign-in codes for ${email} in 10 minutes, latest from ${ip}.`));
    }
    return json({ error: BAD_CODE }, 401);
  }

  // A code sent before the person left the list, or to the Slack ID they had before, buys nothing.
  const slack = await env.KEYS.get(`admin:${email}`);
  if (slack === null || slack !== result.slack) {
    console.warn("signin verify failed", { email: await emailTag(email), ip, reason: slack === null ? "unlisted" : "slack changed" });
    return json({ error: BAD_CODE }, 401);
  }

  const session = randomToken();
  const issuedAt = Date.now();
  // Hashed for the same reason the code is: KV contents must not be a way in.
  await env.KEYS.put(
    await sessionKey(session),
    JSON.stringify({ email, slack, issuedAt, expiresAt: issuedAt + SESSION_TTL_SECONDS * 1000 }),
    { expirationTtl: SESSION_TTL_SECONDS },
  );
  return json({ session, email, device });
}

/**
 * Whose session this is, or null.
 *
 * The allowlist is consulted on every call, not just at sign-in: a session lives hours,
 * and removing someone has to lock them out now rather than when it expires. A session
 * also dies when the person's Slack ID changes or they are removed, even if put back later.
 * Its own expiry is checked too, since KV may serve a row a while past its TTL.
 */
export async function sessionEmail(req, env) {
  const token = req.headers.get("x-admin-session") ?? "";
  if (!token || !env.KEYS) return null;
  const session = parseSession(await env.KEYS.get(await sessionKey(token)));
  if (!session || !(session.expiresAt > Date.now())) return null;
  const [slack, removedAt] = await Promise.all([
    env.KEYS.get(`admin:${session.email}`),
    env.KEYS.get(`${REMOVED_PREFIX}${session.email}`),
  ]);
  if (slack === null || slack !== session.slack) return null;
  if (removedAt !== null && Number(removedAt) >= session.issuedAt) return null;
  return session.email;
}

/**
 * Forgets the caller's session. Answers the same whether or not it existed: holding the
 * token is all the authority needed to end it, and a dead one has nothing to end.
 */
export async function endSession(req, env, json) {
  const token = req.headers.get("x-admin-session") ?? "";
  if (token) await env.KEYS.delete(await sessionKey(token));
  return json({ ok: true });
}

/** Who has access — readable and editable only by someone signed in. */
export async function listPeople(env, json) {
  const { keys } = await env.KEYS.list({ prefix: "admin:" });
  const people = await Promise.all(
    keys.map(async ({ name }) => ({
      email: name.slice("admin:".length),
      slack: (await env.KEYS.get(name)) || "",
    })),
  );
  return json({ people });
}

export async function addPerson(req, env, json) {
  const body = await req.json().catch(() => ({}));
  const email = normalise(body.email);
  const slack = String(body.slack ?? "").trim();
  if (!email.includes("@")) return json({ error: "email required" }, 400);
  // The address only names the person; this is where their code actually goes.
  if (!/^[UW][A-Z0-9]{6,}$/.test(slack)) return json({ error: "slack user id required" }, 400);
  await env.KEYS.put(`admin:${email}`, slack);
  await guard(env, ADMINS_GUARD, "admitAdmin", { target: email });
  if (!(await guard(env, ALERTS_GUARD, "addContact", { email, slack })).seeded) {
    // KV's list may not show the put above yet.
    await guard(env, ALERTS_GUARD, "seedContacts", { contacts: { ...(await listedContacts(env)), [email]: slack } });
  }
  return json({ email, slack });
}

/**
 * Takes someone off the list. Never the caller and never the last one: an empty list locks
 * everyone out until someone with Cloudflare access writes an `admin:<email>` entry into KV
 * (worker/README.md). The last-one check runs in one Durable Object, since KV's list lags.
 *
 * The keys the person minted are listed in the answer and revoked only on `revokeKeys`:
 * revoking cuts the interviews running on them.
 */
export async function removePerson(email, who, env, json, { revokeKeys = false } = {}) {
  const target = normalise(email);
  const key = `admin:${target}`;
  if ((await env.KEYS.get(key)) === null) return json({ error: "no such person" }, 404);
  if (target === who) return json({ error: "you cannot remove yourself" }, 409);
  const { keys } = await env.KEYS.list({ prefix: "admin:" });
  const listed = keys.map(({ name }) => name.slice("admin:".length));
  if (!(await guard(env, ADMINS_GUARD, "dropAdmin", { target, listed })).ok) {
    return json({ error: "cannot remove the last admin" }, 409);
  }
  // The marker goes first: if the steps after it fail, the person's sessions are dead already.
  // Kept as long as a session can live: past that, no session from before the removal is left.
  await env.KEYS.put(`${REMOVED_PREFIX}${target}`, String(Date.now()), { expirationTtl: SESSION_TTL_SECONDS });
  await env.KEYS.delete(key);
  await guard(env, target, "forget");
  await guard(env, ALERTS_GUARD, "dropContacts", { emails: [target] });
  const minted = await keysIssuedBy(target, env);
  if (revokeKeys) await Promise.all(minted.map(({ id, name }) => revokeStoredKey(id, name, env)));
  return json({ removed: target, keys: minted.map(({ id }) => id), keysRevoked: revokeKeys });
}
