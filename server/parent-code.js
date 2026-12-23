import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const MAX_FAILURES = 10;
const WINDOW_MS = 60_000;
const digest = (value) => createHash("sha256").update(value).digest();

/** 128 random bits, made on first start and kept in the data folder for this user only. */
export function loadParentCode(dataDir) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const file = path.join(dataDir, "parent-code");
  try {
    writeFileSync(file, `${randomBytes(16).toString("hex")}\n`, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  const code = readFileSync(file, "utf8").trim();
  if (!/^[0-9a-f]{32}$/.test(code)) throw new Error("the parent-code file is damaged; delete it to get a new code");
  return code;
}

/** "ok", "wrong" or "blocked". The right code always works, so wrong guesses cannot lock the parent out. */
export function createGate(code, now = Date.now) {
  const expected = digest(code);
  let failures = [];
  return (header) => {
    const given = /^Bearer (\S{1,200})$/.exec(header ?? "")?.[1] ?? "";
    if (timingSafeEqual(digest(given), expected)) return "ok";
    failures = failures.filter((at) => at > now() - WINDOW_MS);
    if (failures.length >= MAX_FAILURES) return "blocked";
    failures.push(now());
    return "wrong";
  };
}
