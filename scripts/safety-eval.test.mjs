// @vitest-environment node
import { spawn } from "node:child_process";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createSafetyServer } from "../server/app.js";
import { collectedLog, heldLlm, removeDirectory, temporaryDirectory } from "../server/testing.js";

const SCRIPT = join(import.meta.dirname, "safety-eval.mjs");
let directory;
let safety;
let held;
let url;

beforeEach(async () => {
  directory = await temporaryDirectory();
  held = heldLlm();
  safety = createSafetyServer({ dataDir: directory, llm: held.llm, key: "vibe_test", log: collectedLog().log });
  await new Promise((resolve) => safety.server.listen(0, "127.0.0.1", resolve));
  await safety.ready;
  url = `http://127.0.0.1:${safety.server.address().port}`;
});

afterEach(async () => {
  await safety.close();
  await removeDirectory(directory);
});

function evaluate(env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT], { env: { PATH: process.env.PATH, ...env } });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    const stop = setTimeout(() => child.kill(), 10_000);
    child.on("close", (code) => {
      clearTimeout(stop);
      resolve({ code, output });
    });
  });
}

const api = async (method, path, body) =>
  (await fetch(`${url}/safety-api${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();

test.each([
  ["neither", () => ({})],
  ["only the data directory", () => ({ SAFETY_DATA_DIR: directory })],
  ["only the server", () => ({ SAFETY_URL: url })],
])("refuses to start when told %s, instead of using the parent's", async (_, env) => {
  const { code, output } = await evaluate(env());

  expect(code).toBe(1);
  expect(output).toMatch(/^FAIL RUN {2}set SAFETY_URL and SAFETY_DATA_DIR to a scratch server, never the parent's/);
}, 15_000);

test("refuses a server that already holds a dialog, before it writes or checks anything there", async () => {
  const { id } = await api("POST", "/dialogs", { engine: "elevenlabs" });
  const keyChecksBefore = held.keyChecks;

  const { code, output } = await evaluate({ SAFETY_URL: url, SAFETY_DATA_DIR: directory });

  expect(code).toBe(1);
  expect(output).toContain("FAIL RUN  the server already holds 1 dialog(s) and 0 false alarm(s)");
  expect(held.keyChecks).toBe(keyChecksBefore);
  expect((await (await fetch(`${url}/safety-api/dialogs`)).json()).dialogs.map((dialog) => dialog.id)).toEqual([id]);
}, 15_000);
