import { afterEach, expect, test, vi } from "vitest";
import { collectDevice } from "./fingerprint";

afterEach(() => vi.unstubAllGlobals());

test("reads the device from navigator, screen and Intl", () => {
  vi.stubGlobal("navigator", { userAgent: "UA", platform: "P", language: "sv", hardwareConcurrency: 8 });
  vi.stubGlobal("screen", { width: 1920, height: 1080 });
  const d = collectDevice();
  expect(d).toMatchObject({ userAgent: "UA", platform: "P", language: "sv", screen: "1920x1080", hardwareConcurrency: 8 });
  expect(d.timeZone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
});

test("falls back when the browser hides attributes", () => {
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("screen", undefined);
  const d = collectDevice();
  expect(d.userAgent).toBe("unknown");
  expect(d.screen).toBe("0x0");
  expect(d.hardwareConcurrency).toBe(0);
});
