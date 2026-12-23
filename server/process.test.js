// @vitest-environment node
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { createServer } from "vite";
import { ConfigError, loadConfig } from "./config.js";
import { line, tempDir } from "./testing.js";

const ENTRY = fileURLToPath(new URL("./index.js", import.meta.url));
const children = [];
const dirs = [];
afterEach(() => {
  children.splice(0).forEach((c) => c.kill("SIGKILL"));
  dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true }));
});

function launch(env) {
  const child = spawn(process.execPath, [ENTRY], { env: { PATH: process.env.PATH, PORT: "0", ...env } });
  children.push(child);
  child.out = "";
  child.err = "";
  child.stdout.on("data", (d) => (child.out += d));
  child.stderr.on("data", (d) => (child.err += d));
  return child;
}
async function ready(dataDir) {
  const child = launch({ DATA_DIR: dataDir });
  while (!child.err.includes("Parent code: ") || !child.out.includes('"listening"')) await new Promise((r) => setTimeout(r, 10));
  const { port } = JSON.parse(child.out.split("\n").find((l) => l.includes('"listening"')));
  return { child, base: `http://127.0.0.1:${port}`, code: /Parent code: (\S+)/.exec(child.err)[1] };
}

describe("configuration", () => {
  it.each([
    ["CORS_ALLOWED_ORIGINS", "*"], ["CORS_ALLOWED_ORIGINS", "http://localhost:5173/"], ["CORS_ALLOWED_ORIGINS", "null"],
    ["HOST", "0.0.0.0"], ["HOST", "::"], ["HOST", ""], ["HOST", "8.8.8.8"],
    ["HOST", "192.168.1.5"], ["HOST", "10.0.0.2"], ["HOST", "172.16.0.1"], ["HOST", "fd00::1"], ["HOST", "::ffff:10.0.0.2"],
    ["HOST", "127.0.0.1.evil.test"], ["ALLOWED_HOSTS", "*"], ["PORT", "abc"],
  ])("refuses %s=%s", (name, value) => {
    expect(() => loadConfig({ [name]: value })).toThrow(ConfigError);
    expect(() => loadConfig({ [name]: value })).toThrow(name);
  });

  it.each(["127.0.0.1", "127.0.0.2", "::1", "localhost"])("listens on this computer at HOST=%s", (HOST) => {
    expect(loadConfig({ HOST }).host).toBe(HOST);
  });

  it("opens to the network only with ALLOW_WILDCARD_BIND=true, and only at an address", () => {
    const open = (HOST) => loadConfig({ HOST, ALLOW_WILDCARD_BIND: "true" }).host;
    expect(["192.168.1.5", "0.0.0.0"].map(open)).toEqual(["192.168.1.5", "0.0.0.0"]);
    expect(() => open("example.test")).toThrow(ConfigError);
    expect(() => loadConfig({ HOST: "192.168.1.5", ALLOW_WILDCARD_BIND: "1" })).toThrow("ALLOW_WILDCARD_BIND");
  });

  it("has the documented defaults", () => {
    const example = parseEnv(readFileSync(new URL("./.env.example", import.meta.url), "utf8"));
    expect(loadConfig(example)).toEqual(loadConfig({}));
  });

  it("stops the process with the variable's name", async () => {
    const child = launch({ HOST: "0.0.0.0" });
    expect((await once(child, "exit"))[0]).toBe(1);
    expect(child.out).toContain("HOST");
  });
});

describe("the process", () => {
  it("still has an accepted line and the same code after being killed", async () => {
    const dir = tempDir();
    dirs.push(dir);
    const first = await ready(dir);
    const r = await fetch(`${first.base}/lines`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(line()),
    });
    expect(r.status).toBe(202);
    first.child.kill("SIGKILL");
    await once(first.child, "exit");

    const second = await ready(dir);
    expect(second.code).toBe(first.code);
    const page = await (await fetch(`${second.base}/alerts`, { headers: { authorization: `Bearer ${second.code}` } })).json();
    expect(page.unchecked).toBe(1);
  });

  it("finishes the request in flight on SIGTERM and exits with 0", async () => {
    const dir = tempDir();
    dirs.push(dir);
    const { child, base, code } = await ready(dir);
    const stream = await fetch(`${base}/alerts/stream`, { headers: { authorization: `Bearer ${code}` } });
    const body = JSON.stringify(line());
    const req = http.request(`${base}/lines`, { method: "POST", headers: { "content-type": "application/json" } });
    req.write(body.slice(0, 20));
    await new Promise((r) => setTimeout(r, 100));
    child.kill("SIGTERM");
    while (!child.out.includes('"stopping"')) await new Promise((r) => setTimeout(r, 10));
    const answered = once(req, "response");
    req.end(body.slice(20));
    const exited = once(child, "exit");
    const [response] = await answered;
    response.resume();
    expect(response.statusCode).toBe(202);
    expect((await exited)[0]).toBe(0);
    await stream.body.cancel().catch(() => {});
  });
});

it("the Vite dev server does not hand out the data folder or env files", async () => {
  const folder = fileURLToPath(new URL("./data/", import.meta.url));
  const file = `${folder}exposure-${process.pid}.txt`;
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  writeFileSync(file, "private words");
  // Not the real server/.env, which may hold a key.
  const envName = `server/.env.exposure-${process.pid}.local`;
  const envFile = fileURLToPath(new URL(`../${envName}`, import.meta.url));
  writeFileSync(envFile, "private words");
  const vite = await createServer({ server: { port: 0, host: "127.0.0.1", hmr: false, ws: false }, logLevel: "silent", optimizeDeps: { noDiscovery: true } });
  try {
    await vite.listen();
    const base = `http://127.0.0.1:${vite.httpServer.address().port}/voice-lab/`;
    const relative = `server/data/${file.slice(folder.length)}`;
    for (const url of [relative, `${relative}?raw`, `${relative}?url&raw`, `@fs${file}`, `@fs${file}?raw`, relative.replace("server/data", "Server/DATA"), relative.replace("data", "%64ata"), envName, `${envName}?raw`, `@fs${envFile}`]) {
      expect(await (await fetch(base + url)).text(), url).not.toContain("private words");
    }
    expect(vite.config.server.fs.deny).toEqual(expect.arrayContaining([".env", ".env.*", "*.{crt,pem}", "**/.git/**"]));
    expect((await fetch(`${base}src/main.tsx`)).status, "the app itself is still served").toBe(200);
  } finally {
    await vite.close();
    rmSync(file);
    rmSync(envFile);
  }
});
