import geometryUrl from "./assets/raccoon.bin?url";
import furUrl from "./assets/fur.webp?url";
import suitUrl from "./assets/suit.webp?url";
import bumpUrl from "./assets/suit-normal.webp?url";
import glossUrl from "./assets/suit-gloss.webp?url";

/** One mesh inside the packed file: counts and byte offsets. */
export interface Part {
  vertices: number;
  vertex: number;
  indices: number;
  index: number;
}

export type HeadPart = "head" | "nose" | "tongue" | "upper" | "lower";
/** Limbs are packed once, for the right side. */
export type BodyPart = "torso" | "arm" | "hand" | "leg" | "boot" | "torsoLights" | "armLights";
export type PartName = HeadPart | BodyPart;
export const BODY_PARTS: readonly PartName[] = ["torso", "arm", "hand", "leg", "boot", "torsoLights", "armLights"];

type Triple = readonly [number, number, number];
/** The halo of a lamp on the suit; on a `limb` there is one on either side. */
export interface Glow {
  limb: boolean;
  bone: number;
  at: Triple;
  facing: Triple;
  axis: Triple;
  half: readonly [number, number];
}

export interface Model {
  /** Positions are stored as shares of this many units. */
  range: number;
  parts: Record<PartName, Part>;
  glows: readonly Glow[];
  buffers: ArrayBuffer;
  fur: ImageBitmap;
  /** Colour, bend of the normal, and roughness with metal and occlusion. */
  suit: ImageBitmap;
  bump: ImageBitmap;
  gloss: ImageBitmap;
}

export const VERTEX_BYTES = 16;
export const HAIR_BYTES = 20;

async function get(url: string, signal: AbortSignal): Promise<Response> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`character asset: ${response.status}`);
  return response;
}

async function picture(url: string, signal: AbortSignal): Promise<ImageBitmap> {
  const blob = await (await get(url, signal)).blob();
  return createImageBitmap(blob, { colorSpaceConversion: "none" });
}

/** Header length, JSON header, then the buffers it points into. See `unpack`. */
export function unpack(raw: ArrayBuffer): Pick<Model, "range" | "parts" | "glows" | "buffers"> {
  const size = new DataView(raw).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, size)));
  return { ...header, buffers: raw.slice(4 + size) };
}

export async function loadModel(signal: AbortSignal): Promise<Model> {
  const geometry = async () => {
    const response = await get(geometryUrl, signal);
    // Packed in the file and not left to the server: static hosts do not compress `.bin`.
    const plain = response.body!.pipeThrough(new DecompressionStream("gzip"));
    return unpack(await new Response(plain).arrayBuffer());
  };
  const [mesh, fur, suit, bump, gloss] = await Promise.all([
    geometry(),
    picture(furUrl, signal),
    picture(suitUrl, signal),
    picture(bumpUrl, signal),
    picture(glossUrl, signal),
  ]);
  return { ...mesh, fur, suit, bump, gloss };
}

