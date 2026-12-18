/**
 * One Durable Object per admin address, holding its sign-in code and counters. KV cannot
 * count: parallel read-modify-writes see the same tally. Synchronous DO storage never yields
 * mid-step, so each check-and-increment below is atomic.
 */

const MINUTE = 60_000;

/**
 * The code dies ten minutes after it is sent, or after this many wrong guesses. Each code is
 * bound to the request that asked for it (a hashed random token the page holds), so a
 * stranger's request neither replaces nor burns the admin's, and the admin's IP may change.
 */
export const CODE_TTL_MS = 10 * MINUTE;
export const MAX_TRIES = 5;
/**
 * Codes per address and source: a short window for a fat finger, a daily ceiling for a
 * script. Counted per source (a hashed IP, or a known device on that IP), otherwise anyone who knows
 * an admin's address could spend that admin's codes for the day.
 */
export const CODE_LIMIT = 3;
export const CODE_LIMIT_WINDOW_MS = 15 * MINUTE;
export const CODES_PER_DAY = 10;
/**
 * Codes per address from all sources together, so many machines still cannot farm codes.
 * A device that signed in to this address before is exempt, or strangers could lock the admin out.
 */
export const CODES_PER_DAY_PER_ADDRESS = 30;
const DAY_MS = 24 * 60 * MINUTE;
export const DEVICE_TTL_MS = 30 * DAY_MS;
/** Longer than KV takes to show a deletion in its list. */
export const ADMIN_REMOVAL_MEMORY_MS = 10 * MINUTE;
/** Above this many wrong codes or code requests per window: a person burns a code at five. */
export const ALERT_THRESHOLD = 10;
export const ALERT_WINDOW_MS = 10 * MINUTE;
const HOUR_MS = 60 * MINUTE;
/** One alert per address an hour: a script without any secret would otherwise DM every admin every window. */
export const ALERT_PER_ADDRESS_MS = HOUR_MS;

/** Interview keys one admin may issue per hour: a day of interviews, not a stolen session's script. */
export const KEYS_PER_HOUR = 30;

const recent = (stamps, now, window) => (stamps ?? []).filter((t) => now - t < window);

const unseeded = (contacts) => contacts === undefined || Object.keys(contacts).length === 0;

/** The alert slot shared by all addresses, and whom to DM: address → Slack ID, empty until filled from KV. */
export function alertSlot(store, { now }) {
  if (now - (store.get("alertedAt") ?? 0) < ALERT_WINDOW_MS) return { ok: false };
  store.put("alertedAt", now);
  return { ok: true, contacts: store.get("contacts") ?? {} };
}

/** Fills the admins' Slack IDs while there are none; otherwise addContact and dropContacts change them. */
export function seedContacts(store, { contacts }) {
  if (unseeded(store.get("contacts"))) store.put("contacts", contacts);
  return { ok: true };
}

/** Not before the first seeding: one entry would stop it, and the admins only KV lists would get no alerts. */
export function addContact(store, { email, slack }) {
  const contacts = store.get("contacts");
  if (unseeded(contacts)) return { ok: true, seeded: false };
  store.put("contacts", { ...contacts, [email]: slack });
  return { ok: true, seeded: true };
}

export function dropContacts(store, { emails }) {
  const contacts = store.get("contacts");
  if (!unseeded(contacts)) {
    for (const email of emails) delete contacts[email];
    store.put("contacts", contacts);
  }
  return { ok: true };
}

/**
 * Only checks the address's hourly slot. `alerted` spends it once the shared slot is granted,
 * or an alert about one address would silence another's for an hour.
 */
const shouldAlert = (store, count, now) =>
  count > ALERT_THRESHOLD && now - (store.get("alertedAt") ?? 0) >= ALERT_PER_ADDRESS_MS;

export function alerted(store, { now }) {
  store.put("alertedAt", now);
  return { ok: true };
}

/** Each source's issue times over the last day; sources gone quiet are dropped. */
function issuedBySource(store, now) {
  const entries = Object.entries(store.get("issuedBy") ?? {})
    .map(([source, stamps]) => [source, recent(stamps, now, DAY_MS)])
    .filter(([, stamps]) => stamps.length > 0);
  return Object.fromEntries(entries);
}

function refusal(issued, mine, now, known) {
  if (mine.filter((t) => now - t < CODE_LIMIT_WINDOW_MS).length >= CODE_LIMIT) return "window";
  if (mine.length >= CODES_PER_DAY) return "daily";
  if (!known && issued.length >= CODES_PER_DAY_PER_ADDRESS) return "address";
  return null;
}

const liveCodes = (store, now) =>
  Object.fromEntries(Object.entries(store.get("codes") ?? {}).filter(([, code]) => code.expiresAt > now));

const liveDevices = (store, now) =>
  Object.fromEntries(Object.entries(store.get("devices") ?? {}).filter(([, at]) => now - at < DEVICE_TTL_MS));

const isKnown = (store, device, now) => Boolean(device) && Object.hasOwn(liveDevices(store, now), device);

