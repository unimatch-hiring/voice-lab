import { pathToFileURL } from "node:url";
import { createApp } from "./app.js";
import { ConfigError, loadConfig } from "./config.js";
import { createJobs } from "./jobs.js";
import { createJudge } from "./judge.js";
import { loadParentCode } from "./parent-code.js";
import { openStore } from "./store.js";

/** JSON lines. Callers pass ids, states and durations, never what the child said. */
export const log = (level, message, fields = {}) =>
  console.log(JSON.stringify({ timestamp: new Date().toISOString(), level, message, ...fields }));

export async function start(config, { logger = log, judge = createJudge(config, logger) } = {}) {
  const code = loadParentCode(config.dataDir);
  const store = openStore(config);
  let app;
  const jobs = createJobs({
    store, judge, config, log: logger,
    onAlerts: (alerts) => alerts.forEach((alert) => app.broadcast("alert", alert)),
    onChecking: (checking) => app.broadcast("checking", { checking, unchecked: store.uncheckedCount() }),
  });
  app = createApp({ config, store, jobs, code, log: logger });
  try {
    await new Promise((resolve, reject) => {
      app.server.once("error", reject);
      app.server.listen(config.port, config.host, resolve);
    });
  } catch (error) {
    app.closeStreams();
    store.close();
    throw error;
  }
  // After the port is ours: a second copy must not work on the same queue.
  jobs.start();
  const { address, port } = app.server.address();
  logger("info", "listening", { address, port });

  return {
    code, store, jobs, port,
    async stop() {
      const closed = new Promise((resolve) => app.server.close(resolve));
      app.closeStreams();
      app.server.closeIdleConnections();
      await Promise.all([closed, jobs.stop()]);
      store.close();
    },
  };
}

async function main() {
  const die = (message, fields) => {
    log("error", message, fields);
    process.exit(1);
  };
  // State after an unknown failure cannot be trusted; everything accepted is already on disk.
  process.on("uncaughtException", (error) => die("uncaught exception", { error: error.stack }));
  process.on("unhandledRejection", (error) => die("unhandled rejection", { error: String(error?.stack ?? error) }));

  let config;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) return die(error.message);
    throw error;
  }
  let service;
  try {
    service = await start(config);
  } catch (error) {
    return die(error.code === "EADDRINUSE" ? "PORT is already in use; set another PORT" : `cannot start: ${error.message}`);
  }
  if (!config.llmApiKey) log("warn", "LLM_API_KEY is not set: only the built-in phrases will alert");
  // For the person at the terminal, kept out of the JSON log.
  process.stderr.write(`Parent code: ${service.code}\n`);

  let stopping = false;
  for (const signal of ["SIGTERM", "SIGINT"]) {
    process.on(signal, async () => {
      if (stopping) return;
      stopping = true;
      log("info", "stopping", { signal });
      setTimeout(() => die("shutdown deadline passed"), config.shutdownTimeoutMs).unref();
      await service.stop();
      log("info", "stopped");
      process.exit(0);
    });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