/** Small seeded generator: the coat has to be the same coat on every visit. */
function random(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Plants hair roots over the head, so the coat costs a few milliseconds instead of a
 * megabyte. Shuffled by construction: drawing the first half is an even, thinner coat.
 */
export function growHair(model: Pick<Model, "buffers" | "parts" | "range">, count: number): ArrayBuffer {
  const { vertex, vertices, index, indices } = model.parts.head;
  const at = new DataView(model.buffers, vertex, vertices * VERTEX_BYTES);
  const triangles = new Uint16Array(model.buffers, index, indices);
  const scale = model.range / 32767;
  const position = (v: number, axis: number) => at.getInt16(v * VERTEX_BYTES + axis * 2, true) * scale;
  const length = (v: number) => at.getUint8(v * VERTEX_BYTES + 6);

  const total = indices / 3;
  const until = new Float32Array(total);
  let sum = 0;
  for (let t = 0; t < total; t++) {
    const [a, b, c] = [triangles[t * 3], triangles[t * 3 + 1], triangles[t * 3 + 2]];
    if (length(a) && length(b) && length(c)) {
      const e = [0, 1, 2].map((i) => position(b, i) - position(a, i));
      const f = [0, 1, 2].map((i) => position(c, i) - position(a, i));
      const area = Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]);
      // Short hair covers less skin, so it has to grow denser; the back is seen for an instant.
      const mean = (length(a) + length(b) + length(c)) / 3;
      const facing = at.getInt8(a * VERTEX_BYTES + 10) / 127;
      const hidden = position(a, 1) < -0.75 ? 0.15 : 1;
      sum += area * (0.8 + 2.2 * Math.exp(-mean / 32)) * Math.min(1, Math.max(0.30, 0.65 + facing)) * hidden;
    }
    until[t] = sum;
  }

  const next = random(20);
  const out = new ArrayBuffer(count * HAIR_BYTES);
  const view = new DataView(out);
  for (let i = 0; i < count; i++) {
    const target = next() * sum;
    let lo = 0;
    let hi = total - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (until[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    const corners = [triangles[lo * 3], triangles[lo * 3 + 1], triangles[lo * 3 + 2]];
    let u = next();
    let w = next();
    if (u + w > 1) [u, w] = [1 - u, 1 - w];
    const share = [1 - u - w, u, w];
    const mix = (read: (v: number) => number) => corners.reduce((s, v, k) => s + read(v) * share[k], 0);

    const o = i * HAIR_BYTES;
    for (let axis = 0; axis < 3; axis++) {
      view.setInt16(o + axis * 2, mix((v) => at.getInt16(v * VERTEX_BYTES + axis * 2, true)), true);
      view.setInt8(o + 8 + axis, mix((v) => at.getInt8(v * VERTEX_BYTES + 8 + axis)));
      view.setInt8(o + 12 + axis, mix((v) => at.getInt8(v * VERTEX_BYTES + 12 + axis)));
    }
    view.setUint8(o + 6, mix(length));
    view.setUint8(o + 7, mix((v) => at.getUint8(v * VERTEX_BYTES + 7)));
    for (let k = 0; k < 4; k++) view.setUint8(o + 16 + k, next() * 256);
  }
  return out;
}

/** Tail hairs: place along and around, then four random shares. */
export function growTail(count: number): Float32Array {
  const next = random(11);
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    out.push(0.02 + 0.975 * next(), next() * Math.PI * 2, next(), next(), next(), next());
  }
  return new Float32Array(out);
}

/** Four random shares per lid hair: across, along, tone, length. */
export function growLashes(count: number): Float32Array {
  const next = random(3);
  return Float32Array.from({ length: count * 4 }, next);
}

/** Whisker roots and directions: position, direction, length. Mirrored at the call. */
export function growWhiskers(): Float32Array {
  const next = random(7);
  const out: number[] = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 11; i++) {
      const row = i % 3;
      const back = Math.floor(i / 3) / 3;
      const x = 0.185 + 0.065 * back + 0.02 * next();
      const y = -0.03 - 0.045 * row + 0.015 * next();
      const z = 0.985 - 0.20 * back - 0.55 * (x - 0.16);
      const rise = 0.22 - 0.27 * row + 0.18 * (next() - 0.5);
      const d = [side * 1, rise, 0.10 - 0.35 * back + 0.2 * (next() - 0.5)];
      const l = Math.hypot(...d);
      out.push(side * x, y, z, d[0] / l, d[1] / l, d[2] / l, 0.42 + 0.34 * next());
    }
    for (let i = 0; i < 2; i++) {
      const d = [side * 0.55, 0.8, 0.35 - 0.1 * i];
      const l = Math.hypot(...d);
      out.push(side * (0.27 + 0.06 * i), 0.60, 0.66, d[0] / l, d[1] / l, d[2] / l, 0.20);
    }
  }
  return new Float32Array(out);
}
