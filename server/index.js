import { resolve } from "node:path";
import { createSafetyServer } from "./app.js";
import { DEFAULT_WORKER_URL } from "./llm.js";

const key = process.env.VOICE_LAB_KEY ?? "";
const port = Number(process.env.SAFETY_PORT || 8788);
const workerUrl = process.env.WORKER_URL || DEFAULT_WORKER_URL;
const dataDir = process.env.SAFETY_DATA_DIR
  ? resolve(process.env.SAFETY_DATA_DIR)
  : resolve(import.meta.dirname, "data");

const safety = createSafetyServer({ dataDir, workerUrl, key });

safety.server.on("error", (error) => {
  const hint = error.code === "EADDRINUSE" ? " (another npm run server is probably running: stop it or set SAFETY_PORT)" : "";
  console.error(`safety server could not listen on 127.0.0.1:${port}: ${error.message}${hint}`);
  process.exit(1);
});
safety.server.listen(port, "127.0.0.1");
await safety.ready;

console.log(`safety server on http://127.0.0.1:${port}/safety-api · data ${dataDir} · LLM proxy ${workerUrl}`);
if (!key) console.warn("VOICE_LAB_KEY is not set: dialogs are recorded, every analysis run fails until it is set");

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, async () => {
    await safety.close();
    process.exit(0);
  });
}
