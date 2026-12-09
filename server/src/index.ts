import { createServer } from "node:http";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "./store.ts";
import { createApp } from "./app.ts";

const serverDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const port = Number(process.env.PORT ?? 8790);
const dbPath = process.env.DB_PATH
  ? resolve(process.env.DB_PATH)
  : resolve(serverDir, "data/memory.db");
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

mkdirSync(dirname(dbPath), { recursive: true });
const store = openStore(dbPath);

createServer(createApp({ store, allowedOrigins })).listen(port, () => {
  console.log(`memory server on http://localhost:${port}, db ${dbPath}`);
});
