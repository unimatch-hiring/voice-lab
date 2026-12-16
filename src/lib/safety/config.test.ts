import { afterEach, expect, test, vi } from "vitest";
import { safetyApiBase } from "./config";

afterEach(() => {
  vi.unstubAllEnvs();
});

test("a production build records nothing and has no parent page", () => {
  vi.stubEnv("DEV", false);
  vi.stubEnv("VITE_SAFETY_API", "");

  expect(safetyApiBase()).toBe("");
});

test("npm run dev records through the Vite proxy", () => {
  vi.stubEnv("DEV", true);
  vi.stubEnv("VITE_SAFETY_API", "");

  expect(safetyApiBase()).toBe("/safety-api");
});

test("a build that names a safety server uses it", () => {
  vi.stubEnv("DEV", false);
  vi.stubEnv("VITE_SAFETY_API", "http://127.0.0.1:8788/safety-api");

  expect(safetyApiBase()).toBe("http://127.0.0.1:8788/safety-api");
});
