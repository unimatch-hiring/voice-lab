/**
 * Client token storage: IndexedDB plus a non-extractable WebCrypto key.
 *
 * The published build ships without a token — baking one in would hand our
 * paid quota to every visitor. So the live pipeline is unlocked by pasting the
 * token into the page, which means the token has to survive a reload somewhere.
 *
 * What this design does and does not buy:
 *
 * - The AES key is created with `extractable: false`, so it can be *used* from
 *   this origin but never read out, not even by our own code. A stolen copy of
 *   the database is therefore useless on another machine.
 * - It does NOT stop an attacker who is already running script on this page:
 *   they can call `loadToken()` just like we do. No browser storage can prevent
 *   that — `httpOnly` cookies could, but only a server can set those, and this
 *   frontend is static hosting.
 *
 * The real containment is elsewhere: the Worker hands out single-use ElevenLabs
 * tokens that expire in seconds, and it only answers a fixed origin list.
 *
 * A preview build keeps secrets in memory only. Every preview shares one origin, and the
 * others run unreviewed code that could call `loadToken()` on whatever was saved there —
 * an interviewer's key pasted into one pull request would be readable from all of them.
 */

const DB_NAME = "voice-lab";
const DB_VERSION = 1;
const STORE = "auth";
const KEY_ID = "token-key";
const BLOB_ID = "token-blob";
const ADMIN_BLOB_ID = "admin-blob";

const inMemoryOnly = () => import.meta.env.VITE_PREVIEW === "1";
const memory = new Map<string, string>();

interface StoredBlob {
  iv: number[];
  data: number[];
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(db: IDBDatabase, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const request = run(db.transaction(STORE, mode).objectStore(STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * The key is generated once and kept in IndexedDB as a CryptoKey handle.
 * Structured clone can store the handle itself, so the raw bytes never exist in
 * JS — that is what makes a copied database worthless.
 */
async function getKey(db: IDBDatabase): Promise<CryptoKey> {
  const existing = await tx<CryptoKey | undefined>(db, "readonly", (s) => s.get(KEY_ID));
  if (existing) return existing;

  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ]);
  await tx(db, "readwrite", (s) => s.put(key, KEY_ID));
  return key;
}

async function saveSecret(id: string, secret: string): Promise<void> {
  if (inMemoryOnly()) {
    memory.set(id, secret);
    return;
  }
  const db = await open();
  try {
    if (!secret) {
      await tx(db, "readwrite", (s) => s.delete(id));
      return;
    }
    const key = await getKey(db);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      new TextEncoder().encode(secret),
    );
    const blob: StoredBlob = { iv: [...iv], data: [...new Uint8Array(data)] };
    await tx(db, "readwrite", (s) => s.put(blob, id));
  } finally {
    db.close();
  }
}

async function loadSecret(id: string): Promise<string> {
  if (inMemoryOnly()) return memory.get(id) ?? "";
  let db: IDBDatabase;
  try {
    db = await open();
  } catch {
    // Private mode and some embedded webviews refuse to open a database.
    return "";
  }
  try {
    const blob = await tx<StoredBlob | undefined>(db, "readonly", (s) => s.get(id));
    if (!blob) return "";
    const key = await getKey(db);
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: new Uint8Array(blob.iv) },
      key,
      new Uint8Array(blob.data),
    );
    return new TextDecoder().decode(plain);
  } catch {
    // Wrong key or corrupted record: treat it as "no token" rather than break
    // the page, the user can paste it again.
    return "";
  } finally {
    db.close();
  }
}

export async function saveToken(token: string): Promise<void> {
  await saveSecret(BLOB_ID, token);
}

export async function loadToken(): Promise<string> {
  return loadSecret(BLOB_ID);
}

export async function clearToken(): Promise<void> {
  await saveToken("");
}

/**
 * The admin session lives in this tab only: memory, and sessionStorage so a reload
 * mid-interview does not sign us out. Not IndexedDB or localStorage: every Pages site of the
 * account shares this origin, and those would hand the session to any of them for hours.
 */
const ADMIN_SESSION_KEY = "voice-lab.admin-session";
let adminSession = "";

function tabStorage(): Storage | null {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
}

/** Builds before this one kept the session in IndexedDB; it must not stay there. */
async function eraseLegacyAdminBlob(): Promise<void> {
  if (inMemoryOnly()) return;
  try {
    const db = await open();
    try {
      await tx(db, "readwrite", (s) => s.delete(ADMIN_BLOB_ID));
    } finally {
      db.close();
    }
  } catch {
    // No database, nothing left behind.
  }
}

export async function saveAdminToken(secret: string): Promise<void> {
  adminSession = secret;
  if (inMemoryOnly()) return;
  if (secret) tabStorage()?.setItem(ADMIN_SESSION_KEY, secret);
  else tabStorage()?.removeItem(ADMIN_SESSION_KEY);
}

export async function loadAdminToken(): Promise<string> {
  await eraseLegacyAdminBlob();
  if (adminSession || inMemoryOnly()) return adminSession;
  return tabStorage()?.getItem(ADMIN_SESSION_KEY) ?? "";
}

export async function clearAdminToken(): Promise<void> {
  await saveAdminToken("");
}

/**
 * The device token the Worker hands out with a session, per address. It is not a session:
 * it only exempts this browser from the limits on asking for codes, so a stranger spending
 * them cannot lock the admin out. Any page on the origin may read it, and gains no way in.
 */
const DEVICE_KEY = "voice-lab.admin-device";

function devices(): Record<string, string> {
  try {
    const saved = JSON.parse(localStorage.getItem(DEVICE_KEY) ?? "{}");
    return saved && typeof saved === "object" ? saved : {};
  } catch {
    return {};
  }
}

/** Keyed by a hash: other Pages sites on this origin can read the storage, and need not learn who the admins are. */
async function addressKey(email: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(email.trim().toLowerCase()));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function loadAdminDevice(email: string): Promise<string> {
  if (inMemoryOnly()) return "";
  const token = devices()[await addressKey(email)];
  return typeof token === "string" ? token : "";
}

export async function saveAdminDevice(email: string, token: string): Promise<void> {
  if (inMemoryOnly() || !token) return;
  const key = await addressKey(email);
  // Entries an earlier build keyed by the plain address go.
  const hashed = Object.fromEntries(Object.entries(devices()).filter(([k]) => /^[0-9a-f]{64}$/.test(k)));
  try {
    localStorage.setItem(DEVICE_KEY, JSON.stringify({ ...hashed, [key]: token }));
  } catch {
    // Storage refused: the browser just counts as a new device next time.
  }
}