/** Whether this hashed device token signed in to this address within the last 30 days. */
export function knows(store, { device, now }) {
  return { known: isKnown(store, device, now) };
}

/** Records a code request; stores the new code's hash only if the address is under its caps. */
export function issue(store, { hash, request, slack, source = "unknown", device, now }) {
  const requests = [...recent(store.get("requests"), now, ALERT_WINDOW_MS), now];
  store.put("requests", requests);
  const alert = shouldAlert(store, requests.length, now) ? requests.length : 0;

  const known = isKnown(store, device, now);
  // With the IP in it a stolen device token spends only its own IP's share, not the admin's.
  const by = known ? `device:${device}:${source}` : source;
  const issued = recent(store.get("issued"), now, DAY_MS);
  const bySource = issuedBySource(store, now);
  const mine = bySource[by] ?? [];
  const reason = refusal(issued, mine, now, known);
  if (reason) return { issued: false, reason, alert };

  store.put("issued", [...issued, now]);
  store.put("issuedBy", { ...bySource, [by]: [...mine, now] });
  store.put("codes", { ...liveCodes(store, now), [request]: { hash, slack, tries: 0, expiresAt: now + CODE_TTL_MS } });
  return { issued: true, alert };
}

/**
 * Spends one try on the code issued to this request. The try is taken before the hash is
 * compared, so a burst of parallel guesses cannot all slip under the cap. A listed and an
 * unlisted address do the same writes, so the clock does not tell them apart.
 */
export function verify(store, { hash, request, device, now }) {
  const codes = liveCodes(store, now);
  const code = codes[request];
  if (!code) {
    store.put("codes", codes);
    return failure(store, now, "expired");
  }

  if (code.hash === hash) {
    delete codes[request];
    store.put("codes", codes);
    if (device) store.put("devices", { ...liveDevices(store, now), [device]: now });
    return { ok: true, slack: code.slack, alert: 0 };
  }

  const tries = code.tries + 1;
  if (tries >= MAX_TRIES) delete codes[request];
  else codes[request] = { ...code, tries };
  store.put("codes", codes);
  return failure(store, now, tries >= MAX_TRIES ? "burned" : "wrong");
}

/** For a person taken off the list: no code or device of theirs counts any more. */
export function forget(store) {
  store.delete("codes");
  store.delete("devices");
  return { ok: true };
}

/** Only an address that was sent codes raises alerts: the alert names it, and anyone can type any text. */
function failure(store, now, reason) {
  const failures = [...recent(store.get("failures"), now, ALERT_WINDOW_MS), now];
  store.put("failures", failures);
  const alertable = store.get("issued") !== undefined;
  return { ok: false, reason, alert: alertable && shouldAlert(store, failures.length, now) ? failures.length : 0 };
}

const recentRemovals = (store, now) =>
  Object.fromEntries(Object.entries(store.get("removed") ?? {}).filter(([, at]) => now - at < ADMIN_REMOVAL_MEMORY_MS));

/**
 * Approves taking `target` off the list unless nobody would be left. `listed` comes from KV,
 * whose list lags its deletions, so removals approved here lately are subtracted from it:
 * two admins removing each other at once cannot both pass.
 */
export function dropAdmin(store, { target, listed, now }) {
  const removed = recentRemovals(store, now);
  if (!listed.some((email) => email !== target && !Object.hasOwn(removed, email))) return { ok: false };
  store.put("removed", { ...removed, [target]: now });
  return { ok: true };
}

/** Someone put back on the list counts as listed again at once. */
export function admitAdmin(store, { target, now }) {
  const removed = recentRemovals(store, now);
  delete removed[target];
  store.put("removed", removed);
  return { ok: true };
}

/** Counts one key issued by this address, unless it is already at the hourly cap. */
export function mint(store, { now }) {
  const minted = recent(store.get("minted"), now, HOUR_MS);
  if (minted.length >= KEYS_PER_HOUR) return { ok: false };
  store.put("minted", [...minted, now]);
  return { ok: true };
}

const OPS = { issue, verify, knows, forget, mint, alertSlot, alerted, seedContacts, addContact, dropContacts, dropAdmin, admitAdmin };

/**
 * Plain class with a fetch handler rather than an RPC subclass: `DurableObject` comes from
 * `cloudflare:workers`, which the test runner cannot import.
 */
export class AddressGuard {
  constructor(state) {
    this.store = state.storage.kv;
  }

  async fetch(req) {
    const { op, ...args } = await req.json();
    const run = OPS[op];
    if (!run) return Response.json({ error: "unknown op" }, { status: 400 });
    return Response.json(run(this.store, { ...args, now: Date.now() }));
  }
}

/** Calls the guard of one address. */
export async function guard(env, email, op, args = {}) {
  const stub = env.GUARD.get(env.GUARD.idFromName(email));
  const r = await stub.fetch("https://guard/", {
    method: "POST",
    body: JSON.stringify({ op, ...args }),
  });
  return r.json();
}
