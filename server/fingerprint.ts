import type { IncomingMessage } from "node:http";
import type { DeviceAttributes } from "./contract.ts";
import { sha256Hex } from "./identity.ts";

const UNKNOWN = "unknown";

function text(value: unknown): string {
  return typeof value === "string" && value.trim() ? value.trim().toLowerCase() : UNKNOWN;
}

/** Accepts anything parsed from JSON; missing or malformed fields get fixed defaults. */
export function normaliseDevice(attrs: unknown): DeviceAttributes {
  const a = typeof attrs === "object" && attrs !== null ? (attrs as Record<string, unknown>) : {};
  const cores = a.hardwareConcurrency;
  return {
    userAgent: text(a.userAgent),
    platform: text(a.platform),
    language: text(a.language),
    timeZone: text(a.timeZone),
    screen: text(a.screen),
    hardwareConcurrency: typeof cores === "number" && Number.isFinite(cores) && cores > 0 ? Math.floor(cores) : 0,
  };
}

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function toHextets(part: string): string[] | null {
  if (!part) return [];
  const out: string[] = [];
  for (const piece of part.split(":")) {
    const v4 = IPV4.exec(piece);
    if (v4) {
      const [a, b, c, d] = v4.slice(1).map(Number);
      out.push(((a << 8) | b).toString(16), ((c << 8) | d).toString(16));
    } else if (/^[0-9a-f]{1,4}$/.test(piece)) {
      out.push(piece);
    } else {
      return null;
    }
  }
  return out;
}

function expandIpv6(ip: string): string[] | null {
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const head = toHextets(halves[0]);
  const tail = halves.length === 2 ? toHextets(halves[1]) : [];
  if (!head || !tail) return null;
  const fill = 8 - head.length - tail.length;
  if (halves.length === 2 ? fill < 0 : fill !== 0) return null;
  return [...head, ...Array<string>(fill).fill("0"), ...tail].map((h) => parseInt(h, 16).toString(16));
}

/** Coarse location: IPv4 /24 as "a.b.c.0", IPv6 /64 as its first four hextets. */
export function ipPrefix(ip: string): string {
  let addr = ip.trim().toLowerCase().replace(/%.*$/, "");
  if (addr.startsWith("[") && addr.endsWith("]")) addr = addr.slice(1, -1);
  if (addr.startsWith("::ffff:") && IPV4.test(addr.slice(7))) addr = addr.slice(7);
  const v4 = IPV4.exec(addr);
  if (v4) return `${v4[1]}.${v4[2]}.${v4[3]}.0`;
  const hextets = expandIpv6(addr);
  return hextets ? hextets.slice(0, 4).join(":") : UNKNOWN;
}

/** The first x-forwarded-for entry, else the socket's address. */
export function clientIp(req: IncomingMessage): string {
  const forwarded = req.headers["x-forwarded-for"];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0]?.trim();
  return first || req.socket.remoteAddress || "";
}

export function deviceId(attrs: unknown, ip: string): string {
  // normaliseDevice builds its keys in a fixed order, so this JSON is stable.
  return sha256Hex(JSON.stringify({ device: normaliseDevice(attrs), ipPrefix: ipPrefix(ip) }));
}
