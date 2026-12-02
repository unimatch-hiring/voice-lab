import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { API_PREFIX, DEFAULT_PORT } from "./contract.ts";
import { createApp } from "./app.ts";
import { createFileStore } from "./store.ts";
import { seedTestAccounts } from "./seed.ts";

const port = Number(process.env.KIDS_PORT) || DEFAULT_PORT;
const dataPath = process.env.KIDS_DATA || fileURLToPath(new URL("./data/store.json", import.meta.url));

const store = createFileStore(dataPath);
if (process.env.KIDS_SEED !== "0") {
  seedTestAccounts(store, Date.now(), randomUUID);
  console.log("Test parent: test / test · test kid link: ?kid=test (password: test)");
}

console.log("Topic analysis: the kid's ElevenLabs agent in the browser (Chat Mode); rules when it does not answer");

const app = createApp({ store, now: Date.now, ids: randomUUID, log: (line) => console.log(line) });

createServer(app).listen(port, () => {
  console.log(`Talk to Kids server: http://localhost:${port}${API_PREFIX} (data: ${dataPath})`);
});
