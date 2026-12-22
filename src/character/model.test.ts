import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { beforeAll, expect, test } from "vitest";
import { growHair, HAIR_BYTES, unpack, VERTEX_BYTES } from "./model";

type Packed = ReturnType<typeof unpack>;
let model: Packed;

beforeAll(() => {
  const raw = gunzipSync(readFileSync("src/character/assets/raccoon.bin"));
  model = unpack(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
});

test("every part of the packed file is inside it and points at its own vertices", () => {
  for (const [name, part] of Object.entries(model.parts)) {
    expect(part.vertex + part.vertices * VERTEX_BYTES, name).toBeLessThanOrEqual(model.buffers.byteLength);
    const faces = new Uint16Array(model.buffers, part.index, part.indices);
    expect(faces.every((v) => v < part.vertices), name).toBe(true);
  }
});

test("the coat is the same on every visit, and any share of it covers the whole head", () => {
  const coat = growHair(model, 4000);
  expect(new Uint8Array(growHair(model, 4000))).toEqual(new Uint8Array(coat));

  const view = new DataView(coat);
  const x = Array.from({ length: 400 }, (_, i) => (view.getInt16(i * HAIR_BYTES, true) / 32767) * model.range);
  expect(x.filter((v) => v < -0.4).length).toBeGreaterThan(40);
  expect(x.filter((v) => v > 0.4).length).toBeGreaterThan(40);
});

test("no hair grows without a length", () => {
  const view = new DataView(growHair(model, 2000));
  for (let i = 0; i < 2000; i++) expect(view.getUint8(i * HAIR_BYTES + 6)).toBeGreaterThan(0);
});
