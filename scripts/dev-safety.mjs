/**
 * The safety server and the page together: `npm run dev:safety`. When one stops, so does the other,
 * so nothing is left holding a port or listening for a child's words.
 */
import { spawn } from "node:child_process";

const run = (...args) => spawn(process.execPath, args, { stdio: "inherit" });
const children = [
  run("--env-file-if-exists=server/.env", "server/index.js"),
  run("node_modules/vite/bin/vite.js"),
];
const stop = () => children.forEach((child) => child.kill("SIGTERM"));

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, stop);
for (const child of children) {
  child.on("exit", (code) => {
    if (code) process.exitCode = code;
    stop();
  });
}
