import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { expect, test } from "vitest";
import { BODY_PARTS, unpack, VERTEX_BYTES } from "../model";
import { STAND, type BodyPart } from "./bodyPose";
import { length, sub, type Vec3 } from "./math";
import { BONES, FLOOR, JOINT, poseSkeleton } from "./skeleton";
import { Tail } from "./tail";

const pose = (part: BodyPart = {}) => poseSkeleton({ ...STAND, ...part });
const apart = (a: Vec3, b: Vec3) => length(sub(a, b));

test("bones keep their length whatever is asked of them", () => {
  const thigh = apart(JOINT.hip, JOINT.knee);
  const forearm = apart(JOINT.elbow, JOINT.wrist);
  for (const part of [{}, { lift: -0.7 }, { handROut: 5, handRUp: 3 }, { x: 0.4, footRX: 1.1 }, { air: 1, legUp: -0.3, flip: 2 }]) {
    const { right } = pose(part).joints;
    expect(apart(right.hip, right.knee)).toBeCloseTo(thigh, 3);
    expect(apart(right.elbow, right.wrist)).toBeCloseTo(forearm, 3);
  }
});

test("the same numbers on both sides are a symmetrical pose", () => {
  const { left, right } = pose({ handLOut: 1.2, handROut: 1.2, handLUp: -0.5, handRUp: -0.5 }).joints;
  for (const joint of ["elbow", "wrist", "knee", "ankle"] as const) {
    expect(left[joint][0]).toBeCloseTo(-right[joint][0], 5);
    expect(left[joint][1]).toBeCloseTo(right[joint][1], 5);
  }
});

test("a body asked higher than its legs reach comes down to its feet, not the feet up to it", () => {
  const { left, right } = pose({ lift: 0.5 }).joints;
  for (const { ball } of [left, right]) expect(ball[1]).toBeCloseTo(JOINT.ball[1], 2);
});

test("up on its toes the foot turns about the ball and leaves it in place", () => {
  const flat = pose({ lift: -0.2 }).joints.right;
  const tip = pose({ lift: -0.2, footRRoll: 0.6 }).joints.right;
  expect(apart(flat.ball, tip.ball)).toBeLessThan(0.01);
  expect(tip.heel[1]).toBeGreaterThan(flat.heel[1] + 0.2);
});

test("a paw told to go through the belly stops in front of it", () => {
  const { wrist } = pose({ handROut: 0.05, handRUp: -1.6, handRFore: 0.1 }).joints.right;
  expect(Math.hypot(wrist[0] / 0.8, (wrist[2] + 0.08) / 0.62)).toBeGreaterThan(0.95);
});

test("the tail never sinks into the floor and comes to rest, however hard it is swung", () => {
  const still = pose();
  const tail = new Tail(still.hips);
  for (let i = 0; i < 60; i++) {
    tail.update(1 / 60, pose({ x: Math.sin(i) * 0.5, lift: -0.3, flip: i / 10 }).hips, -1, Math.sin(i));
    for (const [x, y, z] of tail.nodes) {
      expect(Number.isFinite(x + y + z)).toBe(true);
      expect(y).toBeGreaterThan(FLOOR);
    }
  }
  for (let i = 0; i < 240; i++) tail.update(1 / 60, still.hips, 0, 0);
  const before = [...tail.nodes];
  tail.update(1 / 60, still.hips, 0, 0);
  tail.nodes.forEach((node, i) => expect(apart(node, before[i])).toBeLessThan(0.002));
});

test("every vertex of the packed body names bones that exist", () => {
  const raw = gunzipSync(readFileSync("src/character/assets/raccoon.bin"));
  const model = unpack(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
  for (const name of BODY_PARTS) {
    const { vertex, vertices } = model.parts[name];
    const bytes = new Uint8Array(model.buffers, vertex, vertices * VERTEX_BYTES);
    for (let i = 0; i < vertices; i++) {
      if (bytes[i * VERTEX_BYTES + 6] >= BONES || bytes[i * VERTEX_BYTES + 7] >= BONES) throw new Error(`${name}: vertex ${i}`);
    }
  }
});
