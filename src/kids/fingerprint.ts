import type { DeviceAttributes } from "../../server/contract";

/** Browser attributes the server hashes into a device id; every read has a fallback. */
export function collectDevice(): DeviceAttributes {
  const nav = typeof navigator === "undefined" ? undefined : navigator;
  const scr = typeof screen === "undefined" ? undefined : screen;
  let timeZone = "";
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
  } catch {
    // Intl can be missing or throw in locked-down browsers; the server tolerates "".
  }
  return {
    userAgent: nav?.userAgent || "unknown",
    platform: nav?.platform || "unknown",
    language: nav?.language || "unknown",
    timeZone: timeZone || "unknown",
    screen: scr ? `${scr.width}x${scr.height}` : "0x0",
    hardwareConcurrency: nav?.hardwareConcurrency || 0,
  };
}
