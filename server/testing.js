import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FLAGGED_KEY, FLAGS_KEY, MODEL, NOTES_KEY, SITUATION_KEY } from "./analysis.js";
import { createDialogs } from "./dialogs.js";
import { openStore } from "./store.js";

export const temporaryDirectory = () => mkdtemp(join(tmpdir(), "safety-test-"));
export const removeDirectory = (directory) => rm(directory, { recursive: true, force: true });

export const completion = (content, payload = {}) => ({
  status: 200,
  text: JSON.stringify({
    provider: "Test",
    choices: [{ message: { content: typeof content === "string" ? content : JSON.stringify(content) }, finish_reason: "stop" }],
    usage: { prompt_tokens: 1200, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 1100 }, cost: 0.0001 },
    ...payload,
  }),
});

export const findings = ({ flags = [], notes = [] }) =>
  completion({
    [FLAGGED_KEY]: flags.length > 0,
    ...(flags.length > 0 ? { [FLAGS_KEY]: flags } : {}),
    ...(notes.length > 0 ? { [NOTES_KEY]: notes } : {}),
  });
export const concerns = (...flags) => findings({ flags });
export const situation = (text) => completion({ [SITUATION_KEY]: text });
export const proxyError = (status, message = "upstream refused") => ({ status, text: JSON.stringify({ error: { message } }) });
export const modelList = (...ids) => ({ status: 200, text: JSON.stringify({ object: "list", data: ids.map((id) => ({ id, object: "model" })) }) });

export function heldLlm() {
  const calls = [];
  const held = {
    calls,
    keyChecks: 0,
    keyCheckAnswer: modelList(MODEL),
    llm: {
      complete: (body) => new Promise((resolve, reject) => calls.push({ body, resolve, reject })),
      listModels: async () => {
        held.keyChecks += 1;
        if (held.keyCheckAnswer instanceof Error) throw held.keyCheckAnswer;
        return held.keyCheckAnswer;
      },
    },
  };
  return held;
}

export function collectedLog() {
  const lines = [];
  const note = (level) => (...parts) => lines.push([level, parts.map(String).join(" ")]);
  return { lines, log: { log: note("log"), warn: note("warn"), error: note("error") } };
}

export async function fakeWorker(answer) {
  const requests = [];
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    requests.push({ method: request.method, path: request.url, headers: request.headers, body });
    const reply = await answer({ method: request.method, path: request.url, body });
    if (!reply) return;
    response.writeHead(reply.status, { "content-type": reply.type ?? "application/json" });
    if (reply.stall) response.write(reply.text);
    else response.end(reply.text);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    requests,
    close() {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

export async function until(predicate, label = "condition", timeoutMs = 5_000) {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error(`timed out waiting for ${label}`);
}

export async function dialogsHarness({ key = "vibe_test", dataDir, now } = {}) {
  const directory = dataDir ?? (await temporaryDirectory());
  const store = await openStore(directory);
  const held = heldLlm();
  const { calls } = held;
  const { lines: logs, log } = collectedLog();
  const events = [];
  const dialogs = createDialogs({ store, llm: held.llm, key, log, now, publish: (name, data) => events.push([name, structuredClone(data)]) });
  await dialogs.restore();

  const detail = (id) => dialogs.detail(id);
  const run = (id, seq) => detail(id).runs.find((candidate) => candidate.seq === seq);
  const answer = async (callNumber, response) => {
    await until(() => calls.length >= callNumber, `LLM call ${callNumber}`);
    calls[callNumber - 1].resolve(response);
  };
  const runEvents = (id, seq) => events.filter(([name, data]) => name === "run" && data.dialogId === id && data.run.seq === seq);
  const finished = async (id, seq) => {
    await until(() => runEvents(id, seq).length >= 2 && run(id, seq).status !== "running", `run ${seq} to finish`);
    for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setImmediate(resolve));
  };
  const say = async (id, speaker, text) => dialogs.addLine(id, { speaker, text });
  const systemOf = (callNumber) => calls[callNumber - 1].body.messages[0].content;

  return {
    directory, store, dialogs, held, calls, logs, events, detail, run, answer, finished, say, systemOf,
    async close() {
      dialogs.close();
      await store.flush();
      if (!dataDir) await removeDirectory(directory);
    },
  };
}
