import { sha256 } from "./signin.js";

/**
 * Interview keys in KV, named by the key's hash: reading the namespace must not be a way
 * to talk to the agent. The hash is also the key's public id in the admin API.
 */
const KEY_PREFIX = "key2:";

export const keyName = (id) => `${KEY_PREFIX}${id}`;

/**
 * What the list shows instead of the key: enough to tell two apart on screen, not enough
 * to use. A list readable by anyone holding a session would otherwise hand out every live key.
 */
export function keyHint(token) {
  const prefix = token.startsWith("vibe_") ? "vibe_" : "";
  const body = token.slice(prefix.length);
  if (body.length <= 8) return `${prefix}…`;
  return `${prefix}${body.slice(0, 4)}…${body.slice(-4)}`;
}

/**
 * The record of a key that is in KV and not past its expiry, with its id; otherwise null.
 * KV drops an expired entry on its own, but not to the second and not at every location at
 * once, so the stored expiry is the one that counts. A record without one is not honoured:
 * every key is issued with an expiry, and there is no permanent one.
 */
export async function liveKey(token, env) {
  if (!token || !env.KEYS) return null;
  const id = await sha256(token);
  const raw = await env.KEYS.get(keyName(id));
  if (raw === null) return null;
  const record = JSON.parse(raw);
  if (!(record.expiresAt > Date.now())) return null;
  return { id, record };
}

/**
 * Every stored key as { name, id }. One KV list per call: the free plan allows 1000 lists
 * a day, and the admin page asks for this every minute it is open.
 */
export async function storedKeys(env) {
  const { keys } = await env.KEYS.list({ prefix: KEY_PREFIX });
  return keys.map(({ name }) => ({ name, id: name.slice(KEY_PREFIX.length) }));
}

/** liveKey for a caller who holds only the id, e.g. through a socket ticket. */
export async function liveKeyById(id, env) {
  if (!id || !env.KEYS) return null;
  const name = await keyNameById(id, env);
  const raw = name && (await env.KEYS.get(name));
  if (!raw) return null;
  const record = JSON.parse(raw);
  return record.expiresAt > Date.now() ? { id, record } : null;
}

const REVOKED_PREFIX = "revoked:";
/** Longer than any key lives (24 hours). */
const REVOKED_FOR_SECONDS = 25 * 3600;

export const isRevoked = async (id, env) => (await env.KEYS.get(`${REVOKED_PREFIX}${id}`)) !== null;

/** The marker goes first, so a write racing the revoke, such as an engine switch, can see it and undo itself. */
export async function revokeStoredKey(id, name, env) {
  await env.KEYS.put(`${REVOKED_PREFIX}${id}`, String(Date.now()), { expirationTtl: REVOKED_FOR_SECONDS });
  await env.KEYS.delete(name);
}

/** Live keys the person minted, as { id, name }; keys minted before keys named their issuer are not found. */
export async function keysIssuedBy(email, env) {
  const stored = await storedKeys(env);
  const records = await Promise.all(stored.map(async ({ name }) => JSON.parse((await env.KEYS.get(name)) ?? "{}")));
  return stored
    .filter((_, i) => records[i].issuedBy === email && records[i].expiresAt > Date.now())
    .map(({ id, name }) => ({ id, name }));
}

/** The KV name of the key whose id this is, or null. */
export async function keyNameById(id, env) {
  return (await env.KEYS.get(keyName(id))) !== null ? keyName(id) : null;
}
