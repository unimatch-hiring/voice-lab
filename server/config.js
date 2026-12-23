import { fileURLToPath } from "node:url";
import path from "node:path";
import { BlockList, isIP } from "node:net";

/** Names the variable and the problem, never the value. */
export class ConfigError extends Error {}

const loopback = new BlockList();
loopback.addSubnet("127.0.0.0", 8);
loopback.addAddress("::1", "ipv6");

function int(env, name, fallback, min, max) {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ConfigError(`${name} must be a whole number from ${min} to ${max}`);
  }
  return value;
}

const list = (raw) => raw.split(",").map((s) => s.trim()).filter(Boolean);

/** The server speaks plain http, so on any other address the child's words and the code can be read on the way. */
function host(env) {
  const value = env.HOST ?? "127.0.0.1";
  if (value === "localhost") return value;
  const kind = isIP(value);
  const isLoopback = kind !== 0 && loopback.check(value, kind === 6 ? "ipv6" : "ipv4");
  const isWildcard = value === "" || value === "0.0.0.0" || value === "::";
  if (!isLoopback && env.ALLOW_WILDCARD_BIND !== "true") {
    throw new ConfigError("HOST must be a loopback address; to open the server to the network, unencrypted, set ALLOW_WILDCARD_BIND=true");
  }
  if (!isLoopback && !isWildcard && kind === 0) throw new ConfigError("HOST must be an IP address or localhost");
  return value || "0.0.0.0";
}

function origins(env) {
  const entries = list(env.CORS_ALLOWED_ORIGINS ?? "http://localhost:5173,http://127.0.0.1:5173");
  for (const entry of entries) {
    let exact = false;
    try {
      const url = new URL(entry);
      exact = /^https?:$/.test(url.protocol) && url.origin === entry;
    } catch {
      // Not a URL at all: refused below.
    }
    if (!exact) throw new ConfigError("CORS_ALLOWED_ORIGINS entries must be exact scheme://host[:port], no * or path");
  }
  return new Set(entries);
}

function hosts(env) {
  const entries = list(env.ALLOWED_HOSTS ?? "localhost,127.0.0.1,[::1]").map((h) => h.toLowerCase());
  if (!entries.length || entries.some((h) => h.includes("*"))) {
    throw new ConfigError("ALLOWED_HOSTS must list exact host names, no wildcards");
  }
  return new Set(entries);
}

/** The key travels to this address, so plain http is for this computer only. */
function llmBaseUrl(env) {
  const value = env.LLM_BASE_URL || "https://voice-lab-token-minter.unimatch.workers.dev/llm/v1";
  let url = null;
  try {
    url = new URL(value);
  } catch {
    // Refused below.
  }
  const isLocal = url?.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
  if (!url || !(url.protocol === "https:" || isLocal) || url.username || url.search || value.endsWith("/")) {
    throw new ConfigError("LLM_BASE_URL must be an https address without a trailing slash");
  }
  return value;
}

const HOUR = 3600_000;

export function loadConfig(env = process.env) {
  const config = {
    host: host(env),
    port: int(env, "PORT", 8791, 0, 65535),
    allowedHosts: hosts(env),
    allowedOrigins: origins(env),
    dataDir: path.resolve(env.DATA_DIR || fileURLToPath(new URL("./data", import.meta.url))),
    maxBodyBytes: int(env, "MAX_BODY_BYTES", 16_384, 1, 10_000_000),
    headersTimeoutMs: int(env, "HEADERS_TIMEOUT_MS", 10_000, 1, 600_000),
    requestTimeoutMs: int(env, "REQUEST_TIMEOUT_MS", 30_000, 1, 600_000),
    keepAliveTimeoutMs: int(env, "KEEP_ALIVE_TIMEOUT_MS", 5_000, 1, 600_000),
    handlerTimeoutMs: int(env, "HANDLER_TIMEOUT_MS", 10_000, 1, 600_000),
    dbBusyTimeoutMs: int(env, "DB_BUSY_TIMEOUT_MS", 5_000, 1, 60_000),
    shutdownTimeoutMs: int(env, "SHUTDOWN_TIMEOUT_MS", 15_000, 1, 600_000),
    jobTimeoutMs: int(env, "JOB_TIMEOUT_MS", 60_000, 1, 600_000),
    jobConcurrency: int(env, "JOB_CONCURRENCY", 2, 1, 32),
    jobMaxAttempts: int(env, "JOB_MAX_ATTEMPTS", 5, 1, 100),
    jobBackoffMs: int(env, "JOB_BACKOFF_MS", 2_000, 1, 60_000),
    judgeRetryMs: int(env, "JUDGE_RETRY_MS", 60_000, 1, 3_600_000),
    ruleWaitMs: int(env, "RULE_WAIT_MS", 4_000, 1, 60_000),
    llmApiKey: env.LLM_API_KEY ?? "",
    llmBaseUrl: llmBaseUrl(env),
    llmModel: env.LLM_MODEL || "openai/gpt-4o-mini",
    llmTimeoutMs: int(env, "LLM_TIMEOUT_MS", 8_000, 1, 60_000),
    llmMaxCallsPerDay: int(env, "LLM_MAX_CALLS_PER_DAY", 2_000, 1, 1_000_000),
    maxStreams: int(env, "MAX_STREAMS", 20, 1, 1000),
    retentionCheckedMs: int(env, "RETENTION_CHECKED_HOURS", 24, 1, 8760) * HOUR,
    retentionUncheckedMs: int(env, "RETENTION_UNCHECKED_HOURS", 168, 1, 8760) * HOUR,
  };
  if (config.shutdownTimeoutMs <= config.handlerTimeoutMs) {
    throw new ConfigError("SHUTDOWN_TIMEOUT_MS must be greater than HANDLER_TIMEOUT_MS");
  }
  if (config.headersTimeoutMs > config.requestTimeoutMs) {
    throw new ConfigError("HEADERS_TIMEOUT_MS must not exceed REQUEST_TIMEOUT_MS");
  }
  return config;
}
