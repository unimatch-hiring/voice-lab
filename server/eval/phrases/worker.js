/** Runs one version of the rules in a thread of its own, so that a hung pattern can be stopped. */
import { parentPort, workerData } from "node:worker_threads";

const MIN_SAMPLE_MS = 2;
const { matchRules } = await import(workerData.url);
if (typeof matchRules !== "function") throw new Error("the rules file has no matchRules export");
parentPort.postMessage({ ready: true });

/** How many calls fill one sample, so that the clock's resolution does not matter. */
const batches = new Map();

parentPort.on("message", ({ id, text }) => {
  try {
    const hits = matchRules(text);
    let calls = batches.get(id) ?? 1;
    let elapsed;
    for (;;) {
      const start = performance.now();
      for (let i = 0; i < calls; i++) matchRules(text);
      elapsed = performance.now() - start;
      if (batches.has(id) || elapsed >= MIN_SAMPLE_MS) break;
      calls *= 2;
    }
    batches.set(id, calls);
    parentPort.postMessage({ hits, latencyMs: elapsed / calls, calls });
  } catch (error) {
    parentPort.postMessage({ error: error.message });
  }
});
