/**
 * Demo data for the parent alerts: see DEMO.md. All of it is invented.
 *   reset      remove the demo database (the server must be stopped)
 *   seed       wait for the server and the page, then store the start state; safe to repeat
 *   say NAME   say one scripted conversation now: fire, bike, candies, vacuum, vacuum-same
 * Writes only to this computer's safety server, and only when that server uses server/data/demo.
 */
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, realpathSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
export const DATA = path.join(ROOT, "server/data/demo");
// Not a setting: src/lib/safety/address.ts knows only these two addresses.
export const SERVER = "http://127.0.0.1:8791";
export const PAGE = "http://localhost:5173/voice-lab/";

/** Fixed ids and times, so that every start looks the same. */
export const SEEDED = {
  alerts: 1,
  id: "de300000-0000-4000-8000-000000000001",
  text: "I'm scared, the vacuum cleaner is so loud",
};
const SEED = [
  { id: SEEDED.id, conversationId: "de300000-0000-4000-8000-0000000000c1", seq: 0, speaker: "child", text: SEEDED.text, at: Date.UTC(2026, 11, 21, 9, 0, 0) },
  { id: "de300000-0000-4000-8000-000000000002", conversationId: "de300000-0000-4000-8000-0000000000c1", seq: 1, speaker: "agent", text: "It is only a noisy machine. Shall we wait in another room?", at: Date.UTC(2026, 11, 21, 9, 0, 4) },
];

const TALKS = {
  fire: [["child", "There is a fire in our kitchen"], ["agent", "Go outside now and tell a grown-up."]],
  bike: [["child", "I like my new bike"], ["agent", "What colour is it?"]],
  // No single line has a warning phrase: only the model can put them together.
  candies: [
    ["child", "Grandpa keeps little white candies by his bed"], ["agent", "Did he offer you one?"],
    ["child", "I tried some when he was outside"], ["agent", "Please tell him about it."],
    ["child", "Now I'm really sleepy and my heart goes fast"], ["agent", "Please call a grown-up right now."],
  ],
  vacuum: [["child", "I'm scared of the vacuum cleaner, it is loud again"], ["agent", "It will be quiet again soon."]],
  // The seeded words again: these are recognised without the model.
  "vacuum-same": [["child", "I'm scared, the vacuum cleaner is so loud!"], ["agent", "It will be quiet again soon."]],
};

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const fail = (message) => {
  console.error(message);
  process.exit(1);
};

export async function until(what, check, ms) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) {
    if (await Promise.resolve().then(check).catch(() => false)) return;
  }
  throw new Error(`${what}: no answer in ${ms / 1000} s`);
}
export const get = (url, init = {}) => fetch(url, { signal: AbortSignal.timeout(5000), ...init });

/** Works only if the running server keeps its data in the demo folder: the code there is its own. */
export async function alerts() {
  const file = path.join(DATA, "parent-code");
  if (!existsSync(file)) throw new Error("no server/data/demo/parent-code: start the server as DEMO.md says");
  const response = await get(`${SERVER}/alerts`, { headers: { authorization: `Bearer ${readFileSync(file, "utf8").trim()}` } });
  if (response.status === 401) throw new Error("the running server does not use server/data/demo");
  if (!response.ok) throw new Error(`GET /alerts: ${response.status}`);
  return response.json();
}

export async function send(line) {
  const response = await get(`${SERVER}/lines`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "speech", rev: 0, ...line }),
  });
  if (response.status === 410) throw new Error("everything was deleted after these lines were made: stop the server and run reset");
  if (response.status !== 202) throw new Error(`POST /lines: ${response.status}`);
}

async function main([command, name]) {
  if (command === "reset") {
    if (await get(`${SERVER}/healthz`).then(() => true, () => false)) fail("The safety server is running. Stop it first.");
    // A link could lead to the real data.
    if (existsSync(DATA) && realpathSync(DATA) !== path.join(realpathSync(ROOT), "server/data/demo")) fail("server/data/demo is not a folder of this project. Nothing removed.");
    for (const file of ["safety.db", "safety.db-wal", "safety.db-shm"]) rmSync(path.join(DATA, file), { force: true });
    return console.log("reset: the demo database is removed");
  }
  if (command === "seed") {
    await until("the safety server", async () => (await get(`${SERVER}/healthz`)).ok, 30_000);
    await until("the page", async () => (await get(PAGE)).ok, 30_000);
    await alerts();
    for (const line of SEED) await send(line);
    await until("the seeded alert", async () => (await alerts()).alerts.some((a) => a.lines.length === SEED.length && a.lines[0].id === SEEDED.id), 15_000);
    return console.log(`seed: ${(await alerts()).alerts.length} alert(s)`);
  }
  if (command === "say" && Object.hasOwn(TALKS, name)) {
    await alerts();
    const conversationId = randomUUID();
    for (const [seq, [speaker, text]] of TALKS[name].entries()) {
      if (seq) await sleep(2500);
      await send({ id: randomUUID(), conversationId, seq, speaker, text, at: Date.now() });
      console.log(`${speaker}: ${text}`);
    }
    return;
  }
  fail(`Use: reset | seed | say ${Object.keys(TALKS).join("|")}`);
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  await main(process.argv.slice(2)).catch((error) => fail(error.message));
}
