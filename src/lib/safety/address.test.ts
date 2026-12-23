import { expect, it } from "vitest";
import { safetyUrl } from "./address";

it.each(["http://localhost:5173", "http://127.0.0.1:5173"])("%s sends to this computer only", (origin) => {
  expect(new URL(safetyUrl(origin)).hostname).toBe("127.0.0.1");
});

it.each([
  "https://example.github.io", "https://localhost:5173", "http://localhost:4173",
  "http://localhost:5173.evil.example", "http://192.168.1.5:5173", "null",
])("%s sends nothing", (origin) => {
  expect(safetyUrl(origin)).toBe("");
});
