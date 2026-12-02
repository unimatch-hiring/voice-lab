import { copyFileSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createFileStore } from "./store.ts";
import { reanalyzeConversation } from "./processing/reanalyze.ts";

// npm run reanalyze: rebuilds every stored conversation with the same replay as
// POST /api/kids/:kidId/reanalyze, but rules-only: the analyst is the kid's voice agent, which runs
// only in a browser. Stop the server first; it would overwrite the result.

const dataPath = process.env.KIDS_DATA || fileURLToPath(new URL("./data/store.json", import.meta.url));
if (!existsSync(dataPath)) {
  console.log(`No store at ${dataPath}; nothing to do.`);
  process.exit(0);
}
const backup = join(dirname(dataPath), `store.backup-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
copyFileSync(dataPath, backup);
console.log(`Backup: ${backup}`);

console.log("Topic analysis: keyword rules only (the voice-agent analyst runs in the browser: use Re-analyse on the parent page)");

const store = createFileStore(dataPath);
const data = store.read();
for (const [i, conv] of data.conversations.entries()) {
  const kid = data.kids.find((k) => k.id === conv.kidId);
  if (!kid) {
    console.log(`(conversation ${conv.id}: no kid, skipped)`);
    continue;
  }
  const result = reanalyzeConversation(conv, kid, { ids: randomUUID, aiError: "rules-only CLI" });
  data.conversations[i] = result.conversation;
  const titles = result.conversation.branches.map((b) => b.title ?? "untitled").join(", ");
  console.log(
    `${kid.profile.name}: ${conv.nodes.length} nodes → ${result.conversation.branches.length} branches (${titles}), ai ${result.aiMessages}/${result.kidMessages}${result.aiError ? ` — ${result.aiError}` : ""}`,
  );
  for (const b of result.conversation.branches) {
    console.log(`  - ${b.title ?? "untitled"}: ${b.compacted?.summary ?? "(no summary)"}`);
  }
}
store.write(data);
console.log(`Wrote ${dataPath}`);
