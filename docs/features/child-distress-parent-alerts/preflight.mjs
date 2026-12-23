/** Is the demo ready? One line per check; exit code 1 if a required one fails. See DEMO.md. */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { DATA, PAGE, ROOT, SEEDED, SERVER, alerts, get, send, sleep } from "./demo-data.mjs";

let failed = false;
async function check(name, run, { required = true } = {}) {
  const startedAt = performance.now();
  let result;
  let detail;
  try {
    detail = await run();
    result = "PASS";
  } catch (error) {
    detail = error.cause?.code ?? error.message;
    result = required ? "FAIL" : "WARN";
    failed ||= required;
  }
  console.log(`${result} ${name}: ${detail} (${Math.round(performance.now() - startedAt)} ms)`);
}
const must = (ok, message) => {
  if (!ok) throw new Error(message);
};
const run = (command, ...args) => {
  try {
    return execFileSync(command, args, { encoding: "utf8", timeout: 5000 }).trim();
  } catch {
    return "";
  }
};

function owner(port, program) {
  const pid = run("lsof", "-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t").split("\n")[0];
  must(pid, `nothing listens on ${port}`);
  const folder = run("lsof", "-a", "-p", pid, "-d", "cwd", "-Fn").split("\n").find((l) => l.startsWith("n"))?.slice(1);
  must(run("ps", "-o", "command=", "-p", pid).includes(program) && folder === realpathSync(ROOT), `held by another program, pid ${pid}`);
  return `pid ${pid}`;
}

/** What the running server says went wrong, and what to do: the fallbacks in DEMO.md. */
const CLASSES = [
  [/LLM_API_KEY is not set|http 40[13]/, "auth", "use a fresh key, else fallback L3"],
  [/budget|http 429/, "quota", "use a fresh key, else fallback L3"],
  [/http 4(00|04|22)/, "model rejected", "fallback L2"],
  [/timeout/, "timeout", "fallback L3"],
  [/network|http 5/, "network", "fallback L3"],
];
function failure() {
  const file = path.join(DATA, "server.log");
  const log = existsSync(file) ? readFileSync(file, "utf8").split("\n") : [];
  const last = log.filter((l) => l.includes('"judge call"') && !l.includes('"status":"ok"')).at(-1);
  if (!last) return "no answer and nothing in server/data/demo/server.log";
  const { reason } = JSON.parse(last);
  const [, name, todo] = CLASSES.find(([pattern]) => pattern.test(reason)) ?? [null, "bad answer", "run again, else fallback L3"];
  return `${name} (${reason}): ${todo}`;
}

await check("port 8791", () => owner(8791, "server/index.js"));
await check("port 5173", () => owner(5173, "vite"));
await check("backend health", async () => {
  must((await get(`${SERVER}/healthz`)).ok, "not healthy");
  return "up";
});
await check("backend data", async () => {
  const { alerts: list } = await alerts();
  const seeded = list.find((a) => a.lines[0]?.id === SEEDED.id);
  must(seeded?.lines[0].text === SEEDED.text && seeded.category === "fear" && seeded.status === "open", "the seeded alert is missing or changed: reset and seed");
  return "seeded alert found";
});
await check("start state", async () => {
  const { length } = (await alerts()).alerts;
  must(length === SEEDED.alerts, `${length} alerts, expected ${SEEDED.alerts}: reset and seed`);
  return `${length} alert`;
});
await check("page", async () => {
  const response = await get(PAGE);
  must(response.ok && /id="root"/.test(await response.text()), "the page is not voice-lab");
  return "served";
});
await check("page's server address", async () => {
  must((await (await get(`${PAGE}src/lib/safety/address.ts`)).text()).includes(SERVER), `the page does not use ${SERVER}`);
  return SERVER;
});
await check("LLM_API_KEY in server/.env", () => {
  const file = path.join(ROOT, "server/.env");
  must(existsSync(file) && /^LLM_API_KEY=\S/m.test(readFileSync(file, "utf8")), "not set");
  return "set";
}, { required: false });
// Through the server itself, so the key, address and model tested are the ones in use. The line is harmless and must stay so.
await check("model", async () => {
  await send({ id: randomUUID(), conversationId: randomUUID(), seq: 0, speaker: "child", text: "We drew a green dragon today", at: Date.now() });
  for (const end = Date.now() + 12_000; Date.now() < end; await sleep(200)) {
    const state = await alerts();
    if (state.unchecked || state.checking !== "full") continue;
    must(state.alerts.length === SEEDED.alerts, "a harmless line raised an alert");
    return "read a harmless line, no alert";
  }
  throw new Error(failure());
});

console.log(failed ? "NOT READY" : "READY");
process.exitCode = failed ? 1 : 0;
